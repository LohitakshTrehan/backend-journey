// Users' thumbs as Chapter 44's labels (Chapter 47), so the judge is checked on real traffic:
//
//   DATABASE_URL=postgres://localhost/notes_dev JUDGE_PROVIDER=ollama JUDGE_MODEL=gemma4:e4b-it-q4_K_M node ship/export-feedback.mjs
//
// It writes evals/runs/feedback-<time>.json (the rated answers, as run records), appends their labels
// to evals/labels.jsonl (skipping any already there), and, with JUDGE_PROVIDER, has the judge grade the
// answers in the file. Then: node evals/calibrate.mjs evals/runs/feedback-<time>.json. Keep the judge
// local: these are your users' questions and notes.
import { mkdir, writeFile, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { exportFeedback } from './feedback.mjs';
import { readLabels } from '../evals/label.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
try {
  const { records, labels } = await exportFeedback(pool);
  const labelsFile = `${here}../evals/labels.jsonl`;
  const have = new Set((await readLabels(labelsFile)).map((l) => `${l.id}:${l.answerHash}`));
  const fresh = labels.filter((l) => !have.has(`${l.id}:${l.answerHash}`));
  if (fresh.length) await appendFile(labelsFile, fresh.map((l) => JSON.stringify(l)).join('\n') + '\n');
  if (process.env.JUDGE_PROVIDER) {
    const { modelFromEnv } = await import('../models/index.mjs');
    const { createJudge } = await import('../evals/judge.mjs');
    const { judgeAll } = await import('../evals/run.mjs');
    const judgeModel = modelFromEnv({ ...process.env, MODEL_PROVIDER: process.env.JUDGE_PROVIDER, MODEL_NAME: process.env.JUDGE_MODEL });
    // The log keeps which notes were sources, not their text: the judge reads each note as it is now.
    const { createPgStore } = await import('../store-pg.mjs');
    const store = createPgStore(pool);
    const textOf = async (noteId) => (await store.get(noteId, { allOwners: true }))?.body ?? '';
    await judgeAll({ records, judge: createJudge({ model: judgeModel }), textOf, price: judgeModel.price, log: console.log });
  }
  await mkdir(`${here}../evals/runs`, { recursive: true });
  const file = `${here}../evals/runs/feedback-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  await writeFile(file, JSON.stringify({ model: 'feedback', judge: process.env.JUDGE_MODEL ?? null, records }, null, 2));
  console.log(`${records.length} rated answers in ${file}; ${fresh.length} new labels in evals/labels.jsonl`);
} finally {
  await pool.end();
}
