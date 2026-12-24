// Retrieval for the RAG route (Chapter 43): Chapter 42's hybrid search, with each result's text read
// from the notes store. The corpus is notes, so every chunk is a note, found by the search and vectors
// services that Chapter 26's events already keep up to date.
import { hybridSearch } from '../vectors/hybrid.mjs';

// A note's text cut to its first maxBytes bytes of UTF-8, with " ..." after it: at a word, unless the last
// word break is far back, as in a language that writes without spaces, or a long URL. The corpus's
// chunks are short, but an ordinary note can run to 10,000 characters: whole, it would never fit the
// prompt's budget, and selectEvidence would stop at it. Hard problem 4 picks a better part of it.
export function excerpt(text, maxBytes = 3000) {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  const cut = Buffer.from(text).subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/, ''); // a character cut in two
  const lastSpace = cut.search(/\s\S*$/);
  return `${(lastSpace > Math.max(0, cut.length - 100) ? cut.slice(0, lastSpace) : cut).trimEnd()} ...`;
}

// Returns retrieve({ ownerId, q, signal }), which resolves to up to `candidates` passages, best first:
// [{ noteId, title, text, updatedAt, fused, keywordRank, semanticRank }], each text cut by excerpt. A note
// deleted since it was indexed is left out. signal, if given, reaches the embedding call: when the route gives
// up on retrieval, or the browser leaves, the request to the embedding model is closed too.
export function createRetriever({ searchPool, vectorsPool, embedder, store, candidates = 20, efSearch = 40, maxBytes = 3000 }) {
  return async function retrieve({ ownerId, q, signal }) {
    const embedding = signal ? { ...embedder, embed: (items, options = {}) => embedder.embed(items, { ...options, signal }) } : embedder;
    const { results } = await hybridSearch({ searchPool, vectorsPool, embedder: embedding, ownerId, q, limit: candidates, candidates: Math.max(50, candidates), efSearch });
    const notes = await Promise.all(results.map((r) => store.get(r.noteId, { ownerId })));
    return results.flatMap((r, i) => (notes[i]
      ? [{ noteId: r.noteId, title: notes[i].title, text: excerpt(notes[i].body, maxBytes), updatedAt: notes[i].updatedAt, fused: r.score, keywordRank: r.keywordRank, semanticRank: r.semanticRank }]
      : []));
  };
}
