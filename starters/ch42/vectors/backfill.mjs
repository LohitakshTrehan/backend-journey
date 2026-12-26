// Embeds every note the notes app already has (Chapter 42), from one snapshot, as Chapter 35's reindex
// read it, a batch of 32 notes per call to the embedder. Each row is written at the note's version, so a
// newer event the service applied meanwhile is never overwritten, and a delete is written as a tombstone.
//   DATABASE_URL=postgres://localhost/notes_dev VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors \
//   EMBED_PROVIDER=ollama node vectors/backfill.mjs
import { realpathSync } from 'node:fs';
import pg from 'pg';
import { readNotesSnapshot } from '../search/store.mjs';
import { embedderFromEnv } from '../models/embeddings.mjs';
import { checkModel, migrateVectors, documentOf, toSql } from './store.mjs';

export async function backfill({ notesPool, vectorsPool, embedder, batchSize = 32, log = console.log }) {
  await checkModel(vectorsPool, embedder.name); // or it would skip the notes another model embedded, and mix the rest in
  let notes = 0;
  const started = performance.now();
  await readNotesSnapshot(notesPool, {
    batchSize,
    onBatch: async (batch) => {
      // The model is the slow part: skip notes already embedded at this version or later (a rerun, or an
      // event the service applied first).
      const { rows } = await vectorsPool.query('SELECT note_id, version FROM note_vectors WHERE note_id = ANY($1::uuid[])', [batch.map((n) => n.id)]);
      const stored = new Map(rows.map((r) => [r.note_id, BigInt(r.version)]));
      const todo = batch.filter((n) => !(stored.get(n.id) >= BigInt(n.version)));
      const vectors = todo.length ? await embedder.embed(todo.map(documentOf), { kind: 'document' }) : [];
      for (const [i, note] of todo.entries()) {
        await vectorsPool.query(`
          INSERT INTO note_vectors (note_id, owner_id, version, model, embedding) VALUES ($1, $2, $3, $4, $5::vector)
          ON CONFLICT (note_id) DO UPDATE SET owner_id = excluded.owner_id, deleted = false, model = excluded.model,
            embedding = excluded.embedding, version = excluded.version, embedded_at = now()
          WHERE note_vectors.version < excluded.version`, [note.id, note.ownerId, note.version, embedder.name, toSql(vectors[i])]);
      }
      notes += batch.length;
      log(`embedded ${notes} notes, ${(notes / ((performance.now() - started) / 1000)).toFixed(1)} a second`);
    },
    onDeleted: async (batch) => {
      for (const d of batch) {
        await vectorsPool.query(`
          INSERT INTO note_vectors (note_id, owner_id, version, deleted) VALUES ($1, $2, $3, true)
          ON CONFLICT (note_id) DO UPDATE SET deleted = true, embedding = NULL, model = NULL, version = excluded.version, embedded_at = now()
          WHERE note_vectors.version < excluded.version`, [d.id, d.ownerId, d.version]);
      }
    },
  });
  return { notes };
}

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) { // also through a symbolic link
  const notesPool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const vectorsPool = new pg.Pool({ connectionString: process.env.VECTORS_DATABASE_URL });
  await migrateVectors(vectorsPool);
  const { notes } = await backfill({ notesPool, vectorsPool, embedder: embedderFromEnv(process.env) });
  console.log(`done: ${notes} notes`);
  await notesPool.end();
  await vectorsPool.end();
}
