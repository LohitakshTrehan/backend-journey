// The agent's routes as server.mjs builds them (Chapter 46), from the environment:
//   MODEL_NAME            the Ollama model that calls tools (default gemma4:e2b-it-q4_K_M)
//   OLLAMA_URL            http://localhost:11434
//   SEARCH_DATABASE_URL   with VECTORS_DATABASE_URL, search_notes uses Chapter 43's hybrid retriever;
//   VECTORS_DATABASE_URL  without them, a plain word match over the user's notes
//   AGENT_MAX_STEPS       model calls a run may make, a whole number of at least 1 (default 8)
import { SHADOW_PRICE } from '../models/index.mjs';
import { createOllamaChat } from '../models/ollama-tools.mjs';
import { simpleSearch } from './tools.mjs';
import { agentRouter } from './routes.mjs';

export async function agentFromEnv({ pool, store, env = process.env, ...options }) {
  if ((env.MODEL_PROVIDER ?? 'ollama') !== 'ollama') throw new Error('the agent calls tools through Ollama: set MODEL_PROVIDER=ollama');
  const model = createOllamaChat({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.MODEL_NAME ?? 'gemma4:e2b-it-q4_K_M', price: SHADOW_PRICE });
  const maxSteps = Number(env.AGENT_MAX_STEPS ?? 8);
  if (!Number.isInteger(maxSteps) || maxSteps < 1) throw new Error(`AGENT_MAX_STEPS must be a whole number of at least 1, not ${env.AGENT_MAX_STEPS}`);
  let search = simpleSearch(store);
  if (env.SEARCH_DATABASE_URL && env.VECTORS_DATABASE_URL) {
    const { createRetriever } = await import('../rag/retrieve.mjs');
    const { retrievalPools } = await import('../rag/env.mjs');
    const { embedderFromEnv } = await import('../models/embeddings.mjs');
    search = createRetriever({ ...retrievalPools(env, { log: options.log }), embedder: embedderFromEnv(env), store });
  }
  return agentRouter({ pool, store, model, search, maxSteps, ...options });
}
