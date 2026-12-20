// The form task's data (Chapter 45): synthetic notes, labeled by a teacher model for training
// (distillation), and a test set scored against each note's true answer.
//
//   MODEL_PROVIDER=ollama MODEL_NAME=gemma4:e4b-it-q4_K_M node finetune/make-form.mjs
//
// It writes, in finetune/data/form/: labels.jsonl (the teacher's replies, as it goes, so a run that
// stops picks up where it left off), train.jsonl and valid.jsonl (the chat format mlx_lm.lora reads),
// test-notes.jsonl (notes and their truth: not test.jsonl, which mlx_lm.lora would read too, and
// refuse with --mask-prompt), and check.jsonl (20 of the teacher's labels to check by hand).
// TRAIN sets how many training notes (default 500), CONCURRENCY how many to label at once.
import { existsSync, realpathSync } from 'node:fs';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeNotes } from './synth.mjs';
import { FORM_SYSTEM, formPrompt, formUser, validateNote, scoreNote } from './form.mjs';
import { chatExample, writeJsonl } from './data.mjs';

// The object in a teacher's reply, read leniently (a fence or a sentence around it is fine here: the
// teacher's label is rewritten as plain JSON for training), or null if it has none or it's invalid.
export function readLabel(reply) {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start === -1 || end < start) return null;
  try {
    const value = JSON.parse(reply.slice(start, end + 1));
    return validateNote(value).length === 0 ? { title: value.title.trim(), tags: value.tags, dates: value.dates } : null;
  } catch {
    return null;
  }
}

// Notes from a seed whose text no earlier set has: a test note the model was trained on would score
// what it remembers, not what it learned. seen collects every text taken so far.
function distinctNotes({ seed, count, prefix, seen }) {
  const notes = [];
  for (const note of makeNotes({ seed, count: count * 4, prefix })) {
    if (seen.has(note.text)) continue;
    seen.add(note.text);
    notes.push(note);
    if (notes.length === count) return notes;
  }
  throw new Error(`seed ${seed} gave fewer than ${count} new notes`);
}

// The three sets: no note's text is in two of them, or twice in one.
export function formSets({ train = 500 } = {}) {
  const seen = new Set();
  return {
    train: distinctNotes({ seed: 4501, count: train, prefix: 't', seen }),
    valid: distinctNotes({ seed: 4502, count: 50, prefix: 'v', seen }),
    test: distinctNotes({ seed: 4503, count: 100, prefix: 'x', seen }),
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { modelFor } = await import('./model.mjs');
  const { collectText } = await import('../rag/collect.mjs');
  const { withRetries } = await import('../evals/run.mjs');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const out = path.join(here, 'data', 'form');
  await mkdir(out, { recursive: true });
  const labelsFile = path.join(out, 'labels.jsonl');
  const sets = formSets({ train: Number(process.env.TRAIN ?? 500) });
  const labeled = new Map();
  if (existsSync(labelsFile)) {
    for (const line of (await readFile(labelsFile, 'utf8')).split('\n').filter(Boolean)) {
      const l = JSON.parse(line);
      if (!l.error) labeled.set(l.id, l);
    }
  }
  const model = modelFor();
  const todo = [...sets.train, ...sets.valid].filter((n) => !labeled.has(n.id));
  console.log(todo.length ? `${todo.length} notes for ${model.name} to label` : `every note is labeled already, in ${path.relative(process.cwd(), labelsFile)}`);
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < todo.length) {
      const note = todo[next++];
      const line = { id: note.id };
      try {
        const { text, usage } = await withRetries(() => collectText(model, { ...formPrompt(note), maxTokens: 200 }));
        Object.assign(line, { reply: text, usage });
        labeled.set(note.id, line);
      } catch (err) {
        line.error = `${err.code ?? err.name}: ${err.message}`;
      }
      await appendFile(labelsFile, JSON.stringify(line) + '\n');
      if (++finished % 25 === 0) console.log(`${finished}/${todo.length} labeled`);
    }
  };
  await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY ?? 1) }, worker));

  // Only labels that pass validateNote become training examples, rewritten as plain JSON.
  const counts = { kept: 0, invalid: 0, exact: 0 };
  const examples = (notes) => notes.flatMap((note) => {
    const label = labeled.has(note.id) ? readLabel(labeled.get(note.id).reply) : null;
    if (!label) {
      counts.invalid++;
      return [];
    }
    counts.kept++;
    // The truth is known only because these notes are made up: with real notes, check by hand.
    if (scoreNote(JSON.stringify(label), note.truth).exact) counts.exact++;
    return [{ note, label, example: chatExample(FORM_SYSTEM, formUser(note), JSON.stringify(label)) }];
  });
  const train = examples(sets.train);
  const valid = examples(sets.valid);
  await writeJsonl(path.join(out, 'train.jsonl'), train.map((e) => e.example));
  await writeJsonl(path.join(out, 'valid.jsonl'), valid.map((e) => e.example));
  await writeJsonl(path.join(out, 'test-notes.jsonl'), sets.test);
  await writeJsonl(path.join(out, 'check.jsonl'), train.slice(0, 20).map((e) => ({ id: e.note.id, today: e.note.today, text: e.note.text, label: e.label })));
  console.log(`${counts.kept} labels kept (${train.length} to train, ${valid.length} to validate), ${counts.invalid} invalid or missing; ${counts.exact} of the kept match the notes' truth exactly`);
}
