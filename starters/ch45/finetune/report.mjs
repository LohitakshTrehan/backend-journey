// Tables comparing Chapter 45's runs: form runs and knowledge runs, each kind in its own table.
//
//   node finetune/report.mjs finetune/runs/*.json
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const pct = (x) => (x === null || x === undefined ? '' : `${Math.round(x * 100)}%`);
const secs = (ms) => (ms === null || ms === undefined ? '' : (ms / 1000).toFixed(1));

export function formTable(runs) {
  return [
    '| Model | Valid JSON | Valid object | Title | Tags | Dates | All right | In a fence | All right past the fence | p50 (s) | Tokens in | Tokens out |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...runs.map(({ model, summary: s }) => `| ${model} | ${pct(s.json)} | ${pct(s.valid)} | ${pct(s.title)} | ${pct(s.tags)} | ${pct(s.dates)} | ${pct(s.exact)} | ${pct(s.fenced)} | ${pct(s.exactUnfenced)} | ${secs(s.p50Ms)} | ${s.inputTokens} | ${s.outputTokens} |`),
  ].join('\n');
}

export function knowledgeTable(runs) {
  return [
    '| Way | Model | Correct | Partly | Answerable refused | Off-topic refused | p50 (s) | Mean tokens in | Cost (µ$) | Failed |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...runs.map(({ way, model, summary: s }) => `| ${way} | ${model} | ${pct(s.correct)} | ${pct(s.partly)} | ${pct(s.refusedAnswerable)} | ${pct(s.refusedOffTopic)} | ${secs(s.p50Ms)} | ${Math.round(s.meanInputTokens ?? 0)} | ${s.costMicros} | ${s.failed.length} |`),
  ].join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const runs = await Promise.all(process.argv.slice(2).map(async (p) => JSON.parse(await readFile(p, 'utf8'))));
  const form = runs.filter((r) => r.task === 'form');
  const knowledge = runs.filter((r) => r.task === 'knowledge');
  if (form.length) console.log(formTable(form));
  if (form.length && knowledge.length) console.log();
  if (knowledge.length) console.log(knowledgeTable(knowledge));
}
