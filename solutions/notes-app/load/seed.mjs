// Fills a database with realistic data for load testing: 50 users who can sign in, each with 2,000 notes,
// and 1,000 more users with 100 notes each, so the tables are as big as a small real product's.
// Tags are skewed: the most popular tag is on about 40% of notes, the rarest on about 1%.
// Usage, from notes-app/:
//   DATABASE_URL=postgres://localhost/notes_load node load/seed.mjs
// Optional: LOAD_USERS (default 50), NOTES_PER_USER (2000), OTHER_USERS (1000), LOAD_PASSWORD.
// It deletes the users it made last time first, so you can run it again.
import pg from 'pg';
import { hashPassword } from '../passwords.mjs';
import { TAGS } from './tags.js';

const LOAD_USERS = Number(process.env.LOAD_USERS ?? 50);
const NOTES_PER_USER = Number(process.env.NOTES_PER_USER ?? 2000);
const OTHER_USERS = Number(process.env.OTHER_USERS ?? 1000);
const PASSWORD = process.env.LOAD_PASSWORD ?? 'load-test-password';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const started = performance.now();
const hash = await hashPassword(PASSWORD); // one hash for every load user: fine for test data, never for real users

await pool.query("DELETE FROM users WHERE email LIKE 'load-%@example.com' OR email LIKE 'other-%@example.com'");
await pool.query('INSERT INTO tags (name) SELECT unnest($1::text[]) ON CONFLICT (name) DO NOTHING', [TAGS]);
await pool.query(`INSERT INTO users (email, password_hash)
  SELECT 'load-' || i || '@example.com', $2 FROM generate_series(1, $1) AS i`, [LOAD_USERS, hash]);
await pool.query(`INSERT INTO users (email) SELECT 'other-' || i || '@example.com' FROM generate_series(1, $1) AS i`, [OTHER_USERS]);

// Notes, spread over the past year, with bodies of varied length.
async function addNotes(pattern, perUser) {
  await pool.query(`
    INSERT INTO notes (title, body, owner_id, created_at, updated_at)
    SELECT title, body, owner_id, t, t FROM (
      SELECT 'Note ' || g || ' of ' || u.email AS title, repeat('Lorem ipsum dolor sit amet. ', 1 + (random() * 20)::int) AS body,
             u.id AS owner_id, now() - random() * interval '365 days' AS t
      FROM users u, generate_series(1, $2) AS g
      WHERE u.email LIKE $1) AS made`, [pattern, perUser]);
}
await addNotes('load-%@example.com', NOTES_PER_USER);
await addNotes('other-%@example.com', 100);

// One to three tags per note, picked with the 1/k skew. How the query does it:
// - WITH ORDINALITY numbers the tags from 1, so k is a tag's place in TAGS, and its weight is 1/k.
// - sum(...) OVER (ORDER BY ...) is a running total: each tag's slice of 0 to 1 is as wide as its share.
// - LATERAL runs generate_series again for each note, so each note draws its own number of tags.
// - Each draw r takes the first tag whose running total reaches r.
await pool.query(`
  WITH weights AS (
    SELECT t.id, 1.0 / k AS w FROM unnest($1::text[]) WITH ORDINALITY AS x(name, k) JOIN tags t ON t.name = x.name),
  cumulative AS (
    SELECT id, sum(w) OVER (ORDER BY w DESC, id) / sum(w) OVER () AS upto FROM weights),
  picks AS (
    SELECT n.id AS note_id, random() AS r FROM notes n JOIN users u ON u.id = n.owner_id
      CROSS JOIN LATERAL generate_series(1, 1 + (random() * 2)::int + 0 * length(n.title)) -- n.title makes it run once per note
    WHERE u.email LIKE 'load-%@example.com' OR u.email LIKE 'other-%@example.com')
  INSERT INTO note_tags (note_id, tag_id)
  SELECT p.note_id, (SELECT c.id FROM cumulative c WHERE c.upto >= p.r ORDER BY c.upto LIMIT 1) FROM picks p
  ON CONFLICT DO NOTHING`, [TAGS]);

await pool.query('ANALYZE');
const { rows: [counts] } = await pool.query('SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM notes) AS notes, (SELECT count(*) FROM note_tags) AS note_tags');
console.log(`seeded ${counts.users} users, ${counts.notes} notes and ${counts.note_tags} tag links in ${((performance.now() - started) / 1000).toFixed(1)} s`);
console.log(`sign in as load-1@example.com ... load-${LOAD_USERS}@example.com with the password "${PASSWORD}"`);
await pool.end();
