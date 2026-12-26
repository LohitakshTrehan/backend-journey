// A regression gate (Chapter 44): compares a run's summary with a baseline's, and fails when quality
// dropped, or latency or cost grew, by more than the thresholds allow. Run it in CI after the evals:
//
//   node evals/gate.mjs evals/baseline.json evals/runs/<run>.json
//
// It prints each failure and exits 1, or prints "pass" and exits 0. A measure that only one of the two
// has, such as the grades when one run had no judge, can't be compared: it prints those too.
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

export const THRESHOLDS = {
  maxDrop: 0.02, // recall@5, MRR and nDCG@10 may each fall this much, in absolute terms
  maxRefusedChange: 0.05, // the share of answerable questions refused may rise, and of off-topic ones fall, this much
  maxGradeDrop: 0.05, // the shares of answers judged faithful and relevant may each fall this much
  maxSlower: 0.5, // p95 latency may grow by this share of the baseline's
  maxCostlier: 0.5, // cost may grow by this share of the baseline's
};

// Every measure compareRuns looks at.
const MEASURES = ['recallAt5', 'mrr', 'ndcgAt10', 'refusedAnswerable', 'refusedOffTopic', 'faithful', 'relevant', 'p95Ms', 'costMicros'];

// Compares two summaries (summarize's, in report.mjs). Returns { pass, failures }, failures a list of
// messages, in this order:
// - "missing questions: q07, q12" when the current run lacks any of the baseline's question ids (a run
//   on fewer questions isn't comparable, and a summary's list leaves out each question that failed to
//   run or to be graded), and then nothing else is checked;
// - for each of recallAt5, mrr and ndcgAt10 that fell by more than maxDrop:
//   "recallAt5 fell from 0.912 to 0.871" (three decimals);
// - "refusedAnswerable rose from 0.000 to 0.089" when it rose by more than maxRefusedChange, and
//   "refusedOffTopic fell from 0.875 to 0.750" when it fell by more than maxRefusedChange;
// - "faithful fell from 0.900 to 0.820", then "relevant fell from ...", for each that fell by more
//   than maxGradeDrop;
// - "p95Ms grew from 21000 to 33000" when p95 latency grew by more than maxSlower of the baseline's;
// - "costMicros grew from 4000 to 6500" likewise for cost, with maxCostlier.
// A metric that is null or missing in either run is skipped (a run without a judge has no faithful or
// relevant; 0 is a value, not a missing one). A change of exactly the threshold passes: compare with a
// margin of 1e-9, since 0.9 - 0.88 is 0.020000000000000018 in floating point. thresholds overrides
// THRESHOLDS one key at a time.
//
// TODO (Step 4).
export function compareRuns(baseline, current, thresholds = {}) {
  const t = { ...THRESHOLDS, ...thresholds };
  const have = new Set(current.questions);
  const missing = baseline.questions.filter((id) => !have.has(id));
  if (missing.length) return { pass: false, failures: [`missing questions: ${missing.join(', ')}`] };
  const failures = [];
  const known = (name) => baseline[name] !== null && baseline[name] !== undefined && current[name] !== null && current[name] !== undefined;
  const fell = (name, by) => {
    if (known(name) && baseline[name] - current[name] > by + 1e-9) failures.push(`${name} fell from ${baseline[name].toFixed(3)} to ${current[name].toFixed(3)}`);
  };
  for (const name of ['recallAt5', 'mrr', 'ndcgAt10']) fell(name, t.maxDrop);
  if (known('refusedAnswerable') && current.refusedAnswerable - baseline.refusedAnswerable > t.maxRefusedChange + 1e-9) {
    failures.push(`refusedAnswerable rose from ${baseline.refusedAnswerable.toFixed(3)} to ${current.refusedAnswerable.toFixed(3)}`);
  }
  fell('refusedOffTopic', t.maxRefusedChange);
  fell('faithful', t.maxGradeDrop);
  fell('relevant', t.maxGradeDrop);
  if (known('p95Ms') && current.p95Ms - baseline.p95Ms > baseline.p95Ms * t.maxSlower + 1e-9) failures.push(`p95Ms grew from ${baseline.p95Ms} to ${current.p95Ms}`);
  if (known('costMicros') && current.costMicros - baseline.costMicros > baseline.costMicros * t.maxCostlier + 1e-9) failures.push(`costMicros grew from ${baseline.costMicros} to ${current.costMicros}`);
  return { pass: failures.length === 0, failures };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const [baselinePath, currentPath] = process.argv.slice(2);
  if (!baselinePath || !currentPath) {
    console.error('usage: node evals/gate.mjs BASELINE.json RUN.json');
    process.exit(2);
  }
  const read = async (p) => {
    const run = JSON.parse(await readFile(p, 'utf8'));
    return run.summary ?? run;
  };
  const baseline = await read(baselinePath);
  const current = await read(currentPath);
  const { pass, failures } = compareRuns(baseline, current);
  for (const failure of failures) console.log(`FAIL ${failure}`);
  const has = (summary, name) => summary[name] !== null && summary[name] !== undefined;
  const skipped = MEASURES.filter((name) => has(baseline, name) !== has(current, name));
  if (skipped.length) console.log(`not compared: ${skipped.join(', ')}`);
  if (pass) console.log('pass');
  process.exit(pass ? 0 : 1);
}
