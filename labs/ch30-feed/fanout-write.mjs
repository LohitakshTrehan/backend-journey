import { createSocial } from './social.mjs';

// Fan-out on write: each user has a feed in Redis, a sorted set of post ids scored by id, so the
// newest are at the top. A post is written into the feed of its author and of every follower, and a
// timeline read is one range read plus one query for the posts' contents.
export function createWriteFeed({ pool, redis, prefix = '', keep = 800, batchSize = 1000 }) {
  const social = createSocial(pool);
  const feedKey = (userId) => `${prefix}feed:${userId}`;

  // Adds one post to many feeds in one round trip, and trims each feed to its newest `keep` posts.
  async function addToFeeds(userIds, postId) {
    // TODO (Chapter 30): start a pipeline with redis.multi(). For each user, queue a zAdd to their
    // feed with { score: Number(postId), value: postId }, and a zRemRangeByRank that removes all but
    // the newest `keep` (ranks count from the lowest score: 0 to -(keep + 1)). Then send them all
    // at once with .execAsPipeline(), and await it: post must not return before the feeds have the
    // post, and a write that fails must make it fail.
  }

  return {
    name: 'write',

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

    // Deletes the row only: feeds keep the id, and timeline skips ids whose post is gone.
    deletePost: (authorId, postId) => social.deletePost(authorId, postId),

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
  };
}
