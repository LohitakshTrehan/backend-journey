# 30 · News feed and fan-out: pushing posts, pulling them, and celebrities

A home feed is everyone you follow merged together, newest first, and the design question is when to do the merge: when a post is written, or when a feed is read. You'll build both behind one interface on Postgres and Redis, then measure them on a follower graph with one celebrity of 100,000 followers.

## You already build feeds

You've built an infinite scroll, a "new posts" pill, and a post that appears the moment you press Share. Each has a server side.

| On the frontend | On the server |
| --- | --- |
| Infinite scroll asks for the next page with a cursor | A feed read in pages, each starting below the last post you saw |
| A list that shows the same post twice after new ones arrive | Offset paging over a list that grows at the top |
| A "new posts" pill that polls for anything newer | Reading the feed above its newest id (Chapter 31 pushes it instead) |
| Your own post shows at once, before the server answers | The author's own feed written first, so they read their own write (Chapter 19) |
| A virtualized list that keeps only the rows near the screen | A feed that keeps only its newest 800 posts |

## The load that decides the design

Chapter 25 used Twitter's 2012 numbers. About 4,600 tweets arrived a second on average, 12,000 at the peak, and home timelines were read about 300,000 times a second. A tweet reached 75 followers on average, but some accounts had more than 30 million, and Twitter aimed to deliver each tweet to every follower within five seconds (Ref: DDIA: chapter 1 page 11-13).

Writing 12,000 tweets a second is easy. The hard part is the fan-out: how many timelines one tweet must reach. So the number that decides the design is the distribution of followers per user, weighted by how often each user posts (Ref: DDIA: chapter 1 page 13). The weight matters because a user with a million followers who never posts costs nothing, while one who posts 20 times a day costs 20 million writes a day. The average of 75 hides the accounts with millions.

## Three ways to build a timeline

**Fan-out on read** (pull). A post is one row. Each timeline read finds everyone the reader follows, takes their newest posts, and merges them (Ref: DDIA: chapter 1 page 11).

- Example: the lab's `timeline` query selects the newest posts whose author is the reader or someone they follow, through an index on `(author_id, id DESC)`.
- Pros: a post costs one insert, however many followers its author has. Follows, unfollows and deletes take effect on the very next read. Nothing is stored twice.
- Cons: every read does the merge again. In the lab's graph, a typical reader who follows 21 people made Postgres read 1,969 posts, 1,620 of them the celebrity's, to return 21. Reads outnumber posts by about 65 to 1 at Twitter, so the work lands on the busy side. Early Twitter did this, and its databases struggled to keep up with timeline reads (Ref: DDIA: chapter 1 page 12).

**Fan-out on write** (push). Each user has a timeline stored ahead of time, like a mailbox. A post is written into the timeline of every follower, and a read takes the top of your own (Ref: DDIA: chapter 1 page 12).

- Example: the lab writes each post's id into a Redis sorted set per follower, Chapter 9's kind of set that keeps its members in order of a score. It reaches 1,000 followers per round trip with a **pipeline**: many commands sent together, without waiting for each one's answer.
- Pros: a read is one range read and one lookup of the posts' text, whoever you follow. Twitter switched to this, because reads were almost two orders of magnitude more frequent than posts.
- Cons: a post costs a write per follower: 75 on average turned 4,600 tweets a second into 345,000 timeline writes a second (Ref: DDIA: chapter 1 page 12). One celebrity post means millions of writes, and in 2013 a tweet could take up to five minutes to reach 31 million followers. Every post is stored once per follower. A follow, unfollow or delete must also change stored timelines.

**The hybrid.** Fan out on write for most authors, and exclude the few with huge followings. A reader's timeline is their stored feed, merged at read time with the newest posts of the celebrities they follow (Ref: DDIA: chapter 1 page 13).

- Example: authors with more than 10,000 followers are celebrities. A reader who follows three of them gets their stored feed plus one query for those three authors' newest posts.
- Pros: writes stay bounded, because no post fans out to more than 10,000 feeds, and most reads stay cheap, because most readers follow few celebrities.
- Cons: two code paths, a threshold to choose, and a merge that must page correctly across both. A user who crosses the threshold changes path. Going up, their old posts stay in feeds and also come back from the celebrity query, so the read must drop repeated ids; going down, their recent posts must be backfilled (copied in after the fact) into their followers' feeds. Hard problem 1 builds it.

|  | A post costs | A read costs | Storage | Follow, unfollow and delete |
| --- | --- | --- | --- | --- |
| Fan-out on read | One insert | A merge of the newest posts of every followee, a user the reader follows | Each post once | Seen on the next read |
| Fan-out on write | A write per follower | One range read and one lookup | Each post id once per follower | Change stored feeds |
| Hybrid | A write per follower, up to the threshold | One range read, one lookup, plus the celebrities' posts | Each post id once per follower, celebrities' once | Both |

The picture runs one small graph under each design. Press **The star posts**, then **You read**, and switch between **On read**, **On write** and **Hybrid** to compare the copies made with the lists opened. A list is one stored feed, or one author's newest posts.

![Ordinary posts are copied ahead; the star's are fetched when you read](../images/ch30-feed-paths.png)

*[Click here to play with this interaction](../assets/ch30-feed-paths/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e492f017-838e).*

The stored timeline is a cache of a query, kept up to date as posts arrive. It's a read-optimized copy of the data, written in the shape a read wants: denormalized (Chapter 17), because one post appears in many timelines (Ref: DDIA: chapter 11 page 461-462). Caches, indexes and materialized views (a query's result, stored and kept up to date) all move work from the read path, done when someone asks, to the write path, done as data arrives. Fan-out on write moves the merge to the write path, and the hybrid draws that line differently for celebrities (Ref: DDIA: chapter 12 page 509-511).

## Where a stored feed lives

Fan-out on write needs a place for each user's timeline. Four choices:

- **A Redis list per user**, Twitter's choice. Example: `LPUSH feed:42 9001` puts the id at the front, then `LTRIM feed:42 0 799` keeps the first 800 entries and drops the rest. Twitter stored each tweet's id, its author's id and 4 bytes of flags (retweet, reply), in a Redis cluster with a couple of terabytes of RAM, and kept three copies of each, on different machines. Pros: pushing and trimming are cheap, and memory per entry is small. Cons: order is the order of pushes, not of ids, so two fan-outs that interleave can leave an older post above a newer one. Say a celebrity's post 9001 is still going out when a friend's 9002 reaches your list: 9001 is pushed after it, and lands on top. Paging needs offsets or a scan, and merging a new followee's old posts in means rewriting the list.
- **A Redis sorted set per user**, the lab's choice. Example: `ZADD feed:42 9001 9001`, with the post id as both score and member, then `ZREMRANGEBYRANK feed:42 0 -801` to keep the newest 800. Ranks count up from the lowest score, and negative ones count back from the highest, so 0 to -801 is everything below the top 800. Pros: always in id order, however fan-outs interleave; a page is `ZRANGE ... BYSCORE REV`, which reads scores from high to low, starting below the cursor; and backfilling a followee's posts is one more `ZADD`. Adding the same post twice changes nothing, so a retried fan-out is safe. Cons: about 100 bytes per entry in the lab's measurement (an 800-entry feed took 75 to 83 KB); in a quick check, the same 800 ids took 79 KB in a sorted set and 4 KB in a list. A list packs its entries side by side, while a sorted set this long keeps a hash table and a skip list (Chapter 16) to find and order them. Scores are 64-bit floats, exact only up to 2^53, so a Snowflake ID (Chapter 29) can't be a score. Use its time in milliseconds as the score and the ID as the member, and the cursor then needs both: posts made in the same millisecond share a score, and a cursor of the score alone skips them. Or give every member the score 0, store the IDs at one fixed width, and page with `ZRANGE ... BYLEX REV`, which orders members as strings. Without the fixed width, "9" would come above "10".
- **A table on disk, one partition per user**, in a wide-column store such as Cassandra (Chapter 17). Example: `PRIMARY KEY (user_id, post_id)` with `post_id` sorted descending, so a page is a slice of one partition. Pros: far cheaper per byte than RAM, so every user can have a long feed, and it survives restarts. Cons: slower reads than memory, and a celebrity's fan-out is millions of disk writes.
- **No stored feed, but each author's recent posts in a cache.** Example: Redis keeps each author's last 100 post ids, and a read merges the lists of everyone you follow. Pros: one write per post, with reads served from memory. Cons: a read still touches one list per followee, which is hundreds for heavy readers. It's fan-out on read with faster storage, and it's how the hybrid usually serves the celebrities' side.

## What a feed holds

A feed can hold post ids, or whole posts.

- **Ids only**, as Twitter and the lab do. A read takes a page of ids, then loads the posts in one batch, which is called hydration (no relation to React's, which makes server-rendered HTML interactive). Pros: a feed entry is a few bytes; an edit changes one row, not millions of copies; and a deleted post is simply missing when the page loads. Cons: every read makes a second lookup, so the posts themselves must be cached too. Twitter kept the last month and a half of tweets in memory for this.
- **Whole posts.** Pros: a read is a single lookup. Cons: every copy must change when a post is edited or deleted, and storage grows with the size of a post times its followers.

Holding ids also decides where the rules live. A post deleted after its fan-out stays in a million feeds as an id; the read drops it when the lookup finds nothing, and reads further down to keep the page full. Blocks, muted words and private accounts work the same way: filter at read time, against the current rules, rather than trust what was true at fan-out time. The same holds for an unfollow that lands while a fan-out is in flight: the fan-out read the follower list before the unfollow, so the post can still arrive in the feed. A follow's backfill that finishes after an unfollow leaves stray posts too. Either filter followees at read time as well, or accept the strays until they're trimmed.

A stored feed forgets what it trims. Say you follow an author with 800 recent posts: the backfill fills your feed with them, and the trim drops everyone else's. Unfollow that author a minute later, and taking their posts out leaves your feed empty, although you still follow 20 people. So an unfollow must also refill the feed from Postgres, which fan-out on read never needs. Deleting many posts at once has the same effect, because a deleted post's id keeps its place among the 800. The lab leaves that case alone; the repair is to clear such a feed, and let Hard problem 2's rebuild fill it on the next read.

## Pages and order

Paging by offset (`?offset=20`) breaks on a feed: when five new posts arrive between two pages, the second page starts five posts too early and repeats them. Paging by cursor (`?before=9001`) asks for posts below the last one you saw, so new posts at the top change nothing. Chapter 10 paged the notes this way, and the lab does too.

A cursor needs an order every server agrees on. The lab sorts by post id, which Postgres hands out in increasing order. That is the order inserts start, not the order they commit (Chapter 29). So a post with a smaller id can become visible after a reader has read past its place, and a check for posts above the newest id misses it. A feed tolerates that; a bank statement wouldn't.

Chronological isn't the only order. A ranked feed takes candidates (from a stored feed, from celebrities, from suggestions) and scores each, for example by how often you interact with its author.

- **Chronological.** Pros: predictable, cheap, and easy to page. Cons: someone who follows 2,000 accounts sees only the last few minutes.
- **Ranked.** Pros: the posts a reader most likely wants come first. Cons: a model to train and serve, a latency budget for scoring hundreds of candidates on every read, and pages that need a snapshot of the ranking, or the order shifts as you scroll.

## When the fan-out runs

The lab fans out inside `post`: the request returns once every feed has the post. There are two choices:

- **In the request.** Example: for the celebrity, the lab's `post` writes 100,001 feeds before it answers. Pros: simple, and when it returns, every follower can see the post. Cons: the author waits for the fan-out; in the lab, about half a second for the celebrity. A crash halfway leaves some feeds without the post, and nothing retries. If the author presses Share again, `post` inserts a second row, and the followers it had reached see the post twice. So a retry must repeat the fan-out without the insert, with an idempotency key (Chapter 10) to tell that it's the same post.
- **In the background.** Example: `post` saves the row and the author's own feed, then queues a job, and workers fan out (Chapter 9's queue, or Chapter 26's events). Pros: the author waits for one insert, workers can be added for big fan-outs, and a failed job is retried; adding an id to a sorted set twice is harmless. Cons: followers see the post seconds later, and a celebrity's job can delay everyone else's unless it has a lane of its own.

Either way, fan-outs of different sizes finish at different times: in 2013, celebrities who replied to each other caused replies to arrive before the tweets they answered. And either way, write the author's own feed first, so they see their post at once.

## Who gets a stored feed

Twitter fanned out only to active users, those who had logged in within 30 days. Everyone else had no timeline in Redis, and the first read after their return rebuilt it from disk: find who they follow, load each one's recent tweets, and write the merged result back. A Redis that restarts empty forces the same rebuild for every user.

That works because the stored feed is derived data: a copy worked out from other data, as Chapter 26's derived systems hold. Postgres holds the truth: users, follows and posts. Every feed can be computed again from it, so losing a feed costs time, never data. Hard problem 2 builds feeds for active users only.

## What the lab builds

`social.mjs` is the Postgres side both feeds share: users, follows, posts, and queries such as `followerPage` and `postsByIds`. It is complete. `fanout-read.mjs` is fan-out on read, where you write `timeline`, one query. `fanout-write.mjs` is fan-out on write: you write `addToFeeds`, `post`, `follow`, `unfollow` and `timeline`. Both feeds have the same methods: `post`, `deletePost`, `follow`, `unfollow` and `timeline`. `seed.mjs` and `bench.mjs` build a follower graph with a celebrity, and measure both feeds on it; both are complete.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, "Describing Load", page 11-13: the Twitter example this chapter builds.
- **AlgoMaster** System Design Interviews: [Fanning Out Updates](https://algomaster.io/learn/system-design-interviews/fanout) and [Design Facebook News Feed](https://algomaster.io/learn/system-design-interviews/design-fb-news-feed).
- **Jordan has no life** (YouTube): [Design the Facebook/Twitter News Feed](https://www.youtube.com/watch?v=qogwP78LzAk).
- **Free:** High Scalability's summary of Twitter's 2013 talk, [The Architecture Twitter Uses to Deal with 150M Active Users, 300K QPS, a 22 MB/S Firehose, and Send Tweets in Under 5 Seconds](https://highscalability.com/the-architecture-twitter-uses-to-deal-with-150m-active-users/), and the talk itself, [Timelines at Scale](https://www.infoq.com/presentations/Twitter-Timeline-Scalability/) on InfoQ.

**Go deeper:**

- **DDIA** chapter 11, "Deriving several views from the same event log", page 461-462, where home timelines are read-optimized state. Chapter 12, the start of "Observing Derived State" through "Materialized views and caching", page 509-511, on the write path and the read path.
- **AlgoMaster** System Design Interviews: [Design Instagram](https://algomaster.io/learn/system-design-interviews/design-instagram), [Design Likes Counting System](https://algomaster.io/learn/system-design-interviews/design-likes-counting-system) and [Handling Hot Keys](https://algomaster.io/learn/system-design-interviews/hot-keys). System Design: [Materialized Views](https://algomaster.io/learn/system-design/materialized-views).
- **Jordan has no life:** the news feed's [Deep Dives](https://www.youtube.com/watch?v=mT3y0k_0ZBQ) video, and [Design the Facebook Like Button](https://www.youtube.com/watch?v=RLdh1vQsVIQ).
- **Free:** Redis's [sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/), [ZRANGE](https://redis.io/docs/latest/commands/zrange/) and [pipelining](https://redis.io/docs/latest/develop/using-commands/pipelining/) pages.

## Lab

The lab is a Node project in `labs/ch30-feed/`, with `pg` and `redis`. It needs the Postgres from Chapter 4 and the Redis from Chapter 8. Its tests make their own database from `TEST_DATABASE_URL` (named after it, plus `_ch30`), and their own Redis key prefix:

```bash
cd labs/ch30-feed
npm install
TEST_DATABASE_URL=postgres://localhost/notes_test node --test
```

The starter has these files:

- `fanout-read.mjs`: `timeline`, which you write; the rest is complete
- `fanout-write.mjs`: `addToFeeds`, `post`, `follow`, `unfollow` and `timeline`, which you write; `deletePost`, complete
- `social.mjs` and `schema.sql`: the tables and their queries, complete
- `seed.mjs` and `bench.mjs`: the follower graph and the measurements, complete
- `helpers.mjs`: the tests' database, key prefix, and wrappers that count queries and Redis calls
- `feed.test.mjs`: 12 tests, 4 for fan-out on read, 7 for fan-out on write and 1 that compares them

At the start, all 12 fail.

### Step 1: fan-out on read

Write `timeline` in `fanout-read.mjs`:

```js
    // The newest posts by the reader and everyone they follow, older than `before` if it's given.
    // Returns { posts, nextCursor }: nextCursor is the id to pass as `before` for the next page, or
    // null when there are no more posts.
    async timeline(userId, { limit = 20, before = null } = {}) {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError(`limit must be a whole number above 0, not ${limit}`);
      }
      // TODO (Chapter 30): one pool.query that selects id, author_id, body and created_at from posts
      // whose author is the reader or someone they follow (a subquery on follows), with id below
      // `before` when it isn't null, newest first by id, and LIMIT limit + 1. Turn the first `limit`
      // rows into posts with toPost. If a row came back beyond them, nextCursor is the last post's
      // id; otherwise null.
      return { posts: [], nextCursor: null };
    },
```

```bash
node --test --test-name-pattern '^read'
```

The check on `limit` is already there: a page of 0 posts has no last post to make a cursor from. The tests check the order, the pages, that a follow shows on the next read, and that a page is one query. One test inserts a post whose `created_at` is ten years ago: the order is by id, as the cursor is.

<details><summary>Hint 1: the reader's own posts</summary>

One `IN` covers both: everyone the reader follows, and the reader. Pass `before` as a parameter even when it's null, and let the condition ignore it then, so one query serves every page:

```sql
WHERE author_id IN (SELECT followee_id FROM follows WHERE follower_id = $1 UNION ALL SELECT $1)
  AND ($2::bigint IS NULL OR id < $2)
```

</details>

### Step 2: fanning out a post

Write `addToFeeds`, then `post`, in `fanout-write.mjs`. In Chapter 9, `redis.multi()` collected commands, and `.exec()` ran them as one group with nothing in between. End the same chain with `.execAsPipeline()`, and the commands still travel together, but Redis may run other clients' commands between them. A fan-out doesn't mind that:

```js
  // Adds one post to many feeds in one round trip, and trims each feed to its newest `keep` posts.
  async function addToFeeds(userIds, postId) {
    // TODO (Chapter 30): start a pipeline with redis.multi(). For each user, queue a zAdd to their
    // feed with { score: Number(postId), value: postId }, and a zRemRangeByRank that removes all but
    // the newest `keep` (ranks count from the lowest score: 0 to -(keep + 1)). Then send them all
    // at once with .execAsPipeline(), and await it: post must not return before the feeds have the
    // post, and a write that fails must make it fail.
  }
```

```js
    // Saves the post, then writes its id into the author's feed and every follower's, a page of
    // followers at a time. Returns { post, fanout }, where fanout counts the feeds written.
    async post(authorId, body) {
      const post = await social.insertPost(authorId, body);
      // TODO (Chapter 30): page through the followers with social.followerPage(authorId, { after,
      // limit: batchSize }), starting from after = '0' and moving `after` to each page's last id.
      // Await addToFeeds once per page, with the author's own feed added to the first. Stop after a
      // page shorter than batchSize, and count every feed written.
      return { post, fanout: 0 };
    },
```

`followerPage` reads followers by keyset, in id order, so each page is one short index scan, as Chapter 10's cursors were:

```js
    // One page of a user's followers: up to limit ids above `after`, in increasing order. Pass the
    // last id of one page as `after` to get the next, so each page is one short index scan.
    async followerPage(userId, { after = '0', limit = 1000 } = {}) {
      const { rows } = await pool.query(
        `SELECT follower_id FROM follows WHERE followee_id = $1 AND follower_id > $2
         ORDER BY follower_id LIMIT $3`,
        [userId, after, limit],
      );
      return rows.map((row) => row.follower_id);
    },
```

```bash
node --test --test-name-pattern 'reaches|keeps only'
```

The first test gives an author 2,500 followers, with a `batchSize` of 700, and counts what `post` sends. It wants the followers read 700 at a time, in 4 queries, and one pipeline per page, sent with `execAsPipeline` and answered before the next page is read; no command may go on its own. (`exec()` would send each page as one MULTI/EXEC transaction, which the fan-out doesn't need. On Redis Cluster, a page's feeds sit in many slots, Chapter 20's fixed groups of keys, on several nodes. The node-redis client sends a whole pipeline to the node of its first key, so the writes must be split by node either way. `exec()` would fail outright, because Redis Cluster refuses a transaction whose keys sit in more than one slot.) It also checks that `post` doesn't return before its pipelines are answered. When a feed can't be written, `post` must fail, and the author's own feed, written with the first page, must still have the post.

<details><summary>Hint 1: ranks count from the bottom</summary>

`zRemRangeByRank(key, 0, -(keep + 1))` removes ranks 0 up to the (keep + 1)th from the top. Rank 0 is the lowest score, the oldest post, and -1 the highest, so the newest `keep` survive. If the set has `keep` or fewer entries, the range is empty and nothing is removed.

</details>

### Step 3: reading a stored feed

Write `timeline`:

```js
    // The feed's newest posts older than `before`, with their contents from Postgres. Ids whose post
    // was deleted are skipped, and the next ids read in their place, so a page stays full.
    async timeline(userId, { limit = 20, before = null } = {}) {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError(`limit must be a whole number above 0, not ${limit}`);
      }
      // TODO (Chapter 30): you want limit + 1 live posts (the extra one says whether there's a next
      // page). Loop until you have them:
      // 1. Read limit + 1 ids from the feed, newest first, with scores below `before`:
      //    redis.zRange(key, max, '-inf', { BY: 'SCORE', REV: true, LIMIT: { offset: 0, count } }),
      //    where max is '+inf' at first, or `(${before}` (the parenthesis excludes it). Ask for
      //    limit + 1 every time, however few are still missing: after 500 deleted posts in a row,
      //    asking for the one still missing would take 500 round trips.
      // 2. Load them with social.postsByIds, and keep the ones it found, in the feed's order.
      // 3. Stop if the feed had fewer ids than you asked for; otherwise go round again from below
      //    the last id read.
      // Return the first `limit` posts, and nextCursor as the last one's id if there were more.
      return { posts: [], nextCursor: null };
    },
```

```bash
node --test --test-name-pattern 'write: (a timeline|pages|deleted|posts made)'
```

<details><summary>Hint 1: why loop at all</summary>

When the post behind an id has been deleted, `postsByIds` doesn't return it, so one read can come back short. Read again from below the last id you read, not the last post you kept: the deleted ids are between them. Ask for `limit + 1` ids every time. If you asked only for the one post still missing, 500 deleted posts in a row would take 500 round trips. Stop when Redis returns fewer ids than you asked for, because the feed has run out.

</details>

<details><summary>Hint 2: the order of the page</summary>

`postsByIds` returns a `Map`, in whatever order Postgres found the rows. Walk the ids from Redis, which are newest first, and look each one up in the map.

</details>

### Step 4: follow and unfollow

Write the rest of `follow` and `unfollow`. Both save the change in Postgres first, so a try that fails after that leaves Postgres right and the feed wrong. That's why both write the feed even when the row was already right: trying again then repairs it.

```js
    // Saves the follow, then merges the followee's newest posts into the follower's feed. Returns
    // whether the follow is new.
    async follow(followerId, followeeId) {
      if (followerId === followeeId) return false; // your own posts are always in your feed
      const added = await social.follow(followerId, followeeId);
      // TODO (Chapter 30): take the followee's `keep` newest post ids (social.recentPostIds), and in
      // one pipeline zAdd them all to the follower's feed and trim it to `keep`, as addToFeeds does.
      // Skip it if there are none: a ZADD with no members is an error. Do it even when `added` is
      // false: the last try may have saved the follow and then failed to reach Redis, and following
      // again must repair the feed.
      return added;
    },
```

```js
    // Removes the follow, then the followee's posts from the follower's feed. Only the followee's
    // newest `keep` posts can be in it: any older one would have been trimmed by those newer ones.
    // Those posts had pushed other people's out, and a feed forgets what it trims, so it's then
    // refilled from Postgres. Returns whether there was a follow to remove.
    async unfollow(followerId, followeeId) {
      if (followerId === followeeId) return false; // your own posts are always in your feed
      const removed = await social.unfollow(followerId, followeeId);
      // TODO (Chapter 30): even when `removed` is false, so that a second try repairs the feed:
      // 1. zRem the followee's `keep` newest post ids from the follower's feed, in one call. Skip it
      //    if there are none: a ZREM with no members is an error too.
      // 2. After that, read the newest `keep` post ids by the follower and everyone they follow now,
      //    with pool.query: Step 1's query, for ids only.
      // 3. In one pipeline, zAdd them to the feed and trim it, as follow does. Add, and never replace
      //    the feed: a post may have arrived since the query. Reading after the zRem matters too: if
      //    the user followed them again while this ran, the refill puts their posts back.
      return removed;
    },
```

```bash
node --test
node --test --test-concurrency=7
```

The test for these two methods makes calls to Redis fail, and has other people post and follow between your steps, so their order matters. The last test builds a random graph of 25 users with 600 steps of posts, follows, unfollows and deletes, and checks that both feeds give every user the same timeline, page by page. Then it does that again without deletes, with feeds that keep 12 posts, and compares the newest 12.

### Step 5: measure them

`bench.mjs` makes a database of 100,001 users. User 1 is the celebrity, whom everyone else follows. Each other user follows 20 more, drawn so that low ids are far more popular, and every 100th user is a heavy reader who follows 500 more. There are 500,000 posts, more of them by popular users. Seeding takes about 40 seconds, the first time only:

```bash
DATABASE_URL=postgres://localhost/feed_bench node bench.mjs
```

It creates the database if it's missing and keeps it for the next run, but deletes its feeds from Redis, under `bench:`, when it's done. It posts as three authors, five times each, with both feeds. Then it builds the stored feeds of 1,300 readers, 1,000 typical and 300 heavy, picked at random, from Postgres and reads each reader's first page with both feeds, one read at a time, then 16 at a time for three seconds. Four runs of the reference on the 4-core sandbox gave these ranges:

| Author | Followers | A post, fan-out on read | A post, fan-out on write |
| --- | --- | --- | --- |
| Typical | 24 | 0.8 to 1.2 ms | 1.9 to 2.8 ms |
| Popular | 6,136 | 1.0 to 1.3 ms | 37 to 39 ms |
| Celebrity | 100,000 | 0.8 to 1.2 ms | 448 to 553 ms |

| Readers | Follow, on average | Read p50, on read | Read p50, on write | Read p99, on read | Read p99, on write |
| --- | --- | --- | --- | --- | --- |
| Typical | 21 | 1.86 to 1.90 ms | 0.26 to 0.57 ms | 2.8 to 3.4 ms | 1.0 to 2.1 ms |
| Heavy | 520 | 5.1 ms | 0.21 to 0.43 ms | 7.3 to 7.4 ms | 0.9 to 1.2 ms |

Sixteen readers at a time got about 1,650 reads a second from fan-out on read, and 8,600 to 10,400 from fan-out on write. Your numbers will differ; their ratios are the point. Under fan-out on write, a celebrity's post takes 160 to 290 times as long as a typical one's; under fan-out on read, they cost the same. Under fan-out on read, a typical reader's median read takes 3 to 7 times as long, a heavy reader's 12 to 24 times, and the database serves about 5 to 6 times fewer reads a second. At Twitter's 300,000 reads and 4,600 posts a second, the reads decide.

The chart draws the medians from both tables. In each panel, one design stays nearly flat and the other climbs, so the question is which panel your traffic lives in.

![Fan-out on write pays when you post, fan-out on read when you read](../images/ch30-two-costs.png)

To see where fan-out on read spends its time, ask Postgres for the plan of one typical reader's page:

```bash
psql feed_bench -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, author_id, body, created_at FROM posts
  WHERE author_id IN (SELECT followee_id FROM follows WHERE follower_id = 50001 UNION ALL SELECT 50001)
  ORDER BY id DESC LIMIT 21"
```

In the reference's run, it read every post of all 22 authors, 1,969 rows, through the index `posts_by_author`, then kept the top 21 with a top-N heapsort, which holds on to only the newest 21 as it goes (Chapter 4). The celebrity's 1,620 posts were most of them.

That's this query's plan, not a law of fan-out on read. A `LATERAL` join runs a subquery once for each row of the table before it, so it can ask each author for at most 21 posts:

```bash
psql feed_bench -c "SET enable_bitmapscan = off" -c "EXPLAIN (ANALYZE, BUFFERS)
  SELECT p.id, p.author_id, p.body, p.created_at
  FROM (SELECT followee_id AS id FROM follows WHERE follower_id = 50001 UNION ALL SELECT 50001) a
  CROSS JOIN LATERAL (SELECT * FROM posts WHERE author_id = a.id ORDER BY id DESC LIMIT 21) p
  ORDER BY p.id DESC LIMIT 21"
```

In this plan, Postgres walks `posts_by_author` newest first and stops at 21 posts an author, so it reads 130 to 260 rows for such a reader, in about a millisecond. Now leave out the `SET`. Postgres estimates about 8 posts per author, so on this graph it picks a bitmap scan for the subquery instead. A bitmap scan collects every matching row's place from the index, then reads them all, so the join reads every post again and is no faster. Either way, the join still looks up each followee in the index, 522 times for a heavy reader, and that per-followee cost never goes away. The bench also prints the memory one 800-entry feed takes in Redis: 75 to 83 KB in the reference's runs, so 10 million active users would need roughly 800 GB of RAM for their feeds, before replicas.

## Break it

1. **Never trim.** In `addToFeeds`, delete the `zRemRangeByRank` line. `write: each feed keeps only its newest posts` fails with `the feed should be trimmed to keep: 10` and `15 !== 10`. Nothing else notices, and that's the danger: each feed grows by one entry per post forever, about 100 bytes each.
2. **Await each feed.** Replace the pipeline in `addToFeeds` with a loop that awaits `redis.zAdd` and `redis.zRemRangeByRank` for one user at a time. `write: a post reaches its author and every follower` fails with `every feed write should go through a pipeline: redis.multi() ... .execAsPipeline()` and `5002 !== 0`: two commands for each of 2,501 feeds. Then run `bench.mjs`: in four runs, the celebrity's post took 3.8 to 8.6 seconds this way, and the popular author's 0.44 to 0.93 s, where the table above shows 448 to 553 ms and 37 to 39 ms with the pipeline. Each command waited a round trip.
3. **Don't refill after a deletion.** Make `timeline` read Redis only once: after keeping the posts it found, stop, instead of reading again for the ones still missing. `write: deleted posts drop out, and pages stay full` fails with `four deleted posts in a row are skipped, and the page is still full`: the page holds one post, not two. The random-graph test fails too, with `the two feeds' timelines should match`.
4. **Include the cursor.** In `timeline`, drop the parenthesis that makes the range exclusive:

   ```js
   let max = before === null ? '+inf' : `${before}`;
   ```

   Every page now starts with the last post of the page before. `write: pages follow the cursor` fails with `page sizes: 23 posts in pages of 5, each post once`, and the timeline-read, deleted-posts and random-graph tests fail too.

## Check

**1. Twitter moved from fan-out on read to fan-out on write. What about its load made that the right move?**

<details><summary>Answer</summary>

Reads outnumbered posts by about 65 to 1: 300,000 timeline reads a second against 4,600 tweets. Fan-out on read repeats the merge on every read, so the expensive work happened at the busiest rate. Fan-out on write does the merge once per post and follower, and the average fan-out of 75 made that 345,000 cheap writes a second, in exchange for reads that are a single lookup. Work moved from the frequent operation to the less frequent one.

</details>

**2. Why does one celebrity hurt fan-out on write so much more than a million ordinary users posting, and what does the hybrid change?**

<details><summary>Answer</summary>

A post's cost under fan-out on write grows with its author's followers. A million ordinary users with 75 followers each cost 75 writes per post, spread evenly. One celebrity with 30 million followers costs 30 million writes for a single post, all at once, which delays every other fan-out queued behind it. The hybrid skips fan-out for authors above a threshold, and merges their recent posts into a reader's feed at read time. Each reader follows few celebrities, so the extra read is small, and no post fans out to more than the threshold.

</details>

**3. Why does a stored feed hold post ids rather than whole posts?**

<details><summary>Answer</summary>

A post id is a few bytes, and a post appears in as many feeds as its author has followers, so whole posts would multiply storage by the post's size. An edit or delete would also have to change every copy. With ids, the post lives in one place, and a read loads the current version of each post in one batch. That load is where deleted posts, blocks and privacy rules are applied, against what's true now.

</details>

**4. Redis restarts empty, and every stored feed is gone. What do users see, and how does the system recover?**

<details><summary>Answer</summary>

No post is lost, because Postgres holds the users, follows and posts; the feeds were derived from them. Until a feed is rebuilt, a reader sees an empty or short timeline. The fix is to rebuild a feed when it's missing, by running the fan-out-on-read query once and writing its result into Redis, as Twitter did for users who returned after 30 days. Rebuilding everyone at once would load Postgres heavily, so rebuild on first read, and protect the database with a limit on concurrent rebuilds. A missing key can't be the signal, because new fan-outs recreate a feed at once, holding a post or two: keep a key that marks each feed as built, as Hard problem 2 does, and rebuild when it's absent.

</details>

**5. Why does the lab keep each feed in a sorted set scored by post id, rather than a list?**

<details><summary>Answer</summary>

Two posts fanned out at the same time can reach a follower's list in either order, so a list can hold an older post above a newer one, while a sorted set always reads in id order. A page is then a range of scores below the cursor, with no offsets. Backfilling a new followee's old posts is a plain `ZADD` that lands each in its place, where a list would need rewriting. And adding the same id twice changes nothing, so a fan-out that's retried after a crash can't duplicate entries. The price is memory: in a quick check, 800 ids took 79 KB as a sorted set and 4 KB as a list.

</details>

## Hard problems

**1. The hybrid.** Add `createHybridFeed({ pool, redis, threshold })` with the same methods. An author with more than `threshold` followers isn't fanned out; a read merges the reader's stored feed with the newest posts of the celebrities they follow, and pages across both with one cursor. Done when the random-graph test passes against it with a threshold of 3 (so several users count as celebrities), and a copy of `bench.mjs` with the hybrid added shows the celebrity's post costing about what an insert does. Your write-up has the read p50 and p99 of typical and heavy readers next to the two feeds' numbers.

<details><summary>Answer</summary>

A page needs the newest `limit + 1` posts from two sorted sources: the stored feed below the cursor, and the celebrities' posts below the cursor (one query: `author_id = ANY(celebrities) AND id < before ORDER BY id DESC LIMIT limit + 1`). Merge them, drop any id that comes from both, take the top `limit + 1`, and the cursor still works, because both sources are sorted by the same id. Find the reader's celebrities at read time: keep one set of every celebrity, and intersect it with the reader's follows, so an author crossing the threshold changes one set, not every follower's. When an author crosses it, their old posts are still in stored feeds and now also come back from the celebrity query, which is why the merge drops repeats. When they fall below it, backfill their recent posts into their followers' feeds, or the merge loses them. And a reader who is a celebrity doesn't follow themselves, so their own posts come from neither source: still write each of their posts into their own feed, one write, or add them to their own celebrity query.

A full stored feed also ends the timeline. Say yours holds 800 posts, down to id 5,000. A page below that finds no more ids in the feed, but the celebrity query still answers, so it would show only celebrities, as if your friends had never posted before. When the feed is full (`ZCARD` gives `keep`), stop at its last entry, or read older pages with fan-out on read.

</details>

**2. Feeds for active users only.** Fan out only to users who have read their timeline in the last 30 days, and rebuild a missing feed on its first read. Done when a test shows that an inactive user gets no fan-out writes, and that their first read returns the same timeline as fan-out on read. Another test must show that a post made while their feed is being rebuilt is never lost: give the rebuild a hook that pauses it between its query and its write.

<details><summary>Answer</summary>

The race: the rebuild reads the newest posts from Postgres, a new post commits and its fan-out skips the user (no feed yet), then the rebuild writes its result, without the new post. The fan-out ran too early and the query too late. One fix is to mark the user active before the rebuild's query runs, so fan-out includes them. Then write the rebuild with `ZADD`, never `DEL` and replace. The new post reaches the feed either through the fan-out or through the query, and adding it twice is harmless. A key that marks the feed as built tells a read whether to trust a feed that holds only a post or two.

</details>

**3. Fan-out in the background.** Make `post` save the row and the author's own feed, then add a job to a Redis stream; a worker in its own process does the fan-out, as Chapter 9's did. Done when a test kills the worker halfway through a 2,500-follower fan-out, a restarted worker finishes it with every follower holding the post exactly once, and your write-up has the delivery lag (post to the last follower's feed) for the celebrity, with one worker and with four.

<details><summary>Answer</summary>

The restarted worker repeats the pages the dead one had already written, and `ZADD` of the same member is a no-op, so repeats are harmless; a list's `LPUSH` would have duplicated them. To share one celebrity post among four workers, split the job by follower range: one job per 10,000 followers, using `followerPage`'s keyset to mark each job's start and end.

</details>

**4. Like counts on a hot post.** Add `like(userId, postId)` and `likes(postId)`: a user likes a post once, and the count reads in one call. Done when 100 concurrent clients send likes from 50,000 different users to one post, with 10,000 of them sent a second time as retries, and the count ends at exactly 50,000. Your write-up compares one Redis counter, N counters summed on read, and a Postgres row, in likes a second and in what each does when a client retries.

<details><summary>Answer</summary>

Once per user needs a record of who liked, and the count must change in the same step as that record, or a crash between the two leaves a like that's never counted. In Redis, do both in one Lua script: `SADD` the user to the post's set, which returns 1 only for a new member, and `INCR` the counter only then; or drop the counter, and count the set's members with `SCARD`. In Postgres, insert a unique (post, user) row and add to the count in one transaction. One set and one counter for a viral post are hot keys: every like goes to one Redis shard, as Chapter 20's hot spots did. Split both by user into N pairs, such as `likes:42:0` to `likes:42:15`, chosen by a hash of the user id, and sum the N counters on read, which is N times the read work. On Redis Cluster, a script's keys must share a slot, so put the post and the shard together in Chapter 27's braces, the hash tag: `likes:{42:3}` for the counter and `likers:{42:3}` for the set. Braces around the post alone would put every shard in one slot. A Postgres row serializes every like on one row lock, which is the slowest of the three.

</details>

**5. Design drill: Instagram's feed.** Design a photo feed for 500 million daily users, ranked rather than chronological, using Chapter 25's seven steps. Done when your design names how candidates are gathered (stored feeds, celebrities, suggestions), where ranking runs and its latency budget, and how media is served (Chapter 36's CDN). It must also say how a page stays stable while the ranking changes. Then compare it with AlgoMaster's Design Instagram and Jordan has no life's news feed videos.

<details><summary>Answer</summary>

Gather candidates from three places: the reader's stored feed, fanned out on write for most authors; the newest posts of the celebrities they follow, as in the hybrid; and suggested posts from accounts they don't follow. Rank a few hundred candidates on every read, within a budget such as 100 ms, with a model whose features (how often the reader engages with an author, the post's age, its early likes) are computed ahead of time. The feed holds only ids; photos come from a CDN (Chapter 36) at sizes for each screen. To keep a page stable, rank once per session: store the ranked list of ids, and page through that snapshot with a cursor, so scrolling never reshuffles what's on screen.

</details>

## Write-up

In `notes/ch30.md`, write three things. First, your bench numbers next to the reference's, and what explains the biggest difference. Second, the threshold you'd choose for the hybrid in the lab's graph, and why. Third, what you would store in each feed entry for the notes app's activity feed (who changed which note), and why.

## At work

For a product you know that shows a feed, an inbox or a list of activity:

1. Find whether it's computed when read, written ahead, or both.
2. Find who its "celebrity" is: the account, team, channel or document with far more followers or watchers than the rest, and what one change by it costs.
3. Find how it pages: by offset or by cursor, and what a user sees when new items arrive while they scroll.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
