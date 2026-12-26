// Training data for a fine-tune (Chapter 45): the chat format MLX and PEFT read, a split that keeps
// related examples together, and the check that keeps an eval's own questions out of training.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// One training example in the chat format mlx_lm.lora reads (and Hugging Face's trainers): a JSON
// object with the messages a conversation holds, the last one the answer the model should learn.
export function chatExample(system, user, assistant) {
  return { messages: [{ role: 'system', content: system }, { role: 'user', content: user }, { role: 'assistant', content: assistant }] };
}

// The words of a text, for comparing texts: lowercase runs of letters and digits, an apostrophe inside
// a word dropped ("doesn't" is "doesnt").
export function words(text) {
  return text.toLowerCase().replace(/(\p{L})['’](\p{L})/gu, '$1$2').match(/[\p{L}\p{N}]+/gu) ?? [];
}

// The set of a text's word n-grams: every run of n consecutive words, joined by one space. A text of
// fewer than n words has one n-gram, all its words, so a short text can still match; an empty text
// has none. Throws a RangeError when n isn't a whole number, 1 or more.
//
// TODO (Step 2).
export function ngrams(text, n) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be a whole number, 1 or more');
  const w = words(text);
  if (w.length === 0) return new Set();
  if (w.length < n) return new Set([w.join(' ')]);
  const set = new Set();
  for (let i = 0; i + n <= w.length; i++) set.add(w.slice(i, i + n).join(' '));
  return set;
}

// Whether text shares a run of n words with one of the texts in `against` (the eval's questions): if
// it does, it's a near copy, and training on it would teach the model the eval's own question. When
// either text of a pair has fewer than n words, the pair is compared with n-grams as long as the
// shorter text, so "What is a tombstone?" (4 words) still catches "What is a tombstone in an
// LSM-tree?". A text with no words matches nothing. Returns the first text it matches, or null.
//
// TODO (Step 2).
export function contaminated(text, against, { n = 6 } = {}) {
  const mine = words(text).length;
  for (const other of against) {
    const size = Math.min(n, mine, words(other).length);
    if (size === 0) continue;
    const grams = ngrams(text, size);
    for (const gram of ngrams(other, size)) {
      if (grams.has(gram)) return other;
    }
  }
  return null;
}

// Splits items into train and valid by a group key, so every item of one group lands on the same
// side: pairs written from one chunk of the book are near copies of each other, and one in train with
// its sibling in valid would make validation loss look better than it is. A group goes to valid when
// the first 4 bytes of the SHA-256 of its key, read as an unsigned number and divided by 2^32, fall
// below validShare: the same key always lands on the same side, on every machine and run. Throws a
// RangeError when validShare isn't a number from 0 to 1.
//
// TODO (Step 2).
export function splitByGroup(items, { key, validShare = 0.05 }) {
  if (!(validShare >= 0 && validShare <= 1)) throw new RangeError('validShare must be from 0 to 1');
  const train = [];
  const valid = [];
  for (const item of items) {
    const h = createHash('sha256').update(String(key(item))).digest().readUInt32BE(0) / 2 ** 32;
    (h < validShare ? valid : train).push(item);
  }
  return { train, valid };
}

// Writes items as JSON lines, making the folder if it's missing.
export async function writeJsonl(file, items) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, items.map((item) => JSON.stringify(item)).join('\n') + (items.length ? '\n' : ''));
}
