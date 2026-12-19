import { test } from 'node:test';
import assert from 'node:assert/strict';
import { softmax, topK, topP, sample, seededRandom } from './sampling.mjs';

const close = (actual, expected, message) => {
  assert.equal(actual.length, expected.length, message);
  actual.forEach((x, i) => assert.ok(Math.abs(x - expected[i]) < 1e-4, `${message}: [${actual.map((v) => v.toFixed(4))}] should be [${expected}]`));
};
const ln = (probs) => probs.map(Math.log);

test('softmax turns logits into probabilities, and temperature sharpens or flattens them', () => {
  close(softmax([1, 2, 3]), [0.09, 0.2447, 0.6652], 'softmax of 1, 2, 3');
  close(softmax([1000, 1001]), [0.2689, 0.7311], 'huge logits must not overflow to NaN: subtract the largest first');
  close(softmax([1, 2], 0.5), [0.1192, 0.8808], 'temperature 0.5 divides the logits by 0.5: sharper');
  close(softmax([1, 3], 2), [0.2689, 0.7311], 'temperature 2 divides them by 2: flatter');
  close(softmax([0, -Infinity, 0]), [0.5, 0, 0.5], 'a logit of -Infinity has probability 0');
  assert.ok(Math.abs(softmax([0.3, -1.2, 4, 2.2]).reduce((x, y) => x + y, 0) - 1) < 1e-12, 'probabilities sum to 1');
  assert.throws(() => softmax([1, 2], 0), RangeError, 'temperature 0 is a division by zero: sample() handles it as argmax');
});

test('topK keeps the k largest logits, ties going to the lower index', () => {
  const logits = [1, 3, 2, 3];
  assert.deepEqual(topK(logits, 2), [-Infinity, 3, -Infinity, 3]);
  assert.deepEqual(topK([5, 5, 5], 2), [5, 5, -Infinity], 'ties go to the lower index');
  assert.deepEqual(topK(logits, 0), logits, 'k of 0 keeps everything');
  assert.deepEqual(topK(logits, 9), logits, 'k past the vocabulary keeps everything');
  assert.deepEqual(logits, [1, 3, 2, 3], 'the input is left alone');
});

test('topP keeps the smallest set of likeliest tokens that reaches p', () => {
  const logits = ln([0.2, 0.5, 0.3]);
  const kept = (out) => out.map((x, i) => (x === -Infinity ? null : i)).filter((i) => i !== null);
  assert.deepEqual(kept(topP(logits, 0.45)), [1], '0.5 alone reaches 0.45');
  assert.deepEqual(kept(topP(logits, 0.55)), [1, 2], '0.5 + 0.3 reaches 0.55');
  assert.deepEqual(kept(topP(logits, 0.85)), [0, 1, 2], 'all three are needed for 0.85');
  assert.deepEqual(kept(topP(logits, 0.01)), [1], 'the likeliest token is always kept');
  assert.deepEqual(kept(topP(logits, 1)), [0, 1, 2], 'p of 1 keeps everything');
  assert.deepEqual(kept(topP([0, 0, 0, 0], 0.5)), [0, 1], 'ties go to the lower index');
});

test('sample with temperature 0 is greedy: the argmax, whatever the random draw', () => {
  assert.equal(sample([1, 4, 2], { temperature: 0, random: () => 0.999 }), 1);
  assert.equal(sample([4, 1, 4], { temperature: 0, random: () => 0.999 }), 0, 'a tie goes to the first');
});

test('sample walks the tokens in order and takes the first whose running total passes the draw', () => {
  const logits = ln([0.1, 0.2, 0.7]);
  assert.equal(sample(logits, { random: () => 0.05 }), 0);
  assert.equal(sample(logits, { random: () => 0.25 }), 1, 'running totals 0.1, 0.3, 1.0');
  assert.equal(sample(logits, { random: () => 0.95 }), 2);
  assert.equal(sample(logits, { topK: 1, random: () => 0.05 }), 2, 'top-k of 1 leaves only the likeliest');
});

test('sample applies top-k and top-p before temperature, as llama.cpp does', () => {
  // At temperature 1, top-p 0.75 keeps tokens 0 and 1 (0.5 + 0.3). Temperature 3 then flattens those
  // two to about 0.54 and 0.46. Applied first, temperature 3 would flatten all three to 0.39, 0.33 and
  // 0.29, and top-p would keep all three, so a draw of 0.99 would pick token 2.
  const logits = ln([0.5, 0.3, 0.2]);
  assert.equal(sample(logits, { temperature: 3, topP: 0.75, random: () => 0.99 }), 1, 'token 2 was cut by top-p before temperature flattened the rest');
  assert.equal(sample(logits, { temperature: 3, topP: 0.75, random: () => 0.53 }), 0, 'after the cut, token 0 has about 0.54');
});

test('a seeded random source makes sampling repeatable, and draws follow the probabilities', () => {
  const logits = ln([0.1, 0.2, 0.7]);
  const draws = (seed, n) => {
    const random = seededRandom(seed);
    return Array.from({ length: n }, () => sample(logits, { random }));
  };
  assert.deepEqual(draws(7, 50), draws(7, 50), 'the same seed chooses the same tokens');
  assert.notDeepEqual(draws(7, 50), draws(8, 50), 'another seed chooses differently');
  const counts = [0, 0, 0];
  for (const i of draws(7, 20_000)) counts[i]++;
  [0.1, 0.2, 0.7].forEach((p, i) => assert.ok(Math.abs(counts[i] / 20_000 - p) < 0.015, `token ${i} came up ${counts[i]} times in 20,000: expected about ${p * 20_000}`));
});
