// The vectors service's store (Chapter 42): an embedding of every note, fed by the notes app's events
// like Chapter 35's search index, and two ways to find the nearest: exact, and with the HNSW index.
import { readFile } from 'node:fs/promises';

const KNOWN = new Set(['note.created', 'note.updated', 'note.deleted']);

// Creates the extension, the table and its indexes, if they're missing. Two copies of the service starting
// at once would both try, and CREATE ... IF NOT EXISTS isn't safe against itself, so each takes the same
// lock first.
export async function migrateVectors(pool) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(42042); ${schema}; COMMIT;`);
}

// A vector as pgvector's text form, '[0.1,0.2,...]', to pass as a parameter and cast with ::vector.
export const toSql = (v) => `[${v.join(',')}]`;

// What gets embedded for a note: its title and body, in the form an embedder's document takes.
export const documentOf = (note) => ({ title: note.title ?? '', text: note.body ?? '' });

// One index, one model: vectors from two models aren't comparable. Throws when the table holds a live
// note's vector from any other model than this one. The service checks as it starts, and so does the backfill.
export async function checkModel(pool, model) {
  const { rows } = await pool.query('SELECT DISTINCT model FROM note_vectors WHERE NOT deleted AND model IS DISTINCT FROM $1', [model]);
  if (rows.length) throw new Error(`note_vectors holds vectors from ${rows.map((r) => r.model).join(', ')}, not ${model}: empty it (TRUNCATE note_vectors) and run vectors/backfill.mjs with this model`);
}

// Applies one event to the vectors table. Returns 'ignored' for a type it doesn't know, 'unchanged' for
// an event no newer than the row's version (a repeat, or one delivered late), and 'applied' when it
// wrote. A delete writes a tombstone at the event's version: deleted, with no embedding. A create or
// update embeds the note's document (documentOf, kind 'document') and writes it with the embedder's
// name as model. Read the row's version first, so a stale event costs no call to the embedder; then
// write with INSERT ... ON CONFLICT ... WHERE note_vectors.version < excluded.version, so an event
// that became stale while it was being embedded still can't overwrite a newer one. Event ids are
// strings: compare them as numbers. An error from the embedder is thrown, with nothing written, so the
// bus keeps the event and tries it again.
//
// TODO (Step 2).
export async function applyEvent(pool, embedder, event) {
  if (!KNOWN.has(event.type)) return 'ignored';
  const { rows: [current] } = await pool.query('SELECT version FROM note_vectors WHERE note_id = $1', [event.noteId]);
  if (current && BigInt(current.version) >= BigInt(event.id)) return 'unchanged';
  let rowCount;
  if (event.type === 'note.deleted') {
    ({ rowCount } = await pool.query(`
      INSERT INTO note_vectors (note_id, owner_id, version, deleted) VALUES ($1, $2, $3, true)
      ON CONFLICT (note_id) DO UPDATE SET deleted = true, embedding = NULL, model = NULL, version = excluded.version, embedded_at = now()
      WHERE note_vectors.version < excluded.version`, [event.noteId, event.ownerId, event.id]));
  } else {
    const [embedding] = await embedder.embed([documentOf(event.note)], { kind: 'document' });
    ({ rowCount } = await pool.query(`
      INSERT INTO note_vectors (note_id, owner_id, version, model, embedding) VALUES ($1, $2, $3, $4, $5::vector)
      ON CONFLICT (note_id) DO UPDATE SET owner_id = excluded.owner_id, deleted = false, model = excluded.model,
        embedding = excluded.embedding, version = excluded.version, embedded_at = now()
      WHERE note_vectors.version < excluded.version`, [event.noteId, event.note.ownerId, event.id, embedder.name, toSql(embedding)]));
  }
  return rowCount === 1 ? 'applied' : 'unchanged';
}

// Runs fn(client) in one transaction on a client of its own, and gives the client back with the error
// if anything failed, as Chapter 4's inTransaction does. SET LOCAL lasts only until the transaction ends.
export async function inTransaction(pool, fn) {
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed);
  }
}

// The k notes of ownerId's nearest to vector, exactly: every one of the owner's live notes is compared,
// by cosine distance (<=>), and sorted, nearest first, ties by note id. Returns [{ noteId, similarity }],
// where similarity is 1 minus the distance. SET LOCAL enable_indexscan = off, for this one transaction,
// keeps the planner off the HNSW index, whose answer is only approximate. On this lab's Postgres 16 the
// tie-break on note_id does that too, but from Postgres 17 on it doesn't.
//
// TODO (Step 3).
export async function exactSearch(pool, { ownerId, vector, k = 10 }) {
  return inTransaction(pool, async (client) => {
    await client.query('SET LOCAL enable_indexscan = off');
    const { rows } = await client.query(`
      SELECT note_id, embedding <=> $2::vector AS distance FROM note_vectors
      WHERE owner_id = $1 AND NOT deleted
      ORDER BY distance, note_id LIMIT $3`, [ownerId, toSql(vector), k]);
    return rows.map((r) => ({ noteId: r.note_id, similarity: 1 - r.distance }));
  });
}

// The k notes of ownerId's nearest to vector, through the HNSW index: ORDER BY the distance alone, so the
// index can serve it, LIMIT k. efSearch, a whole number from 1 to 1,000, sets hnsw.ef_search for this
// transaction only, with set_config(..., true): how many candidates the graph search keeps. Higher finds
// more of the true nearest, and costs more time. Returns [{ noteId, similarity }], nearest first.
//
// TODO (Step 3).
export async function annSearch(pool, { ownerId, vector, k = 10, efSearch = 40 }) {
  if (!Number.isInteger(efSearch) || efSearch < 1 || efSearch > 1000) throw new RangeError('efSearch must be a whole number from 1 to 1,000');
  return inTransaction(pool, async (client) => {
    await client.query("SELECT set_config('hnsw.ef_search', $1, true)", [String(efSearch)]);
    const { rows } = await client.query(`
      SELECT note_id, embedding <=> $2::vector AS distance FROM note_vectors
      WHERE owner_id = $1 AND NOT deleted
      ORDER BY embedding <=> $2::vector LIMIT $3`, [ownerId, toSql(vector), k]);
    return rows.map((r) => ({ noteId: r.note_id, similarity: 1 - r.distance }));
  });
}
