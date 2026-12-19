// Labeling answers by hand (Chapter 44): your grades are the ground truth the judge is checked against.
//
//   node evals/label.mjs evals/runs/<run>.json
//
// For each answer you haven't labeled yet, it shows the question, each source with its text, and the
// answer, and asks for faithfulness and relevance, y (yes), p (partly) or n (no), and whether the answer
// refused (y or n); s skips an answer, q quits. "No evidence" records aren't shown: the pipeline refused
// them, and claims nothing. Each label is appended to evals/labels.jsonl at once, with a hash of the
// answer it grades, so a new run's different answer to the same question needs a new label.
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

export const answerHash = (answer) => createHash('sha256').update(answer ?? '').digest('hex').slice(0, 12);

export async function readLabels(file) {
  try {
    return (await readFile(file, 'utf8')).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

const GRADE = { y: 'yes', p: 'partly', n: 'no' };
const YES_NO = { y: 'yes', n: 'no' };

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const runFile = process.argv[2];
  if (!runFile) {
    console.error('usage: node evals/label.mjs evals/runs/<run>.json');
    process.exit(2);
  }
  const labelsFile = fileURLToPath(new URL('./labels.jsonl', import.meta.url));
  const run = JSON.parse(await readFile(runFile, 'utf8'));
  const done = new Set((await readLabels(labelsFile)).map((l) => `${l.id}:${l.answerHash}`));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (prompt, allowed = GRADE) => {
    for (;;) {
      const key = (await rl.question(prompt)).trim().toLowerCase();
      if (allowed[key] || key === 's' || key === 'q') return key;
    }
  };
  let labeled = 0;
  try {
    for (const record of run.records) {
      if (record.answer === null) continue;
      const hash = answerHash(record.answer);
      if (done.has(`${record.id}:${hash}`)) continue;
      console.log(`\n${record.id}: ${record.question}\n`);
      for (const s of record.sources) console.log(`  [${s.n}] ${s.title}\n${s.text ?? '(text not in this run file: run it again)'}\n`);
      console.log(`Answer:\n${record.answer}\n`);
      const faithfulness = await ask('faithfulness (y/p/n, s to skip, q to quit): ');
      if (faithfulness === 'q') break;
      if (faithfulness === 's') continue;
      const relevance = await ask('relevance (y/p/n, s to skip, q to quit): ');
      if (relevance === 'q') break;
      if (relevance === 's') continue;
      const refused = await ask('refused (y/n, s to skip, q to quit): ', YES_NO);
      if (refused === 'q') break;
      if (refused === 's') continue;
      await appendFile(labelsFile, `${JSON.stringify({ id: record.id, answerHash: hash, faithfulness: GRADE[faithfulness], relevance: GRADE[relevance], refused: YES_NO[refused] })}\n`);
      labeled++;
    }
  } finally {
    rl.close();
  }
  console.log(`\n${labeled} labeled; they're in ${labelsFile}`);
}
