// "Ask your notes" as server.mjs builds it (Chapter 47), from the environment. Chapter 43's settings
// choose retrieval (SEARCH_DATABASE_URL, VECTORS_DATABASE_URL, EMBED_PROVIDER, RERANKER,
// RAG_MIN_SCORE), and:
//   MODEL_NAME       the local model, through Ollama (default gemma4:e2b-it-q4_K_M), tried first
//   GEMINI_API_KEY   with a key, Gemini (GEMINI_MODEL, default gemini-3.1-flash-lite) is tried when the
//                    local model fails, with personal data redacted; without one, there's no hosted link
//   ALLOWED_HOSTS    hosts an answer may link to (comma-separated); every other link is removed
// Every model call gets a span through tracer and meter (Chapter 11's), and each link its own breaker.
import pg from 'pg';
import { PRICES, SHADOW_PRICE } from '../models/index.mjs';
import { createOllamaModel } from '../models/ollama.mjs';
import { createGeminiModel } from '../models/gemini.mjs';
import { embedderFromEnv } from '../models/embeddings.mjs';
import { createCircuitBreaker } from '../resilience.mjs';
import { createRetriever } from '../rag/retrieve.mjs';
import { rerankerFromEnv } from '../rag/env.mjs';
import { tracedModel } from './traced.mjs';
import { createFallbackChain } from './fallback.mjs';
import { createFlags } from './flags.mjs';
import { shipRouter } from './routes.mjs';

const breaker = () => createCircuitBreaker({ isFailure: (err) => err?.code !== 'bad_request' });

export function shipFromEnv({ pool, store, tracer, meter, env = process.env, ...options }) {
  const local = tracedModel(createOllamaModel({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.MODEL_NAME ?? 'gemma4:e2b-it-q4_K_M', price: SHADOW_PRICE }), { tracer, meter });
  const links = [{ name: 'local', model: local, breaker: breaker(), hosted: false }];
  if (env.GEMINI_API_KEY) {
    const name = env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite';
    if (!PRICES[name]) throw new Error(`no price for ${name}: add it to PRICES in models/index.mjs`);
    links.push({ name: 'hosted', model: tracedModel(createGeminiModel({ apiKey: env.GEMINI_API_KEY, model: name, price: PRICES[name] }), { tracer, meter }), breaker: breaker(), hosted: true });
  }
  const searchPool = new pg.Pool({ connectionString: env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search' });
  const vectorsPool = new pg.Pool({ connectionString: env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors' });
  const retrieve = createRetriever({ searchPool, vectorsPool, embedder: embedderFromEnv(env), store });
  const reranker = rerankerFromEnv({ model: local, env });
  const minScore = env.RAG_MIN_SCORE === undefined ? reranker.minScore : Number(env.RAG_MIN_SCORE);
  return shipRouter({
    pool, store, retrieve, reranker, minScore, chain: createFallbackChain(links), flags: createFlags({ pool }), suggestModel: local,
    allowedHosts: (env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean), ...options,
  });
}
