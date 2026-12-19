// Chooses the model from the environment (Chapter 41):
//   MODEL_PROVIDER  ollama (the default), gemini or fake
//   MODEL_NAME      gemma4:e2b-it-q4_K_M for Ollama, gemini-3.1-flash-lite for Gemini, unless set
//   OLLAMA_URL      http://localhost:11434
//   GEMINI_API_KEY  the key from AI Studio: on the server only, never in the browser or the repo
import { createOllamaModel } from './ollama.mjs';
import { createGeminiModel } from './gemini.mjs';
import { createFakeModel } from './fake.mjs';

// Paid-tier prices in micro-dollars per million tokens, from Gemini's pricing page on 2026-12-19.
// Check the page before you rely on them: prices change (gemini-3.8-flash doubles on 2027-01-01).
export const PRICES = {
  'gemini-2.5-flash-lite': { input: 100_000, output: 400_000 },
  'gemini-3.1-flash-lite': { input: 250_000, output: 1_500_000 },
  'gemini-3.8-flash': { input: 750_000, output: 3_750_000 },
};

// A local model costs nothing per token. Budgets still need a price to mean anything, so local models
// are charged a shadow price: what the same tokens would cost on gemini-3.1-flash-lite.
export const SHADOW_PRICE = PRICES['gemini-3.1-flash-lite'];

export function modelFromEnv(env = process.env) {
  const provider = env.MODEL_PROVIDER ?? 'ollama';
  if (provider === 'ollama') {
    return createOllamaModel({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.MODEL_NAME ?? 'gemma4:e2b-it-q4_K_M', price: SHADOW_PRICE });
  }
  if (provider === 'gemini') {
    const model = env.MODEL_NAME ?? 'gemini-3.1-flash-lite';
    if (!PRICES[model]) throw new Error(`no price for ${model}: add it to PRICES in models/index.mjs`);
    return createGeminiModel({ apiKey: env.GEMINI_API_KEY, model, price: PRICES[model] });
  }
  if (provider === 'fake') return createFakeModel({ price: SHADOW_PRICE });
  throw new Error(`MODEL_PROVIDER must be ollama, gemini or fake, not ${provider}`);
}
