// Fills the notes database with notes made from Chapter 35's corpus, the paragraphs of twelve
// books, for measuring the search service at a realistic size. Run the corpus script first:
//   labs/ch35-search/corpus/fetch.sh
//   DATABASE_URL=postgres://localhost/notes NOTES=20000 OWNERS=4 node search/seed.mjs
// Each note is written with its outbox row, as the store writes it, so the relay publishes one
// note.created event per note. Owners are seed-owner-1@example.com and so on.
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const NOTES = Number(process.env.NOTES ?? 20_000);
const OWNERS = Number(process.env.OWNERS ?? 4);
const CORPUS = process.env.CORPUS ?? fileURLToPath(new URL('../../labs/ch35-search/corpus/', import.meta.url));

const paragraphs = [];
const books = (await readdir(CORPUS).catch(() => [])).filter((f) => /^pg\d+\.txt$/.test(f)).sort();
if (books.length === 0) throw new Error(`no books in ${CORPUS}: run labs/ch35-search/corpus/fetch.sh first, or set CORPUS`);
for (const book of books) {
  const text = await readFile(CORPUS + book, 'utf8');
  const start = text.search(/^\*\*\* START OF/m);
  const end = text.search(/^\*\*\* END OF/m);
  for (const para of text.slice(start, end).split(/\r?\n\s*\r?\n/).slice(1)) {
    const body = para.replace(/\s+/g, ' ').trim();
    if (body.split(' ').length >= 8) paragraphs.push(body);
  }
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const owners = [];
for (let i = 1; i <= OWNERS; i++) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING id`, [`seed-owner-${i}@example.com`]);
  owners.push(u.id);
}
const start = performance.now();
for (let done = 0; done < NOTES; done += 1000) {
  const n = Math.min(1000, NOTES - done);
  const titles = [];
  const bodies = [];
  const ownerIds = [];
  for (let i = 0; i < n; i++) {
    const body = paragraphs[(done + i) % paragraphs.length];
    titles.push(body.split(' ').slice(0, 6).join(' ').replace(/[,;:.!?]+$/, ''));
    bodies.push(body);
    ownerIds.push(owners[(done + i) % OWNERS]);
  }
  await pool.query(`
    WITH made AS (
      INSERT INTO notes (title, body, owner_id) SELECT * FROM unnest($1::text[], $2::text[], $3::uuid[])
      RETURNING id, title, body, owner_id, created_at, updated_at)
    INSERT INTO outbox (note_id, owner_id, type, payload)
    SELECT id, owner_id, 'note.created', json_build_object('id', id, 'title', title, 'body', body, 'tags', '[]'::json,
      'ownerId', owner_id, 'createdAt', created_at, 'updatedAt', updated_at)
    FROM made`, [titles, bodies, ownerIds]);
}
console.log(`${NOTES} notes for ${OWNERS} owners, from ${paragraphs.length} paragraphs, in ${((performance.now() - start) / 1000).toFixed(1)} s`);
await pool.end();
