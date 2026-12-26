import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costMicros } from './cost.mjs';

// Prices in micro-dollars per million tokens: $0.10 in and $0.40 out, like Gemini 2.5 Flash-Lite in
// December 2026; and a made-up model with a cheap price for cached input.
const lite = { input: 100_000, output: 400_000 };
const cached = { input: 300_000, cachedInput: 30_000, output: 2_500_000 };

test('a call costs its input and output tokens at their prices, in whole micro-dollars', () => {
  assert.equal(costMicros({ inputTokens: 1_000_000, outputTokens: 1_000_000 }, lite), 500_000, 'a million of each is $0.10 + $0.40');
  assert.equal(costMicros({ inputTokens: 1234, outputTokens: 567 }, lite), 351, '123.4 + 226.8 = 350.2 micro-dollars, rounded up');
  assert.equal(costMicros({ inputTokens: 0, outputTokens: 0 }, lite), 0);
  assert.ok(Number.isInteger(costMicros({ inputTokens: 7, outputTokens: 3 }, lite)), 'money stays in whole units');
  assert.equal(costMicros({ inputTokens: 510, outputTokens: 0 }, lite), 51, '510 tokens at 0.1 micro-dollars each are exactly 51: round once, at the end');
});

test('thinking tokens are billed as output', () => {
  // The bat-and-ball question: 5 tokens of answer, 319 of thinking.
  assert.equal(costMicros({ inputTokens: 100, outputTokens: 5, thinkingTokens: 319 }, lite), 140, '10 + 324 × 0.4 = 139.6, rounded up');
});

test('cached input tokens are part of the input, at their own price, and the total is rounded once', () => {
  assert.equal(costMicros({ inputTokens: 10_000, cachedInputTokens: 8_000, outputTokens: 200 }, cached), 1340, '2,000 × 0.3 + 8,000 × 0.03 + 200 × 2.5');
  assert.equal(costMicros({ inputTokens: 1, outputTokens: 1 }, lite), 1, '0.1 + 0.4 = 0.5, rounded up once: rounding each part up would charge 2');
  assert.equal(costMicros({ inputTokens: 2, outputTokens: 7 }, lite), 3, '0.2 + 2.8 is exactly 3 in whole units; 2 × 0.1 + 7 × 0.4 in floating point is 3.0000000000000004, which rounds up to 4');
  assert.equal(costMicros({ inputTokens: 10, cachedInputTokens: 10, outputTokens: 0 }, { input: 100_000, cachedInput: 0, output: 0 }), 0, 'a cached price of 0 is free, not missing');
  assert.equal(costMicros({ inputTokens: 1000, cachedInputTokens: 1000 }, lite), 100, 'without a cached price, cached tokens cost the input price');
  assert.equal(costMicros({ inputTokens: 2, cachedInputTokens: 1, outputTokens: 0 }, cached), 1, '0.3 + 0.03 = 0.33, rounded up once: the cached part is not rounded on its own');
  assert.equal(costMicros({ inputTokens: 38_488, cachedInputTokens: 9824, outputTokens: 1561 }, { input: 150_000, cachedInput: 75_000, output: 600_000 }), 5973, 'exactly 5,973 in whole units; dividing each part by a million first adds up to 5973.000000000001');
});

test('a count that is negative, fractional or impossible is an error', () => {
  assert.throws(() => costMicros({ inputTokens: -1, outputTokens: 0 }, lite), RangeError);
  assert.throws(() => costMicros({ inputTokens: 1.5, outputTokens: 0 }, lite), RangeError);
  assert.throws(() => costMicros({ inputTokens: 10, outputTokens: 0, thinkingTokens: -2 }, lite), RangeError);
  for (const name of ['cachedInputTokens', 'outputTokens', 'thinkingTokens']) assert.throws(() => costMicros({ inputTokens: 10, [name]: 0.5 }, lite), RangeError, `a fraction in ${name}`);
  assert.throws(() => costMicros({ inputTokens: NaN }, lite), RangeError, 'NaN is not a count: a bill of NaN would hide the bug');
  assert.throws(() => costMicros({ inputTokens: 10, cachedInputTokens: 11 }, lite), RangeError, 'cached input is part of the input');
  assert.throws(() => costMicros({ inputTokens: 0, outputTokens: -5000 }, lite), RangeError, 'output too');
  assert.throws(() => costMicros({ inputTokens: 2000, cachedInputTokens: -1000, outputTokens: 0 }, cached), RangeError, 'cached input too');
});
