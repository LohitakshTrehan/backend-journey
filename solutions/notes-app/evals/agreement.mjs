// How well two raters agree (Chapter 44): you and the judge model, labeling the same answers. Each rater
// gives a list of labels, the i-th label of each for the same answer.

function check(a, b, categories) {
  if (a.length !== b.length) throw new RangeError(`the raters labeled ${a.length} and ${b.length} answers: they must label the same ones`);
  for (const label of [...a, ...b]) if (!categories.includes(label)) throw new RangeError(`"${label}" is not one of ${categories.join(', ')}`);
}

// The counts of each pair of labels: matrix[i][j] is how many answers rater a labeled categories[i]
// and rater b labeled categories[j]. Throws a RangeError when the lists differ in length or hold a
// label that isn't in categories.
//
// TODO (Step 2).
export function confusionMatrix(a, b, categories) {
  check(a, b, categories);
  const matrix = categories.map(() => categories.map(() => 0));
  for (let i = 0; i < a.length; i++) matrix[categories.indexOf(a[i])][categories.indexOf(b[i])]++;
  return matrix;
}

// The share of answers both raters labeled the same, from 0 to 1; null for no answers. Throws as
// confusionMatrix does.
//
// TODO (Step 2).
export function percentAgreement(a, b, categories) {
  check(a, b, categories);
  if (a.length === 0) return null;
  return a.filter((label, i) => label === b[i]).length / a.length;
}

// Cohen's kappa: agreement beyond what chance would give. With po the share the raters agree on, and
// pe the share they'd agree on by chance (for each category, the share of answers rater a gave it times
// the share rater b gave it, summed), kappa is (po - pe) / (1 - pe): 1 for perfect agreement, 0 for no
// better than chance, below 0 for worse. Null for no answers, and null when pe is 1: when both raters
// gave every answer the same single label, agreement cannot be told apart from chance. Throws as
// confusionMatrix does.
//
// TODO (Step 2).
export function cohensKappa(a, b, categories) {
  check(a, b, categories);
  const n = a.length;
  if (n === 0) return null;
  const po = a.filter((label, i) => label === b[i]).length / n;
  const pe = categories.reduce((sum, c) => sum + (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n), 0);
  return pe === 1 ? null : (po - pe) / (1 - pe);
}
