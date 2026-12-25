import { createSocial, toPost } from './social.mjs';

// Fan-out on read: a post is one row, and each timeline read finds the newest posts of everyone the
// reader follows. Writes are cheap; reads do the work.
export function createReadFeed({ pool }) {
  const social = createSocial(pool);
  return {
    name: 'read',

    async post(authorId, body) {
      const post = await social.insertPost(authorId, body);
      return { post, fanout: 0 };
    },

    deletePost: (authorId, postId) => social.deletePost(authorId, postId),
    follow: (followerId, followeeId) => social.follow(followerId, followeeId),
    unfollow: (followerId, followeeId) => social.unfollow(followerId, followeeId),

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
  };
}
