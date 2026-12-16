// Nearest-rank percentile: the smallest value that at least p% of the values are at or below.
// percentile([15, 20, 35, 40, 50], 30) is 20. Throw a RangeError for an empty list, or for
// p outside (0, 100]. Don't reorder the caller's array.
export function percentile(values, p) {
  throw new Error('not implemented');
}
