// The arithmetic of vector search (Chapter 42). An embedding is an array of numbers; two texts that
// mean similar things get arrays that point in similar directions.

// The dot product: the sum of a[i] × b[i]. The two must be the same length.
//
// TODO (Step 1).
export function dot(a, b) {
  if (a.length !== b.length) throw new RangeError(`lengths differ: ${a.length} and ${b.length}`);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

// A vector's length: the square root of its dot product with itself.
//
// TODO (Step 1).
export function norm(v) {
  return Math.sqrt(dot(v, v));
}

// The cosine of the angle between two vectors: their dot product divided by both lengths. 1 means the
// same direction, 0 unrelated, -1 opposite. A zero vector has no direction: its similarity is 0.
//
// TODO (Step 1).
export function cosineSimilarity(a, b) {
  const n = norm(a) * norm(b);
  return n === 0 ? 0 : dot(a, b) / n;
}

// The first `dimensions` numbers of a vector, scaled back to length 1: how a Matryoshka-trained model,
// such as EmbeddingGemma, gives a smaller vector that still works. Throws a RangeError for a
// dimensions that isn't a whole number from 1 to the vector's length, or a cut that's all zeros.
//
// TODO (Step 1).
export function truncate(v, dimensions) {
  if (!Number.isInteger(dimensions) || dimensions < 1 || dimensions > v.length) throw new RangeError(`dimensions must be 1 to ${v.length}`);
  const cut = v.slice(0, dimensions);
  const n = norm(cut);
  if (n === 0) throw new RangeError('the cut vector is all zeros');
  return cut.map((x) => x / n);
}

// Recall at k: of the true k nearest (the first k ids of truth, from an exact search), the fraction
// that the first k ids of found (from an approximate search) also hold. Order within the k doesn't
// matter. When truth has fewer than k ids, divide by how many it has; with none, recall is 1.
//
// TODO (Step 1).
export function recallAtK(truth, found, k) {
  const want = truth.slice(0, k);
  if (want.length === 0) return 1;
  const got = new Set(found.slice(0, k));
  return want.filter((id) => got.has(id)).length / want.length;
}
