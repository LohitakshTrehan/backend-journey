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
  const { rows } = await pool.query(
    `INSERT INTO posts (author_id, body, created_at) VALUES ($1, 'imported', now() - interval '1 day') RETURNING id`,
    [alice],
  );
  assert.equal((await feed.timeline(me, { limit: 1 })).posts[0].id, rows[0].id, 'timelines are ordered by post id, as the cursor is, not by created_at');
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
});

test('write: pages follow the cursor, newest first, with no gaps or repeats', T, async () => {
  const feed = writeFeed();
  const [me, alice, bob] = await users(3);
  await feed.follow(me, alice);
  await feed.follow(me, bob);
  await idsAcrossPowerOfTen(23);
  const posted = [];
  for (let i = 0; i < 23; i += 1) posted.unshift((await feed.post([me, alice, bob][i % 3], `p${i}`)).post.id);
  const pages = await allPages(feed, me, 5);
  assert.deepEqual(pages.map((p) => p.posts.length), [5, 5, 5, 5, 3], 'page sizes: 23 posts in pages of 5, each post once');
  assert.deepEqual(pages.flatMap((p) => ids(p.posts)), posted, 'every post once, newest first');
  assert.equal((await allPages(feed, me, 23)).length, 1, 'with exactly limit posts left, nextCursor should be null');
  const later = await feed.timeline(me, { limit: 3, before: posted[10] });
  assert.deepEqual(ids(later.posts), posted.slice(11, 14), 'before is exclusive: the page starts below it');
  assert.equal((await feed.timeline(me)).posts.length, 20, 'limit defaults to 20');
  const first = (await feed.timeline(me, { limit: 1 })).posts[0];
  assert.deepEqual(Object.keys(first).sort(), ['authorId', 'body', 'createdAt', 'id'], 'posts come back whole, from Postgres');
});

test('write: follow brings in the followee\'s recent posts; unfollow takes them out', T, async () => {
  const feed = writeFeed({ keep: 6 });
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
  assert.deepEqual(ids((await feed.timeline(me)).posts), bobPosts.filter((id) => both.slice(0, 6).includes(id)), 'only Bob\'s posts are left');
  assert.equal(await feed.unfollow(me, alice), false, 'unfollowing again changes nothing');
  const { post } = await feed.post(alice, 'after');
  assert.ok(!ids((await feed.timeline(me)).posts).includes(post.id), 'Alice\'s new posts no longer reach me');

  // A followee with more posts than keep: follow brings in exactly the newest keep, in one
  // pipeline, and unfollow takes them all out in one call.
  const countedRedis = countingRedis(redis);
  feedNumber += 1;
  const big = createWriteFeed({ pool, redis: countedRedis.redis, prefix: `${prefix}${feedNumber}:`, keep: 25 });
  const [dana, carol] = await users(2);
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
  assert.ok(countedRedis.counts.pipelines + countedRedis.counts.commands <= 1, `unfollow made ${countedRedis.counts.commands} Redis calls and ${countedRedis.counts.pipelines} pipelines, want one`);
  assert.deepEqual((await big.timeline(dana, { limit: 30 })).posts, [], 'unfollowing Carol takes out all of her posts');
  const [eve] = await users(1);
  assert.equal(await big.follow(dana, eve), true, 'following someone who has never posted works');
  assert.equal(await big.unfollow(dana, eve), true, 'unfollowing someone who has never posted works too');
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
});

// --- Both --------------------------------------------------------------------------------------

test('both feeds give the same timelines on a random graph', T, async () => {
  const write = writeFeed({ batchSize: 7 });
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
    else if (posts.length) {
      const victim = posts.splice(random(posts.length), 1)[0];
      await write.deletePost(victim.author, victim.id);
    }
  }
  let seen = 0;
  for (const reader of people) {
    for (const limit of [4, 9]) {
      const fromRead = (await allPages(read, reader, limit)).flatMap((p) => ids(p.posts));
      const fromWrite = (await allPages(write, reader, limit)).flatMap((p) => ids(p.posts));
      assert.deepEqual(fromWrite, fromRead, `user ${reader}: the two feeds' timelines should match`);
      seen += fromRead.length;
    }
  }
  assert.ok(seen > 1000, `the readers saw ${seen} posts in all; a random graph this busy shows them far more`);
});
