// The eval set (Chapter 44): one JSON object a line, in evals/dataset.jsonl (the book's) and
// evals/mine.jsonl (yours):
//
//   { "id": "q01", "question": "...", "answerable": true,
//     "gold": [{ "source": "book/part-1-behind-the-api/02-networking.md", "contains": "a phrase from the passage" }],
//     "reference": "a short correct answer" }
//
// A gold passage is named by its file and a phrase it contains, not by a chunk id, so it still points at
// the right chunks after the chunking changes. An off-topic question has "answerable": false and no gold.
import { readFile } from 'node:fs/promises';

// Reads the items of every file, in order. A missing file is an error, unless it's one of `optional`
// (mine.jsonl, until you write it).
export async function loadDataset(files, { optional = [] } = {}) {
  const items = [];
  const ids = new Set();
  for (const file of files) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT' && optional.includes(file)) continue;
      throw err;
    }
    for (const [i, line] of text.split('\n').entries()) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      const where = `${file}:${i + 1}`;
      if (typeof item.id !== 'string' || ids.has(item.id)) throw new Error(`${where}: each item needs an id of its own`);
      if (typeof item.question !== 'string' || !item.question.trim()) throw new Error(`${where}: no question`);
      if (typeof item.answerable !== 'boolean') throw new Error(`${where}: answerable must be true or false`);
      if (!Array.isArray(item.gold) || (item.answerable && item.gold.length === 0)) throw new Error(`${where}: an answerable question needs gold passages`);
      ids.add(item.id);
      items.push(item);
    }
  }
  return items;
}

// For each item, a Map from the id of each chunk that holds one of its gold phrases to that passage's
// number in item.gold. notes are rag/ingest.mjs's chunkDocuments of the same corpus, for the same owner, as the app holds. A
// passage can land in two chunks (the chunker's overlap, or a phrase the file says twice): finding
// either counts as finding it. Throws when a phrase is found nowhere (the dataset and the corpus have
// drifted apart) or when two passages of one item share a chunk (name them as one passage).
export function goldIndex(items, notes) {
  const index = new Map();
  for (const item of items) {
    const passageOf = new Map();
    for (const [n, { source, contains }] of item.gold.entries()) {
      const hits = notes.filter((note) => note.source === source && note.body.includes(contains));
      if (hits.length === 0) throw new Error(`${item.id}: no chunk of ${source} contains "${contains}"`);
      for (const note of hits) {
        if (passageOf.has(note.id) && passageOf.get(note.id) !== n) throw new Error(`${item.id}: gold passages ${passageOf.get(note.id) + 1} and ${n + 1} are both in chunk ${note.id}: name them as one passage`);
        passageOf.set(note.id, n);
      }
    }
    index.set(item.id, passageOf);
  }
  return index;
}
