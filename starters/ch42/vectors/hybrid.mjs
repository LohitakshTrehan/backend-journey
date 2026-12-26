// Hybrid search (Chapter 42): Chapter 35's BM25 ranking and this chapter's vector search, each a ranked
// list of note ids, merged into one by reciprocal rank fusion.
import { searchNotes } from '../search/store.mjs';
import { annSearch } from './store.mjs';

// Reciprocal rank fusion: each list gives each of its ids weight / (k + rank), rank counting from 1, and
// an id's score is the sum over the lists it's in. An id repeated within one list counts at its first
// rank only. k (60 in the method's paper) damps the difference between the first few ranks. weights
// defaults to 1 for every list. Returns [{ id, score, ranks }], best first, where ranks holds the id's
// rank in each list, or null; ties go to the id with the better best rank, then to the smaller id.
// Throws a RangeError for a negative k, or weights of the wrong length.
//
// TODO (Step 5).
export function reciprocalRankFusion(lists, { k = 60, weights = lists.map(() => 1) } = {}) {
  throw new Error('reciprocalRankFusion: not written yet (Step 5)');
}

// One owner's hybrid search for q: the top `candidates` from searchNotes (BM25, on the search service's
// database) and from annSearch (on the vectors database, with q embedded as a query), fused with
// reciprocalRankFusion (keyword list first), cut to limit. The two run in parallel: BM25 doesn't wait
// for the embedding, nor the embedding for BM25. Returns { results: [{ noteId, score, keywordRank,
// semanticRank }] }. An empty q, or one BM25 finds nothing for, still gets the semantic list.
//
// TODO (Step 6).
export async function hybridSearch({ searchPool, vectorsPool, embedder, ownerId, q, limit = 10, candidates = 50, efSearch = 40, k = 60 }) {
  throw new Error('hybridSearch: not written yet (Step 6)');
}
