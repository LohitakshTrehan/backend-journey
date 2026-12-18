// Builds a skewed follower graph in SQL, so 100,001 users and a few million rows take seconds:
// - user 1 is the celebrity, followed by everyone else;
// - every other user follows `follows` more users, drawn so that low ids are far more popular
//   (random()^2 piles the draws up near user 2, as real follower counts pile up on a few accounts);
// - every 100th user is a heavy reader, who follows `heavy` more users;
// - `posts` posts, by authors drawn with random()^2, so popular users also post more.
export async function seed(pool, { users = 100_001, follows = 20, heavy = 500, posts = 500_000 } = {}) {
  await pool.query('TRUNCATE posts, follows, users RESTART IDENTITY');
  await pool.query(`INSERT INTO users (name) SELECT 'user ' || g FROM generate_series(1, $1::int) g`, [users]);
  await pool.query(`INSERT INTO follows SELECT g, 1 FROM generate_series(2, $1::int) g`, [users]);
  await pool.query(
    `INSERT INTO follows
     SELECT f, e FROM (
       SELECT f, 2 + floor(($1::int - 1) * random() ^ 2)::int AS e FROM generate_series(2, $1::int) f, generate_series(1, $2::int)
     ) d WHERE f <> e
     ON CONFLICT DO NOTHING`,
    [users, follows],
  );
  await pool.query(
    `INSERT INTO follows
     SELECT f, e FROM (
       SELECT f, 2 + floor(($1::int - 1) * random())::int AS e FROM generate_series(100, $1::int, 100) f, generate_series(1, $2::int)
     ) d WHERE f <> e
     ON CONFLICT DO NOTHING`,
    [users, heavy],
  );
  await pool.query(
    `INSERT INTO posts (author_id, body)
     SELECT 1 + floor($1::int * random() ^ 2)::int, 'post ' || g FROM generate_series(1, $2::int) g`,
    [users, posts],
  );
  await pool.query('ANALYZE users, follows, posts');
}
