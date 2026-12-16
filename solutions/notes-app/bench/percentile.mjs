// Nearest-rank percentile: the smallest value that at least p% of the values are at or below.
// percentile([15, 20, 35, 40, 50], 30) is 20. p must be above 0 and at most 100.
export function percentile(values, p) {
  if (!(p > 0 && p <= 100)) throw new RangeError(`p must be above 0 and at most 100, got ${p}`);
  if (values.length === 0) throw new RangeError('percentile of no values');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil((p * sorted.length) / 100) - 1]; // multiply first: (p / 100) * n rounds badly, as 0.999 * 1000 shows
}
