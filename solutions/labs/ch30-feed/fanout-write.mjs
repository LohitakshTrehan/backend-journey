import { createSocial } from './social.mjs';

// Fan-out on write: each user has a feed in Redis, a sorted set of post ids scored by id, so the
// newest are at the top. A post is written into the feed of its author and of every follower, and a
// timeline read is one range read plus one query for the posts' contents.
export function createWriteFeed({ pool, redis, prefix = '', keep = 800, batchSize = 1000 }) {
  const social = createSocial(pool);
  const feedKey = (userId) => `${prefix}feed:${userId}`;

  // Adds one post to many feeds in one round trip, and trims each feed to its newest `keep` posts.
  async function addToFeeds(userIds, postId) {
    const pipeline = redis.multi();
    for (const userId of userIds) {
      pipeline.zAdd(feedKey(userId), { score: Number(postId), value: postId });
      pipeline.zRemRangeByRank(feedKey(userId), 0, -(keep + 1));
    }
    await pipeline.execAsPipeline();
  }

  return {
    name: 'write',

    // Saves the post, then writes its id into the author's feed and every follower's, a page of
    // followers at a time. Returns { post, fanout }, where fanout counts the feeds written.
    async post(authorId, body) {
      const post = await social.insertPost(authorId, body);
      let fanout = 0;
      let after = '0';
      let feeds = [authorId]; // the author's own feed goes with the first page of followers
      for (;;) {
        const followers = await social.followerPage(authorId, { after, limit: batchSize });
        feeds.push(...followers);
        if (feeds.length) await addToFeeds(feeds, post.id);
        fanout += feeds.length;
        if (followers.length < batchSize) return { post, fanout };
        after = followers.at(-1);
        feeds = [];
      }
    },

    // Deletes the row only: feeds keep the id, and timeline skips ids whose post is gone.
    deletePost: (authorId, postId) => social.deletePost(authorId, postId),

    // Saves the follow, then merges the followee's newest posts into the follower's feed.
    async follow(followerId, followeeId) {
      const added = await social.follow(followerId, followeeId);
      if (!added) return false;
      const ids = await social.recentPostIds(followeeId, keep);
      if (ids.length) {
        const key = feedKey(followerId);
        await redis
          .multi()
          .zAdd(key, ids.map((id) => ({ score: Number(id), value: id })))
          .zRemRangeByRank(key, 0, -(keep + 1))
          .execAsPipeline();
      }
      return true;
    },

    // Removes the follow, then the followee's posts from the follower's feed. Only the followee's
    // newest `keep` posts can be in it: any older one would have been trimmed by those newer ones.
    async unfollow(followerId, followeeId) {
      const removed = await social.unfollow(followerId, followeeId);
      if (!removed) return false;
      const ids = await social.recentPostIds(followeeId, keep);
      if (ids.length) await redis.zRem(feedKey(followerId), ids);
      return true;
    },

    // The feed's newest posts older than `before`, with their contents from Postgres. Ids whose post
    // was deleted are skipped, and the next ids read in their place, so a page stays full.
    async timeline(userId, { limit = 20, before = null } = {}) {
      const want = limit + 1;
      const live = [];
      let max = before === null ? '+inf' : `(${before}`;
      while (live.length < want) {
        const count = want - live.length;
        const ids = await redis.zRange(feedKey(userId), max, '-inf', {
          BY: 'SCORE',
          REV: true,
          LIMIT: { offset: 0, count },
        });
        if (!ids.length) break;
        const found = await social.postsByIds(ids);
        for (const id of ids) if (found.has(id)) live.push(found.get(id));
        if (ids.length < count) break;
        max = `(${ids.at(-1)}`;
      }
      const posts = live.slice(0, limit);
      return { posts, nextCursor: live.length > limit ? posts.at(-1).id : null };
    },
  };
}
