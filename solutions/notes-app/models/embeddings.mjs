// Embedding models behind one interface (Chapter 42). An embedder's embed(items, { kind }) takes
// [{ text, title }] (or plain strings) and returns one array of numbers per item, each `dimensions`
// long and of length 1, so a dot product is the cosine similarity. kind is 'query' for what a user
// searches with, and 'document' for what is searched: retrieval models embed the two differently.
//   EMBED_PROVIDER  ollama (the default), gemini or fake
//   EMBED_MODEL     embeddinggemma for Ollama; gemini-embedding-001 for Gemini, or gemini-embedding-2
//   OLLAMA_URL, GEMINI_API_KEY as in Chapter 41's models/index.mjs
import { ModelError, errorFromResponse, networkError } from './errors.mjs';

export const DIMENSIONS = 768; // the vectors table's column is vector(768)

const items = (list) => list.map((item) => (typeof item === 'string' ? { text: item } : item));

// Scales a vector to length 1. A model's vector cut to fewer dimensions isn't of length 1 any more.
export function unit(v) {
  const n = Math.hypot(...v);
  if (!(n > 0)) throw new RangeError('cannot scale a zero vector to length 1');
  return v.map((x) => x / n);
}

// EmbeddingGemma's prompts, from its model card: a query and a document are written differently.
// gemini-embedding-2 asks for the same two.
export function embeddingGemmaText({ text, title }, kind) {
  return kind === 'query' ? `task: search result | query: ${text}` : `title: ${title || 'none'} | text: ${text}`;
}

// EmbeddingGemma (or another embedding model) through Ollama's /api/embed, in one request per call.
// Ollama cuts an input longer than the model's window (2,048 tokens for EmbeddingGemma) without an error.
export function createOllamaEmbedder({ url = 'http://localhost:11434', model = 'embeddinggemma', dimensions = DIMENSIONS, fetch: send = fetch } = {}) {
  return {
    name: model,
    dimensions,
    async embed(list, { kind = 'document', signal } = {}) {
      const input = items(list).map((item) => embeddingGemmaText(item, kind));
      let res;
      try {
        res = await send(`${url}/api/embed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, input, dimensions }), signal });
      } catch (err) {
        throw networkError(err, signal);
      }
      if (!res.ok) throw errorFromResponse(res, await res.text().catch(() => '')); // the status counts, even if the body breaks off
      const { embeddings } = await res.json().catch((err) => { throw networkError(err, signal); }); // cut off halfway: worth another try
      if (embeddings?.length !== input.length) throw new ModelError('model_error', `asked for ${input.length} embeddings, got ${embeddings?.length}`);
      return embeddings.map((v) => unit(v.slice(0, dimensions)));
    },
  };
}

// Gemini Embedding through batchEmbedContents, 100 texts a request, with outputDimensionality 768.
// gemini-embedding-001 takes queries and documents apart by a task type, and doesn't scale a cut vector
// back to length 1, so this does. Google shuts it down on May 14, 2028. Its replacement,
// gemini-embedding-2, has no task types: it takes the same two prompts as EmbeddingGemma, in the text.
// Not run against Google in this book's sandbox: see ERRATA.
export function createGeminiEmbedder({ apiKey, model = 'gemini-embedding-001', dimensions = DIMENSIONS, url = 'https://generativelanguage.googleapis.com', fetch: send = fetch }) {
  if (!apiKey) throw new Error('createGeminiEmbedder needs an API key: set GEMINI_API_KEY');
  const taskTypes = model === 'gemini-embedding-001';
  return {
    name: model,
    dimensions,
    async embed(list, { kind = 'document', signal } = {}) {
      const all = items(list);
      const out = [];
      for (let i = 0; i < all.length; i += 100) {
        const requests = all.slice(i, i + 100).map((item) => ({
          model: `models/${model}`,
          content: { parts: [{ text: taskTypes ? item.text : embeddingGemmaText(item, kind) }] },
          ...(taskTypes && { taskType: kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT' }),
          ...(taskTypes && kind === 'document' && item.title && { title: item.title }),
          outputDimensionality: dimensions,
        }));
        let res;
        try {
          res = await send(`${url}/v1beta/models/${model}:batchEmbedContents`, {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify({ requests }), signal,
          });
        } catch (err) {
          throw networkError(err, signal);
        }
        if (!res.ok) throw errorFromResponse(res, await res.text().catch(() => ''));
        const { embeddings } = await res.json().catch((err) => { throw networkError(err, signal); });
        if (embeddings?.length !== requests.length) throw new ModelError('model_error', `asked for ${requests.length} embeddings, got ${embeddings?.length}`);
        out.push(...embeddings.map((e) => unit(e.values)));
      }
      return out;
    },
  };
}

// A fake embedder for tests and for running without a model: each word (lowercased, 3 letters or
// more, common words dropped) adds a fixed pseudo-random direction, so texts that share words are
// close. synonyms maps a word to the word it stands for, so "plane" can count as "flight": a crude
// stand-in for what a real model learns.
const STOP = new Set(['the', 'and', 'for', 'are', 'was', 'with', 'what', 'when', 'does', 'did', 'this', 'that', 'from', 'have', 'has', 'how', 'who', 'its', 'your', 'you', 'our', 'about', 'into', 'than', 'then']);
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
export function createFakeEmbedder({ dimensions = DIMENSIONS, synonyms = {} } = {}) {
  const calls = [];
  return {
    name: 'fake',
    dimensions,
    calls, // one entry per call: { kind, texts }
    async embed(list, { kind = 'document' } = {}) {
      const all = items(list);
      calls.push({ kind, texts: all.map((i) => i.text) });
      return all.map(({ text, title = '' }) => {
        const v = new Array(dimensions).fill(0);
        const words = `${title} ${text}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
        for (const raw of words) {
          if (raw.length < 3 || STOP.has(raw)) continue;
          const word = Object.hasOwn(synonyms, raw) ? synonyms[raw] : raw; // a note may hold the word "constructor"
          let h = fnv(word);
          for (let j = 0; j < 8; j++) {
            h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
            v[h % dimensions] += (h & 1) ? 1 : -1;
          }
        }
        v[0] += 1e-3; // never a zero vector
        return unit(v);
      });
    },
  };
}

export function embedderFromEnv(env = process.env) {
  const provider = env.EMBED_PROVIDER ?? 'ollama';
  if (provider === 'ollama') return createOllamaEmbedder({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.EMBED_MODEL ?? 'embeddinggemma' });
  if (provider === 'gemini') return createGeminiEmbedder({ apiKey: env.GEMINI_API_KEY, model: env.EMBED_MODEL ?? 'gemini-embedding-001' });
  if (provider === 'fake') return createFakeEmbedder();
  throw new Error(`EMBED_PROVIDER must be ollama, gemini or fake, not ${provider}`);
}
