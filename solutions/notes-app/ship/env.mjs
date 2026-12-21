// "Ask your notes" as server.mjs builds it (Chapter 47), from the environment. Chapter 43's settings
// choose retrieval (SEARCH_DATABASE_URL, VECTORS_DATABASE_URL, EMBED_PROVIDER, RERANKER,
// RAG_MIN_SCORE), and:
//   MODEL_NAME       the local model, through Ollama (default gemma4:e2b-it-q4_K_M), tried first
//   HOSTED_FALLBACK  true, with GEMINI_API_KEY set: Gemini (GEMINI_MODEL, default gemini-3.1-flash-lite)
//                    is tried when the local model fails, with personal data redacted. Without both,
//                    there's no hosted link, and users' notes never leave. Use a paid tier for real
//                    users' notes: the free tier may use prompts to improve Google's products, and
//                    redaction catches only data with a shape (emails, numbers), not names or health.
//   ALLOWED_HOSTS    hosts an answer may link to (comma-separated); every other link is removed
// Every model call gets a span through tracer and meter (Chapter 11's), and each link its own breaker;
// suggestions get one of their own, so a model's bad replies to them don't close the answer route.
// The embedding model gets a breaker of its own and an 8-second deadline (guardEmbedder); when it
// fails, retrieval falls back to keyword search (Chapter 35's).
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
import { shipRouter, keywordRetriever } from './routes.mjs';

// Chapter 38's breaker defaults (ten calls in ten seconds, a probe after five) suit an API whose calls
// take milliseconds. A model call can wait 30 seconds for its first token, so a ten-second window
// rarely holds ten failures, and each probe costs the user who sends it the whole deadline: so look
// back a minute, open after five calls, and probe every 30 seconds.
export const SLOW_CALLS = { minimumCalls: 5, windowMs: 60_000, openMs: 30_000 };
export const linkBreaker = ({ now } = {}) => createCircuitBreaker({ ...SLOW_CALLS, now, isFailure: (err) => err?.code !== 'bad_request' });

// The embedding model gets what each chat model gets: a deadline, which closes a request to a model
// that hangs (Node's fetch would otherwise wait 5 minutes for the headers), and a breaker of its own,
// so once it's down, retrieval goes straight to keywords instead of waiting out the deadline every
// time. EMBED_MS is shorter than the route's RETRIEVE_MS, so this deadline fires first, and the breaker
// counts it as a failure: a call aborted by the caller counts as neither.
export const EMBED_MS = 8_000;
export function guardEmbedder(embedder, { ms = EMBED_MS, breaker = createCircuitBreaker(SLOW_CALLS) } = {}) {
  return {
    ...embedder,
    deadlineMs: ms,
    embed: (items, options = {}) => {
      const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
      return breaker.call(() => embedder.embed(items, { ...options, signal }), { signal: options.signal });
    },
  };
}

// The models and breakers the route uses, from the environment: { local, links, embedder,
// suggestBreaker }. The local link always; the hosted one only with HOSTED_FALLBACK=true and a key.
export function shipModels(env = process.env, { tracer, meter } = {}) {
  const local = tracedModel(createOllamaModel({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.MODEL_NAME ?? 'gemma4:e2b-it-q4_K_M', price: SHADOW_PRICE }), { tracer, meter });
  const links = [{ name: 'local', model: local, breaker: linkBreaker(), hosted: false }];
  if (env.HOSTED_FALLBACK === 'true' && env.GEMINI_API_KEY) {
    const name = env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite';
    if (!PRICES[name]) throw new Error(`no price for ${name}: add it to PRICES in models/index.mjs`);
    links.push({ name: 'hosted', model: tracedModel(createGeminiModel({ apiKey: env.GEMINI_API_KEY, model: name, price: PRICES[name] }), { tracer, meter }), breaker: linkBreaker(), hosted: true });
  }
  const embedder = guardEmbedder(embedderFromEnv(env));
  const suggestBreaker = createCircuitBreaker({ ...SLOW_CALLS, isFailure: (err) => !['bad_request', 'invalid_output'].includes(err?.code) });
  return { local, links, embedder, suggestBreaker };
}

export function shipFromEnv({ pool, store, tracer, meter, env = process.env, ...options }) {
  const { local, links, embedder, suggestBreaker } = shipModels(env, { tracer, meter });
  const searchPool = new pg.Pool({ connectionString: env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search' });
  const vectorsPool = new pg.Pool({ connectionString: env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors' });
  const retrieve = createRetriever({ searchPool, vectorsPool, embedder, store });
  const keywordRetrieve = keywordRetriever({ searchPool, store });
  const reranker = rerankerFromEnv({ model: local, env });
  const minScore = env.RAG_MIN_SCORE === undefined ? reranker.minScore : Number(env.RAG_MIN_SCORE);
  return shipRouter({
    pool, store, retrieve, keywordRetrieve, reranker, minScore, chain: createFallbackChain(links), flags: createFlags({ pool }), suggestModel: local,
    suggestBreaker,
    allowedHosts: (env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean), ...options,
  });
}
