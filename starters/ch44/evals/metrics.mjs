// Retrieval metrics (Chapter 44). `ranked` is a list of ids, best first, as a search returned them;
// `relevant` is a Set of the ids a person marked as answering the question (its gold chunks).

// Recall at k: the share of the relevant ids that appear among the first k ranked. Returns null when
// there is nothing relevant to find (an off-topic question), so means can leave the question out.
//
// TODO (Step 1).
export function recallAtK(ranked, relevant, k) {
  throw new Error('recallAtK: not written yet (Step 1)');
}

// Reciprocal rank: 1 / the rank of the first relevant id, ranks counting from 1, or 0 when none is in
// the list. Its mean over questions is MRR. Returns null when there is nothing relevant to find.
//
// TODO (Step 1).
export function reciprocalRank(ranked, relevant) {
  throw new Error('reciprocalRank: not written yet (Step 1)');
}

// Normalized discounted cumulative gain at k. `gains` maps an id to how relevant it is (0 when it
// isn't in the map): 1 for relevant, or more for graded judgments such as 3 for "answers it", 1 for
// "related". DCG adds each of the first k ranked ids' gain divided by log2(rank + 1), ranks counting
// from 1, so a gain counts fully at rank 1 and less further down. nDCG divides it by the DCG of the
// best possible order: the k largest gains, sorted. Returns null when every gain is 0. An id repeated
// in ranked counts at its first rank only.
//
// TODO (Step 1).
export function ndcgAtK(ranked, gains, k) {
  throw new Error('ndcgAtK: not written yet (Step 1)');
}

// The mean of the values that aren't null, or null when there are none.
export function mean(values) {
  const present = values.filter((v) => v !== null && v !== undefined);
  return present.length ? present.reduce((a, b) => a + b, 0) / present.length : null;
}

// The p-th percentile by nearest rank: sort ascending and take the value at position ceil(p / 100 * n),
// counting from 1. Null for no values.
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((p / 100) * sorted.length)) - 1];
}
