// The vectors service as its own process (Chapter 42): it embeds every note the events tell it about,
// and answers semantic and hybrid searches. Its database is Postgres with pgvector (compose.vectors.yaml);
// hybrid search also reads the search service's database (Chapter 35).
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors \
//   SEARCH_DATABASE_URL=postgres://localhost/notes_search REDIS_URL=redis://localhost:6379 node vectors/server.mjs
// EMBED_PROVIDER chooses the embedder (models/embeddings.mjs). PORT defaults to 8084, and HOST to
// 127.0.0.1: only this machine can reach the service, because it believes any X-User-Id.
import { busFromEnv } from '../buses.mjs';
import { servicePool } from '../pools.mjs';
import { embedderFromEnv } from '../models/embeddings.mjs';
import { applyEvent, migrateVectors } from './store.mjs';
import { createVectorsApp } from './app.mjs';

const vectorsPool = servicePool(process.env.VECTORS_DATABASE_URL, { name: 'vectors' });
const searchPool = servicePool(process.env.SEARCH_DATABASE_URL, { name: 'search' });
await migrateVectors(vectorsPool);
const embedder = embedderFromEnv(process.env);
// One index, one model: vectors from two models aren't comparable, so refuse to mix them.
const { rows: models } = await vectorsPool.query('SELECT DISTINCT model FROM note_vectors WHERE NOT deleted AND model IS DISTINCT FROM $1', [embedder.name]);
if (models.length) throw new Error(`note_vectors holds vectors from ${models.map((m) => m.model).join(', ')}, not ${embedder.name}: empty it and run vectors/backfill.mjs with this model`);
const bus = await busFromEnv(process.env);
const subscription = await bus.subscribe({ group: 'vectors', handler: (event) => applyEvent(vectorsPool, embedder, event) });
const server = createVectorsApp({ vectorsPool, searchPool, embedder }).listen(Number(process.env.PORT ?? 8084), process.env.HOST ?? '127.0.0.1', (err) => {
  if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
  console.log(`vectors service listening on port ${server.address().port}`);
});
async function shutdown() {
  setTimeout(() => { console.error('shutdown timed out'); process.exit(1); }, 10_000).unref(); // a Redis that hangs never answers
  server.close();
  setTimeout(() => server.closeAllConnections(), 2000).unref(); // close() waits for connections that never sent a request
  await subscription.stop();
  await bus.close();
  await vectorsPool.end();
  await searchPool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
