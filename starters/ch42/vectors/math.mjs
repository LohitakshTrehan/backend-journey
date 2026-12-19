// The arithmetic of vector search (Chapter 42). An embedding is an array of numbers; two texts that
// mean similar things get arrays that point in similar directions.

// The dot product: the sum of a[i] × b[i]. The two must be the same length.
//
// TODO (Step 1).
export function dot(a, b) {
  throw new Error('dot: not written yet (Step 1)');
}

// A vector's length: the square root of its dot product with itself.
//
// TODO (Step 1).
export function norm(v) {
  throw new Error('norm: not written yet (Step 1)');
}

// The cosine of the angle between two vectors: their dot product divided by both lengths. 1 means the
// same direction, 0 unrelated, -1 opposite. A zero vector has no direction: its similarity is 0.
//
// TODO (Step 1).
export function cosineSimilarity(a, b) {
  throw new Error('cosineSimilarity: not written yet (Step 1)');
}

// The first `dimensions` numbers of a vector, scaled back to length 1: how a Matryoshka-trained model,
// such as EmbeddingGemma, gives a smaller vector that still works. Throws a RangeError for a
// dimensions that isn't a whole number from 1 to the vector's length, or a cut that's all zeros.
//
// TODO (Step 1).
export function truncate(v, dimensions) {
  throw new Error('truncate: not written yet (Step 1)');
}

// Recall at k: of the true k nearest (the first k ids of truth, from an exact search), the fraction
// that the first k ids of found (from an approximate search) also hold. Order within the k doesn't
// matter. When truth has fewer than k ids, divide by how many it has; with none, recall is 1.
//
// TODO (Step 1).
export function recallAtK(truth, found, k) {
  throw new Error('recallAtK: not written yet (Step 1)');
}
