// Scores a model on the form task's test notes (Chapter 45): valid JSON, each field right, all right.
//
//   MODEL_PROVIDER=ollama MODEL_NAME=gemma4:e2b-it-q4_K_M node finetune/eval-form.mjs
//   MODEL_PROVIDER=openai MODEL_NAME=default_model MODEL_LABEL=gemma-3-1b-form-lora node finetune/eval-form.mjs
//
// FEW_SHOT=1 adds three worked examples to the prompt; SCHEMA=1 sends the JSON schema as
// response_format (OpenAI-format servers only); LIMIT runs the first notes. It writes
// finetune/runs/form-<time>-<model>.json, and prints its summary; report.mjs compares runs.
import { realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formPrompt, formSchema, scoreNote } from './form.mjs';
import { percentile } from '../evals/metrics.mjs';
import { costMicros } from '../ai/cost.mjs';
import { ModelError } from '../models/errors.mjs';
import { withRetries } from '../evals/run.mjs';

const share = (records, key) => (records.length ? records.filter((r) => r.score?.[key]).length / records.length : null);

// The reply without a Markdown fence around it: "```json\n{...}\n```" becomes "{...}"; a reply with
// no fence comes back as it is. For the second score only: the first counts a fence as a failure, as a
// program reading the reply would, and the second shows what the model got right inside it.
export function unfence(reply) {
  const m = /^\s*```[A-Za-z]*[ \t]*\n([\s\S]*?)\n?```\s*$/.exec(reply);
  return m ? m[1] : reply;
}

// A form run's summary: the share of notes with valid JSON, a valid object, each field right, and all
// right, with latency and tokens; then the share of notes whose reply was in a fence, and the share
// all right once a fence is read past (of every note, as the others are). A note that failed to run
// counts as wrong, and in `failed`.
export function summarizeForm(records) {
  return {
    notes: records.length,
    failed: records.filter((r) => r.error).length,
    json: share(records, 'json'),
    valid: share(records, 'valid'),
    title: share(records, 'title'),
    tags: share(records, 'tags'),
    dates: share(records, 'dates'),
    exact: share(records, 'exact'),
    fenced: records.length ? records.filter((r) => r.fenced).length / records.length : null,
    exactUnfenced: records.length ? records.filter((r) => r.unfenced?.exact).length / records.length : null,
    p50Ms: percentile(records.map((r) => r.ms), 50),
    p95Ms: percentile(records.map((r) => r.ms), 95),
    inputTokens: records.reduce((n, r) => n + (r.usage?.inputTokens ?? 0), 0),
    outputTokens: records.reduce((n, r) => n + (r.usage?.outputTokens ?? 0), 0),
    costMicros: records.reduce((n, r) => n + (r.costMicros ?? 0), 0),
  };
}

// A whole reply, as Chapter 43's collectText reads one, but with every option passed to the stream:
// collectText passes only the prompt, maxTokens and the signal, and the form run needs responseFormat.
export async function collectReply(model, options) {
  let text = '';
  for await (const event of model.stream(options)) {
    if (event.type === 'text') text += event.text;
    else if (event.type === 'done') return { text, usage: event.usage, finishReason: event.finishReason };
  }
  throw new ModelError('incomplete', 'the stream ended before the model was done');
}

// Runs every note through the model, one at a time, and scores each reply.
export async function runForm({ notes, model, fewShot = false, schema = false, maxTokens = 200, retry = {}, onRecord = () => {} }) {
  const records = [];
  for (const note of notes) {
    const record = { id: note.id, reply: null, score: null, fenced: false, unfenced: null, usage: null, costMicros: 0, ms: 0, error: null };
    const started = performance.now();
    try {
      const prompt = formPrompt(note, { fewShot });
      const { text, usage } = await withRetries(() => collectReply(model, { ...prompt, maxTokens, ...(schema && { responseFormat: formSchema() }) }), retry);
      record.reply = text;
      record.usage = usage;
      record.costMicros = costMicros(usage, model.price);
      record.score = scoreNote(text, note.truth);
      record.fenced = unfence(text) !== text;
      record.unfenced = scoreNote(unfence(text), note.truth);
    } catch (err) {
      record.error = `${err.code ?? err.name}: ${err.message}`;
    }
    record.ms = Math.round(performance.now() - started);
    records.push(record);
    await onRecord(record);
  }
  return records;
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { modelFor } = await import('./model.mjs');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const env = process.env;
  let notes = (await readFile(path.join(here, 'data', 'form', 'test-notes.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  if (env.LIMIT) notes = notes.slice(0, Number(env.LIMIT));
  const model = modelFor(env);
  const fewShot = env.FEW_SHOT === '1';
  const schema = env.SCHEMA === '1';
  const label = `${model.name}${fewShot ? ' few-shot' : ''}${schema ? ' schema' : ''}`;
  await mkdir(path.join(here, 'runs'), { recursive: true });
  const file = path.join(here, 'runs', `form-${new Date().toISOString().replace(/[:.]/g, '-')}-${label.replace(/[^\w.-]+/g, '_')}.json`);
  const records = [];
  const save = () => writeFile(file, JSON.stringify({ task: 'form', model: label, summary: summarizeForm(records), records }, null, 2));
  await runForm({ notes, model, fewShot, schema, onRecord: (r) => {
    records.push(r);
    if (records.length % 10 === 0) console.log(`${records.length}/${notes.length}`);
    return save();
  } });
  await save();
  console.log(JSON.stringify(summarizeForm(records), null, 2));
  console.log(`wrote ${file}`);
}
