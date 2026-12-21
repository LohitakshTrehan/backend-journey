// Runs the eval set through Chapter 43's pipeline (Chapter 44): retrieval scored against the gold
// passages, an answer from one model, then, with a judge, a grade for each answer. Answers first, all of
// them, then grades, with each model unloaded when its part is done, so one model is loaded at a time.
//
//   DATABASE_URL=postgres://localhost/notes_dev SEARCH_DATABASE_URL=postgres://localhost/notes_search \
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors OWNER_EMAIL=corpus@example.com \
//   MODEL_PROVIDER=ollama MODEL_NAME=gemma4:e2b-it-q4_K_M JUDGE_PROVIDER=ollama JUDGE_MODEL=gemma4:e4b-it-q4_K_M node evals/run.mjs
//
// It writes evals/runs/<time>-<model>.json after every question, so a run that stops keeps what it
// did: the records, and their summary (report.mjs). LIMIT runs only the first questions, and EVERY=3
// every third; ANSWERS=0 scores retrieval only, with no chat-model call (unless RERANKER=llm), fast
// enough for every change; RAG_MIN_SCORE sets the evidence threshold, as for the server; CORPUS names
// the folders rag/ingest.mjs loaded (default ../book ../notes).
import { realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { selectEvidence, buildRagPrompt, checkCitations } from '../rag/answer.mjs';
import { collectText } from '../rag/collect.mjs';
import { costMicros } from '../ai/cost.mjs';
import { isRetryable } from '../ai/ask.mjs';
import { backoffDelay, pause } from '../backoff.mjs';
import { recallAtK, reciprocalRank, ndcgAtK } from './metrics.mjs';
import { summarize } from './report.mjs';

// Calls fn, and again after a retryable failure (a 429, a 5xx, a timeout: Chapter 41's isRetryable).
// Each wait is the provider's Retry-After (0 if it gave none) plus Chapter 28's backoff, spread over at
// least as long, as Chapter 41's openStream waits. Throws the last error.
export async function withRetries(fn, { retries = 2, baseMs = 1000, capMs = 30_000, random = Math.random, sleep = pause } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isRetryable(err)) throw err;
      const asked = err.retryAfterMs ?? 0;
      await sleep(asked + backoffDelay(attempt, { baseMs, capMs, random, atLeastMs: asked }));
    }
  }
}

const failure = (err) => `${err.code ?? err.name ?? 'error'}: ${err.message}`;

// The answers, one record a question. goldFor(id) is dataset.mjs's goldIndex entry for the question: a
// Map from each gold chunk's id to its passage's number in item.gold. A question that fails, even after
// retries, gets `error` and the run goes on; onRecord(record) is called after each question.
export async function answerAll({ items, goldFor, retrieve, reranker, model, ownerId, minScore = reranker.minScore, maxTokens = 500, answers = true, retry = {}, onRecord = () => {}, log = () => {} }) {
  const records = [];
  for (const item of items) {
    const started = performance.now();
    const record = { id: item.id, question: item.question, answerable: item.answerable, gold: [], ranked: [], bestScore: null, retrieval: null, sources: [], answer: null, noEvidence: false, citations: null, usage: null, rerankUsage: null, costMicros: 0, ms: 0, verdict: null, judgeCostMicros: 0, error: null };
    try {
      const passages = await retrieve({ ownerId, q: item.question });
      const ranked = passages.length ? await withRetries(() => reranker.rank(item.question, passages), retry) : [];
      if (ranked.usage) {
        record.rerankUsage = ranked.usage;
        record.costMicros += costMicros(ranked.usage, model.price);
      }
      const passageOf = goldFor(item.id);
      const ids = ranked.map((p) => p.noteId);
      // Scored by passage, not by chunk: each gold chunk is named after its passage, so a passage split
      // over two chunks counts once, found at the first rank where either appears.
      const named = ids.map((id) => (passageOf.has(id) ? `gold passage ${passageOf.get(id) + 1}` : id));
      const relevant = new Set(item.gold.map((_, n) => `gold passage ${n + 1}`));
      record.gold = [...passageOf.keys()];
      record.ranked = ids.slice(0, 10);
      record.bestScore = ranked[0]?.score ?? null;
      record.retrieval = { recallAt5: recallAtK(named, relevant, 5), rr: reciprocalRank(named, relevant), ndcgAt10: ndcgAtK(named, new Map([...relevant].map((p) => [p, 1])), 10) };
      const sources = selectEvidence(ranked, { minScore });
      record.sources = sources.map((s, i) => ({ n: i + 1, noteId: s.noteId, title: s.title, score: s.score, text: s.text }));
      record.noEvidence = sources.length === 0;
      if (sources.length && answers) {
        const { text, usage } = await withRetries(() => collectText(model, { ...buildRagPrompt(item.question, sources), maxTokens }), retry);
        record.answer = text.trim();
        record.citations = checkCitations(text, sources.length);
        record.usage = usage;
        record.costMicros += costMicros(usage, model.price);
      }
    } catch (err) {
      record.error = failure(err);
    }
    record.ms = Math.round(performance.now() - started);
    log(`${item.id} ${record.error ? `failed: ${record.error}` : record.noEvidence ? 'no evidence' : `answered in ${record.ms} ms`}, recall@5 ${record.retrieval?.recallAt5 ?? '-'}`);
    records.push(record);
    await onRecord(record);
  }
  return records;
}

// Grades every answer. A "no evidence" record needs no judge: the pipeline refused, and claims nothing.
// The judge sees the sources' text as the model saw it (textOf(noteId) is for records saved without
// it). A judge that fails, even after retries, leaves the verdict null and sets judgeError.
export async function judgeAll({ records, judge, textOf = async () => '', price = { input: 0, output: 0 }, retry = {}, onRecord = () => {}, log = () => {} }) {
  for (const record of records) {
    if (record.error || record.noEvidence || record.answer === null) continue;
    try {
      const sources = await Promise.all(record.sources.map(async (s) => ({ title: s.title, text: s.text ?? (await textOf(s.noteId)) })));
      const { verdict, usage } = await withRetries(() => judge.judge({ question: record.question, sources, answer: record.answer }), retry);
      record.verdict = verdict;
      record.judgeCostMicros = costMicros(usage, price);
    } catch (err) {
      record.judgeError = failure(err);
    }
    log(`${record.id} judged: ${record.verdict ? `${record.verdict.faithfulness}/${record.verdict.relevance}${record.verdict.refused === 'yes' ? ', refused' : ''}` : record.judgeError ?? 'unreadable'}`);
    await onRecord(record);
  }
  return records;
}

// Asks Ollama to unload a model now (keep_alive 0), so the next one has the memory to itself. Other
// providers need nothing.
export async function unload(model, url = 'http://localhost:11434') {
  if (model.provider !== 'ollama') return;
  await fetch(`${url}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: model.name, keep_alive: 0 }) });
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { default: pg } = await import('pg');
  const { createPgStore } = await import('../store-pg.mjs');
  const { embedderFromEnv } = await import('../models/embeddings.mjs');
  const { modelFromEnv } = await import('../models/index.mjs');
  const { createRetriever } = await import('../rag/retrieve.mjs');
  const { rerankerFromEnv } = await import('../rag/env.mjs');
  const { readCorpus, chunkDocuments } = await import('../rag/ingest.mjs');
  const { loadDataset, goldIndex } = await import('./dataset.mjs');
  const { createJudge } = await import('./judge.mjs');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const env = process.env;
  const notesPool = new pg.Pool({ connectionString: env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
  const searchPool = new pg.Pool({ connectionString: env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search' });
  const vectorsPool = new pg.Pool({ connectionString: env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors' });
  try {
    const { rows: [owner] } = await notesPool.query('SELECT id FROM users WHERE email = $1', [env.OWNER_EMAIL ?? 'corpus@example.com']);
    if (!owner) throw new Error('no such user: set OWNER_EMAIL');
    const store = createPgStore(notesPool);
    const mine = `${here}mine.jsonl`;
    let items = await loadDataset([`${here}dataset.jsonl`, mine], { optional: [mine] });
    if (env.EVERY) items = items.filter((_, i) => i % Number(env.EVERY) === 0);
    if (env.LIMIT) items = items.slice(0, Number(env.LIMIT));
    if (items.length === 0) throw new Error('no questions to run');
    const notes = chunkDocuments(await readCorpus((env.CORPUS ?? '../book ../notes').split(' ')), { ownerId: owner.id });
    const gold = goldIndex(items, notes);
    // Chunk ids come from each file's position, so an edited book can shift a gold phrase into another
    // chunk: check that each gold chunk as stored still holds its phrase.
    for (const item of items) {
      for (const [id, n] of gold.get(item.id)) {
        const note = await store.get(id, { ownerId: owner.id });
        if (!note?.body.includes(item.gold[n].contains)) throw new Error(`${item.id}: the stored chunk ${id} doesn't hold "${item.gold[n].contains}": run rag/ingest.mjs again on the same corpus`);
      }
    }
    const model = modelFromEnv(env);
    const reranker = rerankerFromEnv({ model, env });
    const embedder = embedderFromEnv(env);
    const retrieve = createRetriever({ searchPool, vectorsPool, embedder, store });
    const startedAt = new Date().toISOString();
    const answers = env.ANSWERS !== '0';
    let judgeName = null;
    const records = [];
    await mkdir(`${here}runs`, { recursive: true });
    const file = `${here}runs/${startedAt.replace(/[:.]/g, '-')}-${model.name.replace(/[^\w.-]/g, '_')}.json`;
    const save = () => writeFile(file, JSON.stringify({ model: model.name, judge: judgeName, reranker: reranker.name, startedAt, summary: summarize(records), records }, null, 2));
    await answerAll({
      items, goldFor: (id) => gold.get(id), retrieve, reranker, model, ownerId: owner.id, answers,
      minScore: env.RAG_MIN_SCORE ? Number(env.RAG_MIN_SCORE) : undefined,
      onRecord: (record) => { records.push(record); return save(); },
      log: console.log,
    });
    await unload(model, env.OLLAMA_URL);
    await unload({ provider: env.EMBED_PROVIDER ?? 'ollama', name: embedder.name }, env.OLLAMA_URL);
    if (env.JUDGE_PROVIDER && answers) {
      const judgeModel = modelFromEnv({ ...env, MODEL_PROVIDER: env.JUDGE_PROVIDER, MODEL_NAME: env.JUDGE_MODEL });
      judgeName = judgeModel.name;
      await judgeAll({ records, judge: createJudge({ model: judgeModel }), price: judgeModel.price, onRecord: save, log: console.log });
      await unload(judgeModel, env.OLLAMA_URL);
    }
    await save();
    console.log(JSON.stringify(summarize(records), null, 2));
    console.log(`wrote ${file}`);
  } finally {
    await Promise.all([notesPool.end(), searchPool.end(), vectorsPool.end()]);
  }
}
