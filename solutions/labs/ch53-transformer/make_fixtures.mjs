// Writes fixtures/chapter40.json from Chapter 40's reference bpe.mjs and sampling.mjs (reference
// branch only: on main, Chapter 40's files are the learner's). Run from this folder:
//   node make_fixtures.mjs
import { writeFileSync } from 'node:fs';
import { splitWords, train, encode, decode } from '../ch40-llm/bpe.mjs';
import { softmax, argmax, topK, topP, sample, seededRandom } from '../ch40-llm/sampling.mjs';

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


// Cases the first fixture missed (found by the batch 11 review).
const small = { text: 'the cat sat on the mat. abcdefghij', vocabSize: 1000 };
small.merges = train(small.text, { vocabSize: small.vocabSize }); // stops once no pair occurs twice
// JavaScript's \s and Python's differ: \x1c to \x1f and \x85 are whitespace only to Python, \ufeff only
// to JavaScript. A BOM inside the text is fine; a leading one is dropped by TextDecoder (see ERRATA).
const spaces = ['x\x1cy \x1dz\x1e\x1fw', 'one\x85two  three', 'a\ufeffb \u2003 c\u3000d', 'tab\t\tand\u00a0nbsp\r\n end  ',
  'a \ufeffb', 'x \x85y', 'p\x85\x85q', 'hi!\ufeff yo', 'hi!\x85 yo',
  // A text that starts with U+FEFF: Chapter 40's decode keeps it (TextDecoder's ignoreBOM).
  '\ufeffa byte order mark first', '\ufeff\ufeffx'];
const spaceSplits = spaces.map(splitWords);
const spaceEncoded = spaces.map((t) => encode(t, merges));
const spaceDecoded = spaceEncoded.map((ids) => decode(ids, merges));
const cut = [[195], [195, 65], [240, 159, 153], [226, 130], [65, 255, 66], [240, 159, 153, 130, 240]];
const cutDecoded = cut.map((ids) => decode(ids, merges));
const vocabErrors = [100, 255, 256.5].map((v) => { try { train('abc', { vocabSize: v }); return 'ok'; } catch (e) { return e.name; } });
const nul = (xs) => xs.map((x) => (x === -Infinity ? null : x));
const tied = [1, 3, 3, 2, 3, -1, 3];
const topKs = [1, 2, 3, 4, 7].map((k) => ({ k, out: nul(topK(tied, k)) }));
const topPs = [0.1, 0.3, 0.5, 0.9, 0.999999].map((p) => ({ p, out: nul(topP(tied, p)) }));
const argmaxes = [[1, 5, 5, 2], [-Infinity, -2, -2], [0, 0, 0]].map((xs) => ({ logits: nul(xs), out: argmax(xs) }));
const softmaxes = [[[1000, 1001, 999], 1], [[-1000, -1001, -999], 0.5], [[0, 0, 0, 0], 2]].map(([xs, t]) => ({ logits: xs, temperature: t, probs: softmax(xs, t) }));
// k then p: here top-3 first makes token 0's share pass 0.45 alone; p first would keep two tokens.
const ordered = [0.4, 0.3, 0.1, 0.1, 0.05, 0.05].map(Math.log);
const orderedDraws = (() => { const random = seededRandom(5); return Array.from({ length: 40 }, () => sample(ordered, { temperature: 1, topK: 3, topP: 0.45, random })); })();
// Exact boundaries: a running total that lands on p, tokens of probability 0 that a total just
// under p would reach, and a draw equal to a running total.
const edges = {
  tieTopP: nul(topP([0, 0], 0.5)),
  zeroLogits: [0, 0, 0, 0, 0, 0, 0, -1000],
  zeroP: 0.9999999999999999,
  zeroTopP: nul(topP([0, 0, 0, 0, 0, 0, 0, -1000], 0.9999999999999999)),
  drawAtTotal: sample([0, 0], { temperature: 1, random: () => 0.5 }),
};
// The fallback after the loop: a draw past the running total, which rounding can leave just under 1.
let fallback = null;
const search = seededRandom(9);
for (let tries = 0; tries < 100000 && !fallback; tries++) {
  const xs = Array.from({ length: 7 }, () => (search() - 0.5) * 6);
  const probs = softmax(xs, 1);
  let total = 0;
  for (const q of probs) total += q;
  if (total < 1 - 2 ** -53) {
    const choice = sample(xs, { temperature: 1, random: () => 1 - 2 ** -53 });
    if (choice !== argmax(xs)) fallback = { logits: xs, choice };
  }
}
writeFileSync('fixtures/chapter40.json', JSON.stringify({ text, vocabSize: 400, merges, probes, encoded, decoded, randoms, logits, draws, small, spaces, spaceSplits, spaceEncoded, spaceDecoded, cut, cutDecoded, vocabErrors, tied: nul(tied), topKs, topPs, argmaxes, softmaxes, ordered, orderedDraws, fallback, edges }, null, 1));
console.log(`${merges.length} merges, ${encoded.at(-1).length} tokens for the text of ${text.length} characters; small: ${small.merges.length} merges; fallback ${fallback ? 'found' : 'not found'}`);
