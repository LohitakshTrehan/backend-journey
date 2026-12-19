// The vectors service as its own process (Chapter 42): it embeds every note the events tell it about,
// and answers semantic and hybrid searches. Its database is Postgres with pgvector (compose.vectors.yaml);
// hybrid search also reads the search service's database (Chapter 35).
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors \
//   SEARCH_DATABASE_URL=postgres://localhost/notes_search REDIS_URL=redis://localhost:6379 node vectors/server.mjs
// EMBED_PROVIDER chooses the embedder (models/embeddings.mjs). PORT defaults to 8084.
import pg from 'pg';
import { busFromEnv } from '../buses.mjs';
import { embedderFromEnv } from '../models/embeddings.mjs';
import { applyEvent, migrateVectors } from './store.mjs';
import { createVectorsApp } from './app.mjs';

const vectorsPool = new pg.Pool({ connectionString: process.env.VECTORS_DATABASE_URL });
const searchPool = new pg.Pool({ connectionString: process.env.SEARCH_DATABASE_URL });
await migrateVectors(vectorsPool);
const embedder = embedderFromEnv(process.env);
const bus = await busFromEnv(process.env);
const subscription = await bus.subscribe({ group: 'vectors', handler: (event) => applyEvent(vectorsPool, embedder, event) });
const server = createVectorsApp({ vectorsPool, searchPool, embedder }).listen(Number(process.env.PORT ?? 8084), () => {
  console.log(`vectors service listening on port ${server.address().port}`);
});
async function shutdown() {
  server.close();
  await subscription.stop();
  await bus.close();
  await vectorsPool.end();
  await searchPool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
