// Agentic retrieval against one-shot RAG (Chapter 46): the agent answers Chapter 44's questions with
// only the read tools, searching as often as it decides to, and is graded like Chapter 45's runs.
//
//   DATABASE_URL=postgres://localhost/notes_dev SEARCH_DATABASE_URL=postgres://localhost/notes_search \
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors OWNER_EMAIL=corpus@example.com \
//   MODEL_NAME=gemma4:e2b-it-q4_K_M JUDGE_PROVIDER=openai JUDGE_URL=http://localhost:11434 \
//   JUDGE_REASONING_EFFORT=none JUDGE_MODEL=gemma4:e4b-it-q4_K_M node agent/retrieval.mjs
//
// Compare its file in agent/runs/ with Chapter 45's rag run for the same model, graded by the same
// judge (finetune/report.mjs prints both). The agent runs at temperature 0 (MODEL_TEMPERATURE), as
// Chapter 45's runs do. EVERY and LIMIT choose questions.
import { realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { advance } from './loop.mjs';
import { createToolbox, TOOLS } from './tools.mjs';
import { noBudget } from './evals.mjs';
import { summarizeKnowledge } from '../finetune/compare.mjs';

// Which gold chunks the agent saw: the ids its searches returned and the notes it read.
export function goldSeen(steps, goldIds) {
  const seen = new Set();
  for (const s of steps) {
    if (s.kind !== 'tool' || !s.output?.ok) continue;
    if (s.name === 'search_notes') for (const n of s.output.result.notes) seen.add(n.id);
    if (s.name === 'read_note') seen.add(s.output.result.id);
  }
  return [...goldIds].filter((id) => seen.has(id));
}

// Answers each question with a read-only agent, and records what it searched, read and answered.
export async function answerAgentically({ items, model, store, search, ownerId, goldFor, maxSteps = 6, onRecord = () => {} }) {
  const records = [];
  const tools = TOOLS.filter((t) => !t.write);
  for (const item of items) {
    const run = { id: `q-${item.id}`, status: 'running', messages: [{ role: 'user', content: item.question }], pending: null, steps: 0 };
    const steps = [];
    const started = performance.now();
    const record = { id: item.id, question: item.question, answerable: item.answerable, way: 'agent', answer: null, noEvidence: false, usage: null, costMicros: 0, ms: 0, verdict: null, judgeCostMicros: 0, error: null };
    try {
      await advance(run, { model, toolbox: createToolbox({ store, search, ownerId, tools }), budget: noBudget, maxSteps, trace: (s) => steps.push(s) });
      if (run.status !== 'done') throw Object.assign(new Error(`the run ended ${run.status}: ${run.stopReason}`), { code: 'not_done' });
      record.answer = run.answer;
    } catch (err) {
      record.error = `${err.code ?? err.name}: ${err.message}`;
    }
    const models = steps.filter((s) => s.kind === 'model');
    record.usage = { inputTokens: models.reduce((n, s) => n + (s.usage?.inputTokens ?? 0), 0), outputTokens: models.reduce((n, s) => n + (s.usage?.outputTokens ?? 0), 0) };
    record.costMicros = models.reduce((n, s) => n + (s.costMicros ?? 0), 0);
    record.steps = run.steps;
    record.searches = steps.filter((s) => s.kind === 'tool' && s.name === 'search_notes').map((s) => s.input.query);
    record.reads = steps.filter((s) => s.kind === 'tool' && s.name === 'read_note').length;
    const gold = goldFor(item.id);
    record.goldFound = gold.size ? goldSeen(steps, new Set(gold.keys())).length > 0 : null;
    record.ms = Math.round(performance.now() - started);
    records.push(record);
    await onRecord(record);
  }
  return records;
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { default: pg } = await import('pg');
  const { createPgStore } = await import('../store-pg.mjs');
  const { embedderFromEnv } = await import('../models/embeddings.mjs');
  const { createRetriever } = await import('../rag/retrieve.mjs');
  const { readCorpus, chunkDocuments } = await import('../rag/ingest.mjs');
  const { loadDataset, goldIndex } = await import('../evals/dataset.mjs');
  const { unload } = await import('../evals/run.mjs');
  const { createOllamaChat } = await import('../models/ollama-tools.mjs');
  const { SHADOW_PRICE } = await import('../models/index.mjs');
  const { modelFor } = await import('../finetune/model.mjs');
  const { createCorrectnessJudge } = await import('../finetune/correct.mjs');
  const { judgeAll } = await import('../finetune/compare.mjs');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const env = process.env;
  const notesPool = new pg.Pool({ connectionString: env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
  const searchPool = new pg.Pool({ connectionString: env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search' });
  const vectorsPool = new pg.Pool({ connectionString: env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors' });
  try {
    const { rows: [owner] } = await notesPool.query('SELECT id FROM users WHERE email = $1', [env.OWNER_EMAIL ?? 'corpus@example.com']);
    if (!owner) throw new Error('no such user: set OWNER_EMAIL');
    const store = createPgStore(notesPool);
    let items = await loadDataset([path.join(here, '..', 'evals', 'dataset.jsonl')]);
    if (env.EVERY) items = items.filter((_, i) => i % Number(env.EVERY) === 0);
    if (env.LIMIT) items = items.slice(0, Number(env.LIMIT));
    const chunks = chunkDocuments(await readCorpus((env.CORPUS ?? '../book ../notes').split(' ')), { ownerId: owner.id });
    const gold = goldIndex(items, chunks);
    const embedder = embedderFromEnv(env);
    const search = createRetriever({ searchPool, vectorsPool, embedder, store });
    // Temperature 0 (MODEL_TEMPERATURE), as Chapter 45's runs it's compared with.
    const model = createOllamaChat({ url: env.OLLAMA_URL ?? 'http://localhost:11434', model: env.MODEL_NAME ?? 'gemma4:e2b-it-q4_K_M', price: SHADOW_PRICE, temperature: Number(env.MODEL_TEMPERATURE ?? 0) });
    await mkdir(path.join(here, 'runs'), { recursive: true });
    const file = path.join(here, 'runs', `retrieval-${new Date().toISOString().replace(/[:.]/g, '-')}-${model.name.replace(/[^\w.-]+/g, '_')}.json`);
    let judgeName = null;
    const records = [];
    const summary = () => {
      const s = summarizeKnowledge(records);
      const answerable = records.filter((r) => r.answerable && !r.error);
      return { ...s, goldFound: answerable.length ? answerable.filter((r) => r.goldFound).length / answerable.length : null, meanSteps: records.length ? records.reduce((n, r) => n + r.steps, 0) / records.length : null, meanSearches: records.length ? records.reduce((n, r) => n + r.searches.length, 0) / records.length : null };
    };
    const save = () => writeFile(file, JSON.stringify({ task: 'knowledge', way: 'agent', model: model.name, judge: judgeName, summary: summary(), records }, null, 2));
    await answerAgentically({ items, model, store, search, ownerId: owner.id, goldFor: (id) => gold.get(id), onRecord: (r) => {
      records.push(r);
      console.log(`${r.id} ${r.error ?? `${r.steps} steps, ${r.searches.length} searches, gold ${r.goldFound}`}`);
      return save();
    } });
    await unload({ provider: 'ollama', name: model.name }, env.OLLAMA_URL);
    await unload({ provider: env.EMBED_PROVIDER ?? 'ollama', name: embedder.name }, env.OLLAMA_URL);
    if (env.JUDGE_PROVIDER) {
      const judgeModel = modelFor(env, 'JUDGE');
      judgeName = judgeModel.name;
      const goldTextOf = async (item) => Promise.all([...gold.get(item.id).keys()].map(async (id) => (await store.get(id, { ownerId: owner.id }))?.body ?? ''));
      await judgeAll({ records, items, judge: createCorrectnessJudge({ model: judgeModel }), goldTextOf, price: judgeModel.price, onRecord: save });
      await unload(judgeModel, env.OLLAMA_URL);
    }
    await save();
    console.log(JSON.stringify(summary(), null, 2));
    console.log(`wrote ${file}`);
  } finally {
    await Promise.all([notesPool.end(), searchPool.end(), vectorsPool.end()]);
  }
}
