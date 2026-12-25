import { readFile } from 'node:fs/promises';

// Creates the tables, if they're missing.
export async function migrate(pool) {
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
}

// A post as the feeds return it. Ids are strings: Postgres's bigint can pass 2^53, which a
// JavaScript number can't hold exactly (Chapter 29).
export function toPost(row) {
  return { id: row.id, authorId: row.author_id, body: row.body, createdAt: row.created_at.toISOString() };
}

// The Postgres side that both feeds share: users, follows and posts. No method makes more than one
// query.
export function createSocial(pool) {
  return {
    async addUser(name) {
      const { rows } = await pool.query('INSERT INTO users (name) VALUES ($1) RETURNING id', [name]);
      return rows[0].id;
    },

    // True if the follow is new. Following yourself changes nothing: a timeline holds your own posts.
    async follow(followerId, followeeId) {
      if (followerId === followeeId) return false;
      const { rowCount } = await pool.query(
        'INSERT INTO follows (follower_id, followee_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [followerId, followeeId],
      );
      return rowCount === 1;
    },

    // True if there was a follow to remove.
    async unfollow(followerId, followeeId) {
      const { rowCount } = await pool.query('DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2', [
        followerId,
        followeeId,
      ]);
      return rowCount === 1;
    },

    async insertPost(authorId, body) {
      const { rows } = await pool.query(
        'INSERT INTO posts (author_id, body) VALUES ($1, $2) RETURNING id, author_id, body, created_at',
        [authorId, body],
      );
      return toPost(rows[0]);
    },

    // True if the author had that post.
    async deletePost(authorId, postId) {
      const { rowCount } = await pool.query('DELETE FROM posts WHERE id = $1 AND author_id = $2', [postId, authorId]);
      return rowCount === 1;
    },

    // The posts with these ids, as a Map from id to post. Deleted posts are simply missing.
    async postsByIds(ids) {
      if (!ids.length) return new Map();
      const { rows } = await pool.query('SELECT id, author_id, body, created_at FROM posts WHERE id = ANY($1::bigint[])', [
        ids,
      ]);
      return new Map(rows.map((row) => [row.id, toPost(row)]));
    },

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

    // An author's newest post ids, newest first.
    async recentPostIds(authorId, limit) {
      const { rows } = await pool.query('SELECT id FROM posts WHERE author_id = $1 ORDER BY id DESC LIMIT $2', [
        authorId,
        limit,
      ]);
      return rows.map((row) => row.id);
    },
  };
}
