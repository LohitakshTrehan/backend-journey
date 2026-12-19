// Runs the eval set through Chapter 43's pipeline (Chapter 44): retrieval scored against the gold
// chunks, an answer from one model, then, with a judge, a grade for each answer. Answers first, all of
// them, then grades, with each model unloaded when its part is done, so one model is loaded at a time.
//
//   DATABASE_URL=postgres://localhost/notes_dev SEARCH_DATABASE_URL=postgres://localhost/notes_search \
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors OWNER_EMAIL=ada@example.com \
//   MODEL_PROVIDER=ollama MODEL_NAME=gemma4:e2b-it-q4_K_M JUDGE_PROVIDER=ollama JUDGE_MODEL=gemma4:e4b-it-q4_K_M node evals/run.mjs
//
// It writes evals/runs/<time>-<model>.json: the records, and their summary (report.mjs). LIMIT runs
// only the first questions, and EVERY=3 every third; ANSWERS=0 scores retrieval only, with no model
// call, fast enough for every change; CORPUS names the folders rag/ingest.mjs loaded (default ../book
// ../notes).
import { mkdir, writeFile } from 'node:fs/promises';
import { selectEvidence, buildRagPrompt, checkCitations } from '../rag/answer.mjs';
import { collectText } from '../rag/collect.mjs';
import { costMicros } from '../ai/cost.mjs';
import { recallAtK, reciprocalRank, ndcgAtK } from './metrics.mjs';
import { summarize } from './report.mjs';

// The answers, one record a question. goldFor(id) is a Set of gold chunk ids.
export async function answerAll({ items, goldFor, retrieve, reranker, model, ownerId, minScore = reranker.minScore, maxTokens = 500, answers = true, log = () => {} }) {
  const records = [];
  for (const item of items) {
    const started = performance.now();
    const passages = await retrieve({ ownerId, q: item.question });
    const ranked = passages.length ? await reranker.rank(item.question, passages) : [];
    const gold = goldFor(item.id);
    const ids = ranked.map((p) => p.noteId);
    const retrieval = { recallAt5: recallAtK(ids, gold, 5), rr: reciprocalRank(ids, gold), ndcgAt10: ndcgAtK(ids, new Map([...gold].map((id) => [id, 1])), 10) };
    const sources = selectEvidence(ranked, { minScore });
    const record = {
      id: item.id, question: item.question, answerable: item.answerable, gold: [...gold], ranked: ids.slice(0, 10), retrieval,
      sources: sources.map((s, i) => ({ n: i + 1, noteId: s.noteId, title: s.title, score: s.score })),
      answer: null, noEvidence: sources.length === 0, citations: null, usage: null, costMicros: 0, ms: 0, verdict: null, judgeCostMicros: 0,
    };
    if (sources.length && answers) {
      const { text, usage } = await collectText(model, { ...buildRagPrompt(item.question, sources), maxTokens });
      record.answer = text.trim();
      record.citations = checkCitations(text, sources.length);
      record.usage = usage;
      record.costMicros = costMicros(usage, model.price);
    }
    record.ms = Math.round(performance.now() - started);
    log(`${item.id} ${record.noEvidence ? 'no evidence' : `answered in ${record.ms} ms`}, recall@5 ${retrieval.recallAt5 ?? '-'}`);
    records.push(record);
  }
  return records;
}

// Grades every answer (and every "no evidence", which is graded as an empty answer that claims nothing).
// textOf(noteId) gives a source's text, so the judge sees what the model saw.
export async function judgeAll({ records, judge, textOf, price = { input: 0, output: 0 }, log = () => {} }) {
  for (const record of records) {
    const sources = await Promise.all(record.sources.map(async (s) => ({ title: s.title, text: await textOf(s.noteId) })));
    const answer = record.answer ?? 'The sources do not cover this question.';
    const { verdict, usage } = await judge.judge({ question: record.question, sources, answer });
    record.verdict = verdict;
    record.judgeCostMicros = costMicros(usage, price);
    log(`${record.id} judged: ${verdict ? `${verdict.faithfulness}/${verdict.relevance}` : 'unreadable'}`);
  }
  return records;
}

// Asks Ollama to unload a model now (keep_alive 0), so the next one has the memory to itself. Other
// providers need nothing.
export async function unload(model, url = 'http://localhost:11434') {
  if (model.provider !== 'ollama') return;
  await fetch(`${url}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: model.name, keep_alive: 0 }) });
}

if (import.meta.filename === process.argv[1]) {
  const { default: pg } = await import('pg');
  const { createPgStore } = await import('../store-pg.mjs');
  const { embedderFromEnv } = await import('../models/embeddings.mjs');
  const { modelFromEnv } = await import('../models/index.mjs');
  const { createRetriever } = await import('../rag/retrieve.mjs');
  const { rerankerFromEnv } = await import('../rag/env.mjs');
  const { readCorpus, chunkDocuments } = await import('../rag/ingest.mjs');
  const { loadDataset, goldIndex } = await import('./dataset.mjs');
  const { createJudge } = await import('./judge.mjs');
  const here = new URL('.', import.meta.url).pathname;
  const env = process.env;
  const notesPool = new pg.Pool({ connectionString: env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
  const searchPool = new pg.Pool({ connectionString: env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search' });
  const vectorsPool = new pg.Pool({ connectionString: env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors' });
  try {
    const { rows: [owner] } = await notesPool.query('SELECT id FROM users WHERE email = $1', [env.OWNER_EMAIL ?? 'ada@example.com']);
    if (!owner) throw new Error('no such user: set OWNER_EMAIL');
    const store = createPgStore(notesPool);
    let items = await loadDataset([`${here}dataset.jsonl`, `${here}mine.jsonl`]);
    if (env.EVERY) items = items.filter((_, i) => i % Number(env.EVERY) === 0);
    if (env.LIMIT) items = items.slice(0, Number(env.LIMIT));
    const notes = chunkDocuments(await readCorpus((env.CORPUS ?? '../book ../notes').split(' ')));
    const gold = goldIndex(items, notes);
    for (const id of new Set([...gold.values()].flatMap((s) => [...s]))) {
      if (!(await store.get(id, { ownerId: owner.id }))) throw new Error(`gold chunk ${id} isn't in the notes: run rag/ingest.mjs again on the same corpus`);
    }
    const model = modelFromEnv(env);
    const reranker = rerankerFromEnv({ model, env });
    const retrieve = createRetriever({ searchPool, vectorsPool, embedder: embedderFromEnv(env), store });
    const startedAt = new Date().toISOString();
    const answers = env.ANSWERS !== '0';
    const records = await answerAll({ items, goldFor: (id) => gold.get(id), retrieve, reranker, model, ownerId: owner.id, answers, log: console.log });
    await unload(model, env.OLLAMA_URL);
    let judgeName = null;
    if (env.JUDGE_PROVIDER && answers) {
      const judgeModel = modelFromEnv({ ...env, MODEL_PROVIDER: env.JUDGE_PROVIDER, MODEL_NAME: env.JUDGE_MODEL });
      judgeName = judgeModel.name;
      await judgeAll({ records, judge: createJudge({ model: judgeModel }), textOf: async (id) => (await store.get(id, { ownerId: owner.id }))?.body ?? '', price: judgeModel.price, log: console.log });
      await unload(judgeModel, env.OLLAMA_URL);
    }
    const summary = summarize(records);
    await mkdir(`${here}runs`, { recursive: true });
    const file = `${here}runs/${startedAt.replace(/[:.]/g, '-')}-${model.name.replace(/[^\w.-]/g, '_')}.json`;
    await writeFile(file, JSON.stringify({ model: model.name, judge: judgeName, reranker: reranker.name, startedAt, summary, records }, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    console.log(`wrote ${file}`);
  } finally {
    await Promise.all([notesPool.end(), searchPool.end(), vectorsPool.end()]);
  }
}
