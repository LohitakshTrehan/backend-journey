// Compares the re-rankers on your corpus (Chapter 43), then answers from the evidence. One question a
// line in the file (rag/questions.txt by default). For each: hybrid search's 20 candidates, then the top
// 3 in the search's own order, by the cross-encoder and by the chat model as re-ranker, with the time
// each took; with ANSWER=1, the answer from the cross-encoder's evidence, with its citations checked.
//
//   DATABASE_URL=postgres://localhost/notes_dev SEARCH_DATABASE_URL=postgres://localhost/notes_search \
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/notes_vectors OWNER_EMAIL=corpus@example.com \
//   MODEL_PROVIDER=ollama MODEL_NAME=gemma4:e2b-it-q4_K_M ANSWER=1 node rag/compare.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { embedderFromEnv } from '../models/embeddings.mjs';
import { modelFromEnv } from '../models/index.mjs';
import { createRetriever } from './retrieve.mjs';
import { createCrossEncoder, createLlmReranker, noReranker } from './rerank.mjs';
import { selectEvidence, buildRagPrompt, checkCitations } from './answer.mjs';
import { collectText } from './collect.mjs';

const file = process.argv[2] ?? fileURLToPath(new URL('./questions.txt', import.meta.url));
const questions = (await readFile(file, 'utf8')).split('\n').map((q) => q.trim()).filter(Boolean);
const notesPool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
const searchPool = new pg.Pool({ connectionString: process.env.SEARCH_DATABASE_URL ?? 'postgres://localhost/notes_search' });
const vectorsPool = new pg.Pool({ connectionString: process.env.VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/notes_vectors' });
const model = modelFromEnv();
const crossEncoder = createCrossEncoder();
const rerankers = [['Hybrid search', noReranker()], ['Cross-encoder', crossEncoder], ['Model as re-ranker', createLlmReranker({ model })]];
const ms = (start) => Math.round(performance.now() - start);
// "42 · Embeddings and vector search: ... › Lab › Step 3" becomes "42 · Embeddings and vector search › Step 3".
const short = (title) => {
  const parts = title.split(' › ');
  return parts.length > 1 ? `${parts[0].split(':')[0]} › ${parts.at(-1)}` : parts[0];
};

try {
  const { rows: [owner] } = await notesPool.query('SELECT id FROM users WHERE email = $1', [process.env.OWNER_EMAIL ?? 'corpus@example.com']);
  if (!owner) throw new Error('no such user: set OWNER_EMAIL');
  const retrieve = createRetriever({ searchPool, vectorsPool, embedder: embedderFromEnv(), store: createPgStore(notesPool) });
  let started = performance.now();
  await crossEncoder.load();
  console.log(`The cross-encoder loaded in ${ms(started)} ms.\n`);
  const summary = [];
  for (const question of questions) {
    started = performance.now();
    const passages = await retrieve({ ownerId: owner.id, q: question });
    const times = [`retrieval ${ms(started)} ms`];
    const columns = [];
    let cross = [];
    for (const [label, reranker] of rerankers) {
      started = performance.now();
      const ranked = passages.length ? await reranker.rank(question, passages) : [];
      times.push(`${label.toLowerCase()} ${ms(started)} ms`);
      columns.push(ranked.slice(0, 3).map((p) => (reranker === crossEncoder ? `${short(p.title)} (${p.score.toFixed(2)})` : short(p.title))));
      if (reranker === crossEncoder) cross = ranked;
    }
    console.log(`### ${question}\n\n| Rank | ${rerankers.map(([label]) => label).join(' | ')} |\n| --- | --- | --- | --- |`);
    for (let i = 0; i < 3; i++) console.log(`| ${i + 1} | ${columns.map((c) => c[i] ?? '').join(' | ')} |`);
    console.log(`\nTimes: ${times.join(', ')}.\n`);
    const sources = selectEvidence(cross, { minScore: crossEncoder.minScore });
    summary.push(`| ${question} | ${cross[0]?.score.toFixed(3) ?? 'none'} | ${sources.length} |`);
    if (process.env.ANSWER === '1' && sources.length) {
      started = performance.now();
      const { text, usage } = await collectText(model, { ...buildRagPrompt(question, sources), maxTokens: 500 });
      const check = checkCitations(text, sources.length);
      console.log(`Answer (${ms(started)} ms, ${usage.inputTokens} tokens in, ${usage.outputTokens} out):\n\n> ${text.trim().replace(/\n+/g, '\n> ')}\n\nCited ${JSON.stringify(check.cited)} of ${sources.length}; numbers that name no source: ${JSON.stringify(check.invalid)}.\n`);
    }
  }
  console.log(`| Question | Best cross-encoder score | Sources at minScore ${crossEncoder.minScore} |\n| --- | --- | --- |\n${summary.join('\n')}`);
} finally {
  await Promise.all([notesPool.end(), searchPool.end(), vectorsPool.end()]);
}
