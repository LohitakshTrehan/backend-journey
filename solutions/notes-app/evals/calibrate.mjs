// How far to trust the judge (Chapter 44): its grades against yours, on the answers you both graded.
//
//   node evals/calibrate.mjs evals/runs/<run>.json
//
// For faithfulness, relevance and refused it prints how many answers you both graded, the share you
// agreed on, Cohen's kappa ("n/a" when it can't be told from chance), and the confusion matrix, your
// grades down the side and the judge's across.
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { GRADES } from './judge.mjs';
import { confusionMatrix, percentAgreement, cohensKappa } from './agreement.mjs';
import { labelFits, readLabels } from './label.mjs';

// The pairs of grades for one criterion: yours and the judge's, for each answer both graded. When an
// answer has several labels, the last one counts.
export function pairs(records, labels, criterion) {
  const mine = [];
  const judge = [];
  for (const r of records) {
    const label = labels.findLast((l) => labelFits(l, r));
    if (!label?.[criterion] || !r.verdict) continue;
    mine.push(label[criterion]);
    judge.push(r.verdict[criterion]);
  }
  return { mine, judge };
}

export const CRITERIA = { faithfulness: GRADES, relevance: GRADES, refused: ['yes', 'no'] };

export function calibrate(records, labels) {
  const out = {};
  for (const [criterion, categories] of Object.entries(CRITERIA)) {
    const { mine, judge } = pairs(records, labels, criterion);
    out[criterion] = {
      categories,
      n: mine.length,
      agreement: percentAgreement(mine, judge, categories),
      kappa: cohensKappa(mine, judge, categories),
      matrix: confusionMatrix(mine, judge, categories),
    };
  }
  return out;
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  if (!process.argv[2]) {
    console.error('usage: node evals/calibrate.mjs evals/runs/<run>.json');
    process.exit(2);
  }
  const run = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const labels = await readLabels(fileURLToPath(new URL('./labels.jsonl', import.meta.url)));
  for (const [criterion, c] of Object.entries(calibrate(run.records, labels))) {
    const show = (x) => (x === null ? 'n/a' : x.toFixed(2));
    console.log(`\n${criterion}: ${c.n} answers graded by both; agreement ${show(c.agreement)}, kappa ${show(c.kappa)}\n`);
    console.log(`| You \\ judge | ${c.categories.join(' | ')} |\n| --- | ${c.categories.map(() => '---').join(' | ')} |`);
    for (const [i, row] of c.matrix.entries()) console.log(`| ${c.categories[i]} | ${row.join(' | ')} |`);
  }
}
