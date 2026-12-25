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
      const { rows } = await pool.query(
        `SELECT id, author_id, body, created_at FROM posts
         WHERE author_id IN (SELECT followee_id FROM follows WHERE follower_id = $1 UNION ALL SELECT $1)
           AND ($2::bigint IS NULL OR id < $2)
         ORDER BY id DESC
         LIMIT $3`,
        [userId, before, limit + 1],
      );
      const posts = rows.slice(0, limit).map(toPost);
      return { posts, nextCursor: rows.length > limit ? posts.at(-1).id : null };
    },
  };
}
