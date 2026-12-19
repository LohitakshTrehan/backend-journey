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
  assert.equal(costMicros({ inputTokens: 10, cachedInputTokens: 10 }, lite), 1, 'without a cached price, cached tokens cost the input price');
});

test('a count that is negative, fractional or impossible is an error', () => {
  assert.throws(() => costMicros({ inputTokens: -1, outputTokens: 0 }, lite), RangeError);
  assert.throws(() => costMicros({ inputTokens: 1.5, outputTokens: 0 }, lite), RangeError);
  assert.throws(() => costMicros({ inputTokens: 10, outputTokens: 0, thinkingTokens: -2 }, lite), RangeError);
  assert.throws(() => costMicros({ inputTokens: 10, cachedInputTokens: 11 }, lite), RangeError, 'cached input is part of the input');
  assert.throws(() => costMicros({ inputTokens: 0, outputTokens: -5000 }, lite), RangeError, 'output too');
  assert.throws(() => costMicros({ inputTokens: 2000, cachedInputTokens: -1000, outputTokens: 0 }, cached), RangeError, 'cached input too');
});
