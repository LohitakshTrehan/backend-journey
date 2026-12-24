// The RAG route as server.mjs builds it (Chapter 43), from the environment:
//   SEARCH_DATABASE_URL   the search service's database (Chapter 35), for BM25 and titles
//   VECTORS_DATABASE_URL  the vectors service's database (Chapter 42)
//   EMBED_PROVIDER        the embedder, as the vectors service's (models/embeddings.mjs)
//   RERANKER              cross-encoder (the default), llm or none
//   RAG_MIN_SCORE         the score below which a passage isn't evidence (the re-ranker's own by default)
import pg from 'pg';
import { postgresTimeouts } from '../guard-postgres.mjs';
import { embedderFromEnv } from '../models/embeddings.mjs';
import { createRetriever } from './retrieve.mjs';
import { createCrossEncoder, createLlmReranker, noReranker } from './rerank.mjs';
import { ragRouter } from './routes.mjs';

export function rerankerFromEnv({ model, env = process.env }) {
  const kind = env.RERANKER ?? 'cross-encoder';
  if (kind === 'cross-encoder') return createCrossEncoder();
  if (kind === 'llm') return createLlmReranker({ model });
  if (kind === 'none') return noReranker();
  throw new Error(`RERANKER must be cross-encoder, llm or none, not ${kind}`);
}

// The pools retrieval reads through, to the search and vectors services' databases. A pool with no 'error'
// listener crashes the process when Postgres drops an idle connection. And without timeouts, a database
// that stops answering keeps every connection it was given: the route gives up on a question, but the
// next ones wait for a connection forever. DB_MS is shorter than the route's retrieveMs, so the query's own timeout fires first.
const DB_MS = 8_000;
export function retrievalPools(env = process.env, { log = console.log, ms = DB_MS } = {}) {
  const pool = (name, connectionString) => {
    const p = new pg.Pool({ connectionString, ...postgresTimeouts(ms) });
    p.on('error', (err) => log(`idle ${name} database client failed: ${err.message}`));
    return p;
  };
  return {
    searchPool: pool('search', env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search'),
    vectorsPool: pool('vectors', env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors'),
  };
}

// RAG_MIN_SCORE as a number, or the re-ranker's own minScore when it isn't set, or is empty.
export function minScoreFromEnv(env, reranker) {
  const minScore = String(env.RAG_MIN_SCORE ?? '').trim() === '' ? reranker.minScore : Number(env.RAG_MIN_SCORE);
  if (!Number.isFinite(minScore)) throw new Error(`RAG_MIN_SCORE must be a number, not ${env.RAG_MIN_SCORE}`);
  return minScore;
}

export function ragFromEnv({ pool, store, model, env = process.env, ...options }) {
  const retrieve = createRetriever({ ...retrievalPools(env, { log: options.log }), embedder: embedderFromEnv(env), store });
  const reranker = rerankerFromEnv({ model, env });
  return ragRouter({ pool, model, retrieve, reranker, minScore: minScoreFromEnv(env, reranker), ...options });
}
