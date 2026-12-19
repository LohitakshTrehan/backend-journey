import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speedOf } from './speed.mjs';

test('speedOf reports reading and writing speeds apart, from nanoseconds', () => {
  // A long prompt on a laptop CPU: 6,852 tokens read in 20.3 s, then 3 tokens written in 0.36 s.
  const s = speedOf({ prompt_eval_count: 6852, prompt_eval_duration: 20_341_811_000, eval_count: 3, eval_duration: 363_583_000, load_duration: 5_000_000_000, total_duration: 26_300_000_000 });
  assert.equal(s.promptTokens, 6852);
  assert.ok(Math.abs(s.promptPerSecond - 336.85) < 0.01, `read about 336.85 tokens a second, not ${s.promptPerSecond}`);
  assert.equal(s.outputTokens, 3);
  assert.ok(Math.abs(s.outputPerSecond - 8.25) < 0.01, `wrote about 8.25 tokens a second, not ${s.outputPerSecond}`);
  assert.equal(s.loadSeconds, 5);
  assert.equal(s.totalSeconds, 26.3);
});

test('a speed with no time measured is null, and missing counts are 0', () => {
  const cachedPrompt = speedOf({ prompt_eval_count: 12, prompt_eval_duration: 0, eval_count: 40, eval_duration: 2_000_000_000, total_duration: 2_100_000_000 });
  assert.equal(cachedPrompt.promptPerSecond, null, 'a prompt Ollama had cached took no time: no speed, rather than Infinity');
  assert.equal(cachedPrompt.outputPerSecond, 20);
  assert.equal(cachedPrompt.loadSeconds, 0, 'no load_duration means no load');
  const empty = speedOf({});
  assert.deepEqual(empty, { promptTokens: 0, promptPerSecond: null, outputTokens: 0, outputPerSecond: null, loadSeconds: 0, totalSeconds: 0 });
  assert.equal(speedOf({ prompt_eval_count: 10, prompt_eval_duration: 1e9, eval_count: 0, eval_duration: 1e9 }).outputPerSecond, 0, 'no tokens in a measured second is 0 a second, not unknown');
});
