// Rebuilds the search index from the notes database, while the search service keeps running:
//   SEARCH_DATABASE_URL=postgres://localhost/notes_search DATABASE_URL=postgres://localhost/notes node search/reindex.mjs
// It reads the notes database at one snapshot, and needs only read access to it.
import { servicePool } from '../pools.mjs';
import { migrateSearch, reindex } from './store.mjs';

// servicePool (Chapter 26) listens for a lost connection, so one ends the run with the message below
// instead of crashing it.
const pool = servicePool(process.env.SEARCH_DATABASE_URL, { name: 'search' });
const notesPool = servicePool(process.env.DATABASE_URL, { name: 'notes' });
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
} catch (err) {
  console.error(`reindex failed, so searches still use the old index: ${err.message || err.code}`);
  process.exitCode = 1;
} finally {
  await pool.end();
  await notesPool.end();
}
