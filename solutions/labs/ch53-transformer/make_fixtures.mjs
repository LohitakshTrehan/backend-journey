// Writes fixtures/chapter40.json from Chapter 40's reference bpe.mjs and sampling.mjs (reference
// branch only: on main, Chapter 40's files are the learner's). Run from this folder:
//   node make_fixtures.mjs
import { writeFileSync } from 'node:fs';
import { train, encode, decode } from '../ch40-llm/bpe.mjs';
import { sample, seededRandom } from '../ch40-llm/sampling.mjs';

const text = [
  'A tokenizer turns text into numbers, and a model turns numbers into the next number.',
  'The tokenizer learns merges: pairs of tokens that often sit side by side become one new token.',
  "It's the merges, learned in order, that decide how a word is cut: tokenizer, tokenizers, token.",
  'Numbers come in runs of up to three digits: 2026, 100000, 3.14159 and 1,234,567.',
  'Punctuation sticks together!!! Like this... or (this), [that] and {those}; "quoted" text.',
  'Other scripts: naïve café, Grüße, नमस्ते दुनिया, สวัสดีครับ, 日本語のテキスト, and an emoji 🙂🙂.',
  'Tabs\tand  double  spaces,\nnew lines\n\nand trailing spaces   \n',
].join('\n').repeat(3);

const merges = train(text, { vocabSize: 400 });
const probes = [
  'tokenizer tokenizers tokens',
  'naïve café 🙂 नमस्ते 日本',
  '  leading spaces and 12345678 digits!!!',
  'An unseen word: Zyzzyva.',
  text,
];
const encoded = probes.map((s) => encode(s, merges));
const decoded = encoded.map((ids) => decode(ids, merges));

const randoms = {};
for (const seed of [0, 1, 42, 4294967295]) {
  const r = seededRandom(seed);
  randoms[seed] = Array.from({ length: 8 }, () => r());
}

const rng = seededRandom(7);
const logits = Array.from({ length: 50 }, () => (rng() - 0.5) * 8);
logits[3] = logits[11]; // a tie
const settings = [
  { temperature: 0 },
  { temperature: 1 },
  { temperature: 0.7, topK: 5 },
  { temperature: 1.3, topP: 0.9 },
  { temperature: 1, topK: 10, topP: 0.5 },
];
const draws = settings.map((s) => {
  const random = seededRandom(123);
  return { settings: s, choices: Array.from({ length: 40 }, () => sample(logits, { ...s, random })) };
});

writeFileSync('fixtures/chapter40.json', JSON.stringify({ text, vocabSize: 400, merges, probes, encoded, decoded, randoms, logits, draws }, null, 1));
console.log(`${merges.length} merges, ${encoded.at(-1).length} tokens for the text of ${text.length} characters`);
