import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { freshDatabase, testRedis, countingPool, countingRedis } from './helpers.mjs';
import { createSocial, migrate } from './social.mjs';
import { createReadFeed } from './fanout-read.mjs';
import { createWriteFeed } from './fanout-write.mjs';

let pool;
let social;
let redis;
let prefix;
let cleanup;
let feedNumber = 0;

// Every test talks to Postgres and Redis: a bug that loops or waits forever fails here, not never.
const T = { timeout: 30_000 };

before(async () => {
  pool = new pg.Pool({ connectionString: await freshDatabase('ch30'), max: 5 });
  await migrate(pool);
  social = createSocial(pool);
  ({ redis, prefix, cleanup } = await testRedis());
});

after(async () => {
  await cleanup?.();
  await pool?.end();
});

// Each write feed gets keys of its own, so tests can't see each other's feeds.
function writeFeed(options = {}) {
  feedNumber += 1;
  return createWriteFeed({ pool, redis, prefix: `${prefix}${feedNumber}:`, ...options });
}

async function users(n) {
  const { rows } = await pool.query(
    `INSERT INTO users (name) SELECT 'user ' || g FROM generate_series(1, $1::int) g RETURNING id`,
    [n],
  );
  return rows.map((row) => row.id);
}

// Every post in a timeline, following nextCursor page by page.
async function allPages(feed, userId, limit) {
  const pages = [];
  let before = null;
  for (let i = 0; i < 1000; i += 1) {
    const page = await feed.timeline(userId, { limit, before });
    pages.push(page);
    if (page.nextCursor === null) return pages;
    assert.equal(page.posts.length, limit, 'a page with a nextCursor after it should be full');
    assert.equal(page.nextCursor, page.posts.at(-1).id, 'nextCursor should be the id of the page\'s last post');
    before = page.nextCursor;
  }
  assert.fail('the timeline never returned nextCursor: null');
}

// Moves the posts' id sequence so that the next n posts' ids cross a power of ten (such as 998 to
// 1,002), where ids compared as strings would sort in the wrong order.
async function idsAcrossPowerOfTen(n) {
  const { rows: [{ last }] } = await pool.query('SELECT last_value::text AS last FROM posts_id_seq');
  const power = 10n ** BigInt(String(BigInt(last) + BigInt(n)).length);
  await pool.query("SELECT setval('posts_id_seq', $1)", [String(power - BigInt(Math.floor(n / 2)) - 1n)]);
}

const ids = (posts) => posts.map((post) => post.id);
const newestFirst = (a, b) => (BigInt(b) > BigInt(a) ? 1 : -1);

// --- Fan-out on read ---------------------------------------------------------------------------

test('read: a timeline holds your own posts and your followees\', newest first', T, async () => {
  const feed = createReadFeed({ pool });
  const [me, alice, bob, stranger] = await users(4);
  await feed.follow(me, alice);
  await feed.follow(me, bob);
  const expected = [];
  for (const [author, body] of [[alice, 'a1'], [stranger, 's1'], [me, 'm1'], [bob, 'b1'], [alice, 'a2'], [stranger, 's2']]) {
    const { post } = await feed.post(author, body);
    if (author !== stranger) expected.unshift(post);
  }
  const page = await feed.timeline(me);
  assert.deepEqual(page.posts.map((p) => p.body), ['a2', 'b1', 'm1', 'a1'], 'yours and your followees\', newest first');
  assert.deepEqual(page.posts, expected);
  assert.equal(page.nextCursor, null);
});

test('read: pages follow the cursor with no gaps or repeats, and the last says there are no more', T, async () => {
  const feed = createReadFeed({ pool });
  const [me, alice] = await users(2);
  await feed.follow(me, alice);
  await idsAcrossPowerOfTen(23);
  const posted = [];
  for (let i = 0; i < 23; i += 1) posted.unshift((await feed.post(i % 2 ? me : alice, `p${i}`)).post.id);
  const pages = await allPages(feed, me, 5);
  assert.deepEqual(pages.map((p) => p.posts.length), [5, 5, 5, 5, 3], 'page sizes: 23 posts in pages of 5, each post once');
  assert.deepEqual(pages.flatMap((p) => ids(p.posts)), posted, 'every post once, newest first');
  const exact = await allPages(feed, me, 23);
  assert.equal(exact.length, 1, 'with exactly limit posts left, nextCursor should be null: no empty page after');
  const later = await feed.timeline(me, { limit: 3, before: posted[10] });
  assert.deepEqual(ids(later.posts), posted.slice(11, 14), 'before is exclusive: the page starts below it');
  assert.equal((await feed.timeline(me)).posts.length, 20, 'limit defaults to 20');
  // A post imported from ten years ago has the newest id, so it comes first, and whole.
  const imported = 'imported '.repeat(300);
  const { rows } = await pool.query(
    `INSERT INTO posts (author_id, body, created_at) VALUES ($1, $2, now() - interval '10 years') RETURNING id`,
    [alice, imported],
  );
  const [first] = (await feed.timeline(me, { limit: 1 })).posts;
  assert.equal(first.id, rows[0].id, 'timelines are ordered by post id, as the cursor is, not by created_at');
  assert.ok(first.body === imported, `a post's body should come back whole: got ${first.body.length} of its ${imported.length} characters`);
  await assert.rejects(feed.timeline(me, { limit: 0 }), RangeError, 'a page of 0 posts should be a RangeError');
});

test('read: follow and unfollow change the very next read', T, async () => {
  const feed = createReadFeed({ pool });
  const [me, alice] = await users(2);
  const { post } = await feed.post(alice, 'hello');
  assert.deepEqual((await feed.timeline(me)).posts, [], 'a post by someone you don\'t follow stays out of your timeline');
  assert.equal(await feed.follow(me, alice), true, 'follow returns true when the follow is new');
  assert.deepEqual(ids((await feed.timeline(me)).posts), [post.id], 'after following Alice, her post is in the very next read');
  assert.equal(await feed.unfollow(me, alice), true, 'unfollow returns true when there was a follow');
  assert.deepEqual((await feed.timeline(me)).posts, [], 'after unfollowing Alice, her post is gone from the very next read');
  assert.equal(await feed.follow(me, me), false, 'following yourself changes nothing');
});

test('read: a page is one SQL query', T, async () => {
  const counted = countingPool(pool);
  const feed = createReadFeed({ pool: counted.pool });
  const [me, alice, bob] = await users(3);
  await social.follow(me, alice);
  await social.follow(me, bob);
  for (let i = 0; i < 12; i += 1) await social.insertPost([alice, bob, me][i % 3], `p${i}`);
  counted.queries.length = 0;
  const first = await feed.timeline(me, { limit: 5 });
  assert.equal(counted.queries.length, 1, `the first page made ${counted.queries.length} queries, want 1`);
  await feed.timeline(me, { limit: 5, before: first.nextCursor });
  assert.equal(counted.queries.length, 2, 'the next page should be one query too');
  assert.ok(counted.queries.every((q) => q.rows <= 6), 'a page of 5 should read at most 6 rows (limit + 1)');
});

// --- Fan-out on write --------------------------------------------------------------------------

test('write: a post reaches its author and every follower, one pipeline per page of followers', T, async () => {
  const countedRedis = countingRedis(redis);
  // As each page of followers is read: how many pipelines were started before it, and how many of
  // those are still on their way.
  const reads = [];
  const counted = countingPool(pool, {
    onQuery: (text) => {
      if (/follows/i.test(text)) reads.push({ started: countedRedis.counts.pipelines, waiting: countedRedis.inFlight() });
    },
  });
  feedNumber += 1;
  const feed = createWriteFeed({ pool: counted.pool, redis: countedRedis.redis, prefix: `${prefix}${feedNumber}:`, batchSize: 700 });
  const [author] = await users(1);
  const followers = await users(2500);
  await pool.query('INSERT INTO follows (follower_id, followee_id) SELECT unnest($1::bigint[]), $2', [followers, author]);
  counted.queries.length = 0;
  const { post, fanout } = await feed.post(author, 'to everyone');
  assert.equal(countedRedis.inFlight(), 0, 'post returned while a pipeline was still on its way: await execAsPipeline(), and await addToFeeds');
  assert.equal(fanout, 2501, 'fanout counts the feeds written: 2,500 followers and the author');
  const followerPages = counted.queries.filter((q) => /follows/i.test(q.text));
  assert.ok(
    followerPages.length === 4 && followerPages.every((q) => q.rows <= 700),
    `with batchSize 700, 2,500 followers should be read 700 at a time, in 4 queries, stopping after the short page: got ${followerPages.map((q) => q.rows).join(', ')} rows`,
  );
  assert.equal(countedRedis.counts.commands, 0, 'every feed write should go through a pipeline: redis.multi() ... .execAsPipeline()');
  assert.equal(countedRedis.transactions(), 0, 'send each pipeline with .execAsPipeline(), not .exec(): exec() makes the page one MULTI/EXEC transaction, which the fan-out doesn\'t need and Redis Cluster refuses when the feeds are in different slots');
  assert.equal(
    countedRedis.counts.pipelines,
    4,
    `${countedRedis.counts.pipelines} pipelines for 4 pages of followers, want one per page, with the author's own feed in the first`,
  );
  assert.deepEqual(
    reads.map((r) => r.started),
    [0, 1, 2, 3],
    'pipelines started before each page of followers was read: read a page, write its feeds, and only then read the next, so a celebrity\'s followers are never all in memory at once',
  );
  assert.ok(
    reads.every((r) => r.waiting === 0),
    `a page of followers was read while ${Math.max(...reads.map((r) => r.waiting))} pipelines were still on their way: await each page's pipeline before reading the next`,
  );
  for (const reader of [author, followers[0], followers[999], followers[1000], followers[2499]]) {
    const key = `${prefix}${feedNumber}:feed:${reader}`;
    assert.deepEqual(await redis.zRange(key, 0, -1), [post.id], `${key} should hold the post's id`);
    assert.equal(await redis.zScore(key, post.id), Number(post.id), 'its score is the post id, as a number');
  }
  // A feed that can't be written (here, a key that holds a string) must make post fail, not
  // resolve as if every follower had the post.
  await redis.set(`${prefix}${feedNumber}:feed:${followers[1234]}`, 'not a sorted set');
  await assert.rejects(feed.post(author, 'again'), 'a failed feed write should make post reject');
  const { rows: [again] } = await pool.query("SELECT id::text FROM posts WHERE author_id = $1 AND body = 'again'", [author]);
  assert.equal(
    await redis.zScore(`${prefix}${feedNumber}:feed:${author}`, again.id),
    Number(again.id),
    'the author\'s own feed should hold the post although a later page failed: write it with the first page',
  );
});

test('write: each feed keeps only its newest posts', T, async () => {
  const feed = writeFeed({ keep: 10 });
  const [me, alice, stranger] = await users(3);
  await feed.follow(me, alice);
  const posted = [];
  for (let i = 0; i < 15; i += 1) {
    posted.unshift((await feed.post(alice, `p${i}`)).post.id);
    // Other people's posts take ids in between, so Alice's ids aren't consecutive.
    for (let j = 0; j < 5; j += 1) await social.insertPost(stranger, `noise ${i}.${j}`);
  }
  const key = `${prefix}${feedNumber}:feed:${me}`;
  assert.equal(await redis.zCard(key), 10, 'the feed should be trimmed to keep: 10');
  assert.deepEqual(await redis.zRange(key, 0, -1, { REV: true }), posted.slice(0, 10), 'the 10 newest stay');
  assert.deepEqual(await redis.zRange(`${prefix}${feedNumber}:feed:${alice}`, 0, -1, { REV: true }), posted.slice(0, 10), 'the author\'s own feed is trimmed too');
  assert.equal(await redis.ttl(key), -1, 'a feed should have no expiry: once it expired, nothing would write its posts again');
});

test('write: a timeline page is one Redis read and one SQL query', T, async () => {
  const counted = countingPool(pool);
  const countedRedis = countingRedis(redis);
  const plain = writeFeed();
  const feed = createWriteFeed({ pool: counted.pool, redis: countedRedis.redis, prefix: `${prefix}${feedNumber}:` });
  const [me, alice] = await users(2);
  await plain.follow(me, alice);
  for (let i = 0; i < 12; i += 1) await plain.post(i % 2 ? me : alice, `p${i}`);
  counted.queries.length = 0;
  const first = await feed.timeline(me, { limit: 5 });
  const second = await feed.timeline(me, { limit: 5, before: first.nextCursor });
  assert.equal(counted.queries.length, 2, `two pages made ${counted.queries.length} SQL queries, want 2`);
  assert.equal(countedRedis.counts.commands + countedRedis.counts.pipelines, 2, 'two pages should be two Redis reads');
  assert.ok(!counted.queries.some((q) => /follows/i.test(q.text)), 'reading a feed should never touch the follows table');
  // The last page holds the 2 posts left: the feed ran out, so one read is enough.
  const last = await feed.timeline(me, { limit: 5, before: second.nextCursor });
  assert.equal(last.posts.length, 2, 'the last page holds the 2 posts left');
  assert.equal(last.nextCursor, null);
  assert.equal(countedRedis.counts.commands + countedRedis.counts.pipelines, 3, 'a short last page should be one Redis read: the feed returned fewer ids than asked, so it ran out');
  assert.ok(countedRedis.replies.every((n) => n <= 6), `Redis returned ${countedRedis.replies.join(', ')} ids for pages of 5: ask for at most limit + 1 (LIMIT)`);
  await redis.set(`${prefix}${feedNumber}:feed:${alice}`, 'not a sorted set');
  await assert.rejects(feed.timeline(alice), 'when Redis answers with an error, timeline should reject: an empty page would say there are no posts');
});

test('write: pages follow the cursor, newest first, with no gaps or repeats', T, async () => {
  const feed = writeFeed();
  const [me, alice, bob] = await users(3);
  await feed.follow(me, alice);
  await feed.follow(me, bob);
  await idsAcrossPowerOfTen(23);
  const whole = [];
  for (let i = 0; i < 23; i += 1) whole.unshift((await feed.post([me, alice, bob][i % 3], `p${i}`)).post);
  const posted = ids(whole);
  const pages = await allPages(feed, me, 5);
  assert.deepEqual(pages.map((p) => p.posts.length), [5, 5, 5, 5, 3], 'page sizes: 23 posts in pages of 5, each post once');
  assert.deepEqual(pages.flatMap((p) => ids(p.posts)), posted, 'every post once, newest first');
  assert.equal((await allPages(feed, me, 23)).length, 1, 'with exactly limit posts left, nextCursor should be null');
  const later = await feed.timeline(me, { limit: 3, before: posted[10] });
  assert.deepEqual(ids(later.posts), posted.slice(11, 14), 'before is exclusive: the page starts below it');
  assert.equal((await feed.timeline(me)).posts.length, 20, 'limit defaults to 20');
  const first = (await feed.timeline(me, { limit: 1 })).posts[0];
  assert.deepEqual(Object.keys(first).sort(), ['authorId', 'body', 'createdAt', 'id'], 'posts come back whole, from Postgres');
  assert.deepEqual(whole[0], first, 'post should return the whole post, as a timeline shows it: the author\'s screen needs it at once');
  await assert.rejects(feed.timeline(me, { limit: 0 }), RangeError, 'a page of 0 posts should be a RangeError');
});

test('write: follow brings in the followee\'s recent posts; unfollow takes them out', T, async () => {
  const feed = writeFeed({ keep: 6 });
  const sameKeys = { prefix: `${prefix}${feedNumber}:`, keep: 6 }; // for a second feed object on the same feeds
  const [me, alice, bob] = await users(3);
  const alicePosts = [];
  const bobPosts = [];
  for (let i = 0; i < 4; i += 1) {
    alicePosts.unshift((await feed.post(alice, `a${i}`)).post.id);
    bobPosts.unshift((await feed.post(bob, `b${i}`)).post.id);
  }
  await feed.follow(me, alice);
  assert.deepEqual(ids((await feed.timeline(me)).posts), alicePosts, 'following Alice brings in her 4 posts');
  await feed.follow(me, bob);
  const both = [...alicePosts, ...bobPosts].sort(newestFirst);
  assert.deepEqual(ids((await feed.timeline(me)).posts), both.slice(0, 6), 'merged in order, and trimmed to keep: 6');
  assert.equal(await feed.follow(me, bob), false, 'following again changes nothing');
  assert.equal(await feed.unfollow(me, alice), true);
  assert.deepEqual(ids((await feed.timeline(me)).posts), bobPosts, 'all 4 of Bob\'s posts, and only his: Alice\'s had pushed his oldest out of the feed, so refill it from Postgres');
  assert.equal(await feed.unfollow(me, alice), false, 'unfollowing again changes nothing');
  const { post } = await feed.post(alice, 'after');
  assert.ok(!ids((await feed.timeline(me)).posts).includes(post.id), 'Alice\'s new posts no longer reach me');
  const { post: mine } = await feed.post(me, 'mine');
  assert.equal(await feed.follow(me, me), false, 'following yourself changes nothing');
  assert.equal(await feed.unfollow(me, me), false, 'unfollowing yourself changes nothing');
  assert.deepEqual(ids((await feed.timeline(me)).posts), [mine.id, ...bobPosts], 'and your own posts stay in your feed');

  // Followees with more posts than keep: follow brings in exactly the newest keep, in one pipeline,
  // and Carol's push all of Frank's out. Unfollow takes them all out in one call, and in one more
  // refills the feed with Frank's.
  const countedRedis = countingRedis(redis);
  feedNumber += 1;
  const big = createWriteFeed({ pool, redis: countedRedis.redis, prefix: `${prefix}${feedNumber}:`, keep: 25 });
  const [dana, carol, frank] = await users(3);
  const frankPosts = [];
  for (let i = 0; i < 30; i += 1) frankPosts.unshift((await social.insertPost(frank, `f${i}`)).id);
  await pool.query("UPDATE posts SET created_at = now() - interval '10 years' WHERE id = $1", [frankPosts[0]]); // an import: an old date, but the newest id
  await big.follow(dana, frank);
  const carolPosts = [];
  for (let i = 0; i < 30; i += 1) carolPosts.unshift((await social.insertPost(carol, `c${i}`)).id);
  countedRedis.counts.pipelines = 0;
  countedRedis.counts.commands = 0;
  await big.follow(dana, carol);
  assert.deepEqual(countedRedis.counts, { pipelines: 1, commands: 0 }, 'follow should write the follower\'s feed in one pipeline');
  assert.deepEqual(ids((await big.timeline(dana, { limit: 30 })).posts), carolPosts.slice(0, 25), 'following Carol brings in her keep (25) newest posts');
  countedRedis.counts.pipelines = 0;
  countedRedis.counts.commands = 0;
  await big.unfollow(dana, carol);
  assert.ok(countedRedis.counts.pipelines + countedRedis.counts.commands <= 2, `unfollow made ${countedRedis.counts.commands} Redis calls and ${countedRedis.counts.pipelines} pipelines, want two at most: one to take her posts out, one to refill the feed`);
  assert.deepEqual(ids((await big.timeline(dana, { limit: 30 })).posts), frankPosts.slice(0, 25), 'unfollowing Carol takes out all of her posts, and brings back Frank\'s keep (25) newest');
  const [eve] = await users(1);
  assert.equal(await big.follow(dana, eve), true, 'following someone who has never posted works');
  assert.equal(await big.unfollow(dana, eve), true, 'unfollowing someone who has never posted works too');

  // A follow or an unfollow whose Redis write fails must say so, and a second try must repair the
  // feed, although Postgres already has the change. failing(n) is the same feed, with its nth call to
  // Redis failing, as when the connection drops.
  const failing = (n) => {
    let calls = 0;
    const onSend = async () => {
      calls += 1;
      if (calls === n) throw new Error('the connection to Redis was lost');
    };
    return createWriteFeed({ pool, redis: countingRedis(redis, { onSend }).redis, ...sameKeys });
  };
  const [fay, gil] = await users(2);
  const gilPost = (await feed.post(gil, 'hello')).post.id;
  await assert.rejects(failing(1).follow(fay, gil), 'a follow whose feed write failed should reject: await the pipeline, and let its error out');
  assert.equal(await feed.follow(fay, gil), false, 'the first try saved the follow, so the second says it isn\'t new');
  assert.deepEqual(ids((await feed.timeline(fay)).posts), [gilPost], 'following again should put the posts in the feed that the first try failed to');
  await assert.rejects(failing(1).unfollow(fay, gil), 'an unfollow whose feed write failed should reject: await each write, and let its error out');
  assert.equal(await feed.unfollow(fay, gil), false, 'the first try removed the follow');
  assert.deepEqual((await feed.timeline(fay)).posts, [], 'unfollowing again should take out the posts that the first try failed to');

  // Someone posts at the worst moment: just before the change to follows reaches Postgres. The posts
  // to add or take out must be read after that change, or this one is missed.
  const [hal, ivy] = await users(2);
  let meanwhile = null;
  const racing = countingPool(pool, {
    onQuery: async (text) => {
      if (!/(INTO|FROM) follows/i.test(text) || /select/i.test(text)) return;
      await new Promise((resolve) => setTimeout(resolve, 100)); // a read sent beside the change has finished by now
      meanwhile = (await feed.post(ivy, 'meanwhile')).post.id;
    },
  });
  const slow = createWriteFeed({ pool: racing.pool, redis, ...sameKeys });
  await slow.follow(hal, ivy);
  assert.deepEqual(ids((await feed.timeline(hal)).posts), [meanwhile], 'a post made just before the follow was saved is missing: save the follow first, then read the posts');
  await slow.unfollow(hal, ivy);
  assert.deepEqual((await feed.timeline(hal)).posts, [], 'a post made just before the follow was removed is still there: remove the follow first, then read the posts to take out');

  // A user unfollows and follows again at once, and the follow finishes before the unfollow's first
  // write to Redis. Then Ivy posts just before its next one, the refill.
  await feed.follow(hal, ivy);
  let sent = 0;
  const late = countingRedis(redis, {
    onSend: async () => {
      sent += 1;
      if (sent === 1) await feed.follow(hal, ivy);
      if (sent === 2) await feed.post(ivy, 'during the refill');
    },
  });
  await createWriteFeed({ pool, redis: late.redis, ...sameKeys }).unfollow(hal, ivy);
  const bodies = (await feed.timeline(hal)).posts.map((p) => p.body);
  assert.equal(bodies.filter((b) => b === 'meanwhile').length, 2, 'Hal follows Ivy again, so both her old posts should be in the feed: read the refill\'s ids after her posts are taken out, not before');
  assert.ok(bodies.includes('during the refill'), 'a post that arrived during the refill is gone: add the refill\'s ids to the feed, and never delete or replace the feed');

  // The refill is the write that fails: the posts are out, and what they had pushed out isn't back.
  const [jan, kim] = await users(2);
  const janPost = (await feed.post(jan, 'mine')).post.id;
  for (let i = 0; i < 6; i += 1) await feed.post(kim, `k${i}`);
  await feed.follow(jan, kim);
  await assert.rejects(failing(2).unfollow(jan, kim), 'an unfollow whose refill failed should reject too: await it, and let its error out');
  await feed.unfollow(jan, kim);
  assert.deepEqual(ids((await feed.timeline(jan)).posts), [janPost], 'unfollowing again should refill the feed that the first try left short');
});

test('write: posts made at the same moment still read newest first', T, async () => {
  const feed = writeFeed();
  const [me, ...authors] = await users(6);
  for (const author of authors) await feed.follow(me, author);
  const followers = await users(300);
  await pool.query('INSERT INTO follows (follower_id, followee_id) SELECT f, a FROM unnest($1::bigint[]) f, unnest($2::bigint[]) a', [followers, authors]);
  const posted = await Promise.all(Array.from({ length: 40 }, (_, i) => feed.post(authors[i % 5], `p${i}`)));
  const expected = ids(posted.map((p) => p.post)).sort(newestFirst);
  assert.deepEqual(ids((await feed.timeline(me, { limit: 40 })).posts), expected, 'newest first by id, however the fan-outs interleaved');
  assert.deepEqual(ids((await feed.timeline(followers[299], { limit: 40 })).posts), expected);
});

test('write: deleted posts drop out, and pages stay full', T, async () => {
  const feed = writeFeed();
  const [me, alice] = await users(2);
  await feed.follow(me, alice);
  const posted = [];
  for (let i = 0; i < 12; i += 1) posted.unshift((await feed.post(alice, `p${i}`)).post.id);
  for (const id of [posted[1], posted[2], posted[3], posted[4], posted[9], posted[10], posted[11]]) {
    assert.equal(await feed.deletePost(alice, id), true);
  }
  const live = [posted[0], posted[5], posted[6], posted[7], posted[8]];
  const first = await feed.timeline(me, { limit: 2 });
  assert.deepEqual(ids(first.posts), live.slice(0, 2), 'four deleted posts in a row are skipped, and the page is still full');
  const pages = await allPages(feed, me, 2);
  assert.deepEqual(pages.flatMap((p) => ids(p.posts)), live, 'every live post once, newest first');
  assert.equal(pages.length, 3, 'the last live post ends the timeline: no empty page after it');
  assert.equal(await feed.deletePost(me, posted[0]), false, 'only the author can delete a post');

  // Sixty deleted posts in a row, between Bob's three newest and his two oldest.
  const [bob] = await users(1);
  const bobs = [];
  for (let i = 0; i < 65; i += 1) bobs.unshift((await feed.post(bob, `b${i}`)).post.id);
  await pool.query('DELETE FROM posts WHERE id = ANY($1::bigint[])', [bobs.slice(3, 63)]);
  const counted = countingRedis(redis);
  const again = createWriteFeed({ pool, redis: counted.redis, prefix: `${prefix}${feedNumber}:` });
  const four = await again.timeline(bob, { limit: 4 });
  assert.deepEqual(ids(four.posts), [...bobs.slice(0, 3), bobs[63]], 'a page of 4 should be full although 60 posts in a row are deleted: read until the feed runs out');
  assert.ok(counted.replies.length <= 15, `a page of 4 past 60 deleted posts took ${counted.replies.length} Redis reads, want 13: read limit + 1 ids every round, however few are still missing`);

  // Alice posts between two reads of one page, which moves every other post down by one place.
  let sent = 0;
  const shifting = countingRedis(redis, {
    onSend: async () => {
      sent += 1;
      if (sent === 2) await feed.post(alice, 'new');
    },
  });
  const shifted = await createWriteFeed({ pool, redis: shifting.redis, prefix: `${prefix}${feedNumber}:` }).timeline(me, { limit: 5 });
  assert.deepEqual(ids(shifted.posts), live, 'a post that arrives while a page is read should not repeat another: go on from below the last id read, not from an offset');
});

// --- Both --------------------------------------------------------------------------------------

// 600 random posts, follows, unfollows and, if `deletes`, deletes among 25 people, with fan-out on
// write keeping `keep` posts a feed. Then both feeds must show everyone the same newest `keep` posts.
// Returns how many posts the readers saw.
async function compareOnRandomGraph({ keep, deletes }) {
  const write = writeFeed({ batchSize: 7, keep });
  const read = createReadFeed({ pool });
  const people = await users(25);
  let seed = 30;
  const random = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const posts = [];
  for (let step = 0; step < 600; step += 1) {
    const a = people[random(people.length)];
    const b = people[random(people.length)];
    const roll = random(100);
    if (roll < 45) posts.push({ author: a, id: (await write.post(a, `step ${step}`)).post.id });
    else if (roll < 80 && a !== b) await write.follow(a, b);
    else if (roll < 92) await write.unfollow(a, b);
    else if (deletes && posts.length) {
      const victim = posts.splice(random(posts.length), 1)[0];
      await write.deletePost(victim.author, victim.id);
    }
  }
  let seen = 0;
  for (const reader of people) {
    for (const limit of [4, 9]) {
      const fromRead = (await allPages(read, reader, limit)).flatMap((p) => ids(p.posts)).slice(0, keep);
      const fromWrite = (await allPages(write, reader, limit)).flatMap((p) => ids(p.posts)).slice(0, keep);
      assert.deepEqual(fromWrite, fromRead, `user ${reader}: the two feeds' timelines should match${keep < 800 ? `, in their newest ${keep} posts` : ''}`);
      seen += fromRead.length;
    }
  }
  return seen;
}

test('both feeds give the same timelines on a random graph', T, async () => {
  const seen = await compareOnRandomGraph({ keep: 800, deletes: true });
  assert.ok(seen > 1000, `the readers saw ${seen} posts in all; a random graph this busy shows them far more`);
  // Again, with feeds that fill up and forget. No deletes: deleted posts keep their places in a feed.
  await compareOnRandomGraph({ keep: 12, deletes: false });
});
