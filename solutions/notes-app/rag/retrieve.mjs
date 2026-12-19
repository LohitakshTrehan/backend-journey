// Retrieval for the RAG route (Chapter 43): Chapter 42's hybrid search, with each result's text read
// from the notes store. The corpus is notes, so every chunk is a note, found by the search and vectors
// services that Chapter 26's events already keep up to date.
import { hybridSearch } from '../vectors/hybrid.mjs';

// Returns retrieve({ ownerId, q }), which resolves to up to `candidates` passages, best first:
// [{ noteId, title, text, fused, keywordRank, semanticRank }]. A note deleted since it was indexed is
// left out.
export function createRetriever({ searchPool, vectorsPool, embedder, store, candidates = 20, efSearch = 40 }) {
  return async function retrieve({ ownerId, q }) {
    const { results } = await hybridSearch({ searchPool, vectorsPool, embedder, ownerId, q, limit: candidates, candidates: Math.max(50, candidates), efSearch });
    const notes = await Promise.all(results.map((r) => store.get(r.noteId, { ownerId })));
    return results.flatMap((r, i) => (notes[i]
      ? [{ noteId: r.noteId, title: notes[i].title, text: notes[i].body, fused: r.score, keywordRank: r.keywordRank, semanticRank: r.semanticRank }]
      : []));
  };
}
