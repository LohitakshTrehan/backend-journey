// Rebuilds the search index from the notes database, while the search service keeps running:
//   SEARCH_DATABASE_URL=postgres://localhost/notes_search DATABASE_URL=postgres://localhost/notes node search/reindex.mjs
// It reads the notes database at one snapshot, and needs only read access to it.
import pg from 'pg';
import { migrateSearch, reindex } from './store.mjs';

const pool = new pg.Pool({ connectionString: process.env.SEARCH_DATABASE_URL });
const notesPool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  await migrateSearch(pool);
  const start = performance.now();
  let batches = 0;
  const { generation, notes } = await reindex({
    pool, notesPool, batchSize: Number(process.env.BATCH_SIZE ?? 500),
    hook: async (stage) => {
      if (stage === 'batch' && ++batches % 20 === 0) console.log(`  ${batches} batches written`);
    },
  });
  console.log(`generation ${generation} is live: ${notes} notes in ${((performance.now() - start) / 1000).toFixed(1)} s`);
} finally {
  await pool.end();
  await notesPool.end();
}
