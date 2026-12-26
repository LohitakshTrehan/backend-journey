// Labeling answers by hand (Chapter 44): your grades are the ground truth the judge is checked against.
//
//   node evals/label.mjs evals/runs/<run>.json
//
// For each answer you haven't labeled yet, it shows the question, each source with its text, and the
// answer, and asks for faithfulness and relevance, y (yes), p (partly) or n (no), and whether the answer
// refused (y or n); s skips an answer, q or Ctrl+D quits. "No evidence" records aren't shown: the
// pipeline refused them, and claims nothing. Each label is appended to evals/labels.jsonl at once, with a
// hash of the answer it grades and one of the sources: other words, or the same words from other
// sources, need a new label.
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const shortHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
export const answerHash = (answer) => shortHash(answer ?? '');
// An answer is faithful or not to the sources it was given, in their order: [2] is the second.
export const sourcesHash = (sources) => shortHash(JSON.stringify((sources ?? []).map((s) => [s.title, s.text ?? null])));

// Whether a label is for this record's answer. A label with no sourcesHash, such as the ones Chapter 47
// makes from users' ratings, goes by the answer alone.
export const labelFits = (label, record) => label.id === record.id && label.answerHash === answerHash(record.answer)
  && (label.sourcesHash === undefined || label.sourcesHash === sourcesHash(record.sources));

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
  const done = await readLabels(labelsFile);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl+D closes the input, and a question waiting then never gets an answer: it counts as q.
  let ended = false;
  const end = new Promise((resolve) => rl.once('close', () => {
    ended = true;
    resolve('q');
  }));
  const ask = async (prompt, allowed = GRADE) => {
    while (!ended) {
      const key = (await Promise.race([rl.question(prompt), end])).trim().toLowerCase();
      if (Object.hasOwn(allowed, key) || key === 's' || key === 'q') return key;
    }
    return 'q';
  };
  let labeled = 0;
  try {
    for (const record of run.records) {
      if (record.answer === null) continue;
      if (done.some((label) => labelFits(label, record))) continue;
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
      await appendFile(labelsFile, `${JSON.stringify({ id: record.id, answerHash: answerHash(record.answer), sourcesHash: sourcesHash(record.sources), faithfulness: GRADE[faithfulness], relevance: GRADE[relevance], refused: YES_NO[refused] })}\n`);
      labeled++;
    }
  } finally {
    rl.close();
  }
  console.log(`\n${labeled} labeled; they're in ${labelsFile}`);
}
