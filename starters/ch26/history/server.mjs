// The history service as its own process (Chapter 26): it consumes note events and serves their
// history. It has its own database, and knows the notes app only through the events.
//   HISTORY_DATABASE_URL=postgres://localhost/notes_history REDIS_URL=redis://localhost:6379 node history/server.mjs
// Set KAFKA_BROKERS=localhost:9092 to consume from Kafka instead (week 2). PORT defaults to 8081.
import { busFromEnv } from '../buses.mjs';
import { servicePool } from '../pools.mjs';
import { applyEvent, migrateHistory } from './store.mjs';
import { createHistoryApp } from './app.mjs';

const pool = servicePool(process.env.HISTORY_DATABASE_URL, { name: 'history' });
await migrateHistory(pool);
const bus = await busFromEnv(process.env);
const subscription = await bus.subscribe({ group: 'history', handler: (event) => applyEvent(pool, event) });
const server = createHistoryApp({ pool }).listen(Number(process.env.PORT ?? 8081), (err) => {
  if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
  console.log(`history service listening on port ${server.address().port}`);
});
async function shutdown() {
  server.close();
  await subscription.stop();
  await bus.close();
  await pool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
