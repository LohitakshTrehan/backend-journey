// A run's summary, and a table comparing runs (Chapter 44).
//
//   node evals/report.mjs evals/runs/*.json
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { mean, percentile } from './metrics.mjs';

const share = (list, test) => (list.length ? list.filter(test).length / list.length : null);

// The numbers a run is judged by, from its records (run.mjs's). A question that failed to run (error),
// or whose answer the judge failed to grade (judgeError), counts only in `failed`: `questions` lists the
// others, so the gate sees a failed question as missing, and a run whose judge was down can't pass on
// the few grades it has. Retrieval metrics are means over the answerable questions. A question counts
// as refused when the pipeline found no evidence, or the judge said the answer refused ("the sources
// don't cover this"): one rule for both kinds, so without a judge only the pipeline's own refusals count.
// faithful and relevant are the shares graded "yes" among the judged answers that didn't refuse.
// Latency and cost cover retrieval, re-ranking and the answers; the judge's cost is kept apart.
export function summarize(records) {
  const failed = (r) => r.error || r.judgeError;
  const ran = records.filter((r) => !failed(r));
  const answerable = ran.filter((r) => r.answerable);
  const offTopic = ran.filter((r) => !r.answerable);
  const refused = (r) => r.noEvidence || r.verdict?.refused === 'yes';
  const judged = ran.filter((r) => r.verdict);
  const graded = judged.filter((r) => r.verdict.refused !== 'yes');
  return {
    questions: ran.map((r) => r.id).sort(),
    failed: records.filter(failed).map((r) => r.id).sort(),
    answerable: answerable.length,
    offTopic: offTopic.length,
    recallAt5: mean(answerable.map((r) => r.retrieval.recallAt5)),
    mrr: mean(answerable.map((r) => r.retrieval.rr)),
    ndcgAt10: mean(answerable.map((r) => r.retrieval.ndcgAt10)),
    refusedOffTopic: share(offTopic, refused),
    refusedAnswerable: share(answerable, refused),
    invalidCitations: ran.filter((r) => r.citations?.invalid.length).length,
    judged: judged.length,
    faithful: share(graded, (r) => r.verdict.faithfulness === 'yes'),
    relevant: share(graded, (r) => r.verdict.relevance === 'yes'),
    p50Ms: percentile(ran.map((r) => r.ms), 50),
    p95Ms: percentile(ran.map((r) => r.ms), 95),
    inputTokens: ran.reduce((n, r) => n + (r.usage?.inputTokens ?? 0), 0),
    outputTokens: ran.reduce((n, r) => n + (r.usage?.outputTokens ?? 0), 0),
    costMicros: ran.reduce((n, r) => n + (r.costMicros ?? 0), 0),
    judgeCostMicros: records.reduce((n, r) => n + (r.judgeCostMicros ?? 0), 0),
  };
}

const fixed = (x, d = 3) => (x === null || x === undefined ? '' : x.toFixed(d));
const secs = (ms) => (ms === null || ms === undefined ? '' : fixed(ms / 1000, 1));

export function table(runs) {
  const rows = runs.map(({ model, judge, summary: s }) => `| ${model} | ${judge ?? ''} | ${fixed(s.recallAt5)} | ${fixed(s.mrr)} | ${fixed(s.ndcgAt10)} | ${fixed(s.refusedOffTopic, 2)} | ${fixed(s.refusedAnswerable, 2)} | ${fixed(s.faithful, 2)} | ${fixed(s.relevant, 2)} | ${secs(s.p50Ms)} | ${secs(s.p95Ms)} | ${s.inputTokens} | ${s.outputTokens} | ${s.costMicros} | ${s.failed?.length ?? 0} |`);
  return [
    '| Model | Judge | Recall@5 | MRR | nDCG@10 | Off-topic refused | Answerable refused | Faithful | Relevant | p50 (s) | p95 (s) | Tokens in | Tokens out | Cost (µ$) | Failed |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: node evals/report.mjs evals/runs/*.json');
    process.exit(2);
  }
  const runs = await Promise.all(files.map(async (p) => JSON.parse(await readFile(p, 'utf8'))));
  // Only a run has a summary: Chapter 47 will put other files beside the runs.
  for (const [i, file] of files.entries()) if (!runs[i]?.summary) console.error(`${file}: no summary in it, so it's left out`);
  console.log(table(runs.filter((run) => run?.summary)));
}
