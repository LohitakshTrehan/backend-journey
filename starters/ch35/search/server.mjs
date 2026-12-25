// The search service as its own process (Chapter 35): it consumes note events into its index, and
// answers searches. It has its own database, and knows the notes app only through the events, except
// when a reindex reads a snapshot (search/reindex.mjs).
//   SEARCH_DATABASE_URL=postgres://localhost/notes_search REDIS_URL=redis://localhost:6379 node search/server.mjs
// Set KAFKA_BROKERS=localhost:9092 to consume from Kafka instead. PORT defaults to 8083, and HOST to
// 127.0.0.1: only this machine can reach the service, because it believes any X-User-Id.
import { busFromEnv } from '../buses.mjs';
import { servicePool } from '../pools.mjs';
import { applyEvent, migrateSearch } from './store.mjs';
import { createSearchApp } from './app.mjs';

const pool = servicePool(process.env.SEARCH_DATABASE_URL, { name: 'search' });
await migrateSearch(pool);
const bus = await busFromEnv(process.env);
const subscription = await bus.subscribe({ group: 'search', handler: (event) => applyEvent(pool, event) });
const server = createSearchApp({ pool }).listen(Number(process.env.PORT ?? 8083), process.env.HOST ?? '127.0.0.1', (err) => {
  if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
  console.log(`search service listening on port ${server.address().port}`);
});
async function shutdown() {
  setTimeout(() => { console.error('shutdown timed out'); process.exit(1); }, 10_000).unref(); // a Redis that hangs never answers
  server.close();
  setTimeout(() => server.closeAllConnections(), 2000).unref(); // close() waits for connections that never sent a request
  await subscription.stop();
  await bus.close();
  await pool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
