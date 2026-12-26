import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { cacheTokens, kvBytesPerToken, passMs, H100, LLAMA_8B } from './gpu.mjs';
import { serveFixed } from './fixed.mjs';
import { createCache, blockKey } from './cache.mjs';
import { serve } from './server.mjs';
import { plan, usersPerGpu } from './plan.mjs';
import { check } from './check.mjs';
import { makeRequests, seededRandom, summarize } from './workload.mjs';

// A loop that never ends would hang the tests for good, because it never gives their thread back. So
// another thread watches: when a test takes 10 seconds, it names the test and ends the run.
const watcher = new Worker(`
  const { parentPort } = require('node:worker_threads');
  let timer;
  parentPort.on('message', (name) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      require('node:fs').writeSync(2, '\\n"' + name + '" is still running after 10 seconds: a loop in your code never ends.\\n\\n');
      process.kill(process.pid, 'SIGKILL');
    }, 10_000);
  });
`, { eval: true });
watcher.unref();
beforeEach((t) => watcher.postMessage(t.name));

// A toy GPU and model, so every time below can be worked out by hand. Reading the weights takes 10 ms.
// Each token's arithmetic takes 1 ms, so arithmetic is what a pass waits for once it has more than 10
// tokens. Reading one cached token takes 0.01 ms.
const gpu = { name: 'toy GPU', bytes: 2_000_000, bytesPerSecond: 100_000_000, opsPerSecond: 1_000_000 };
const model = { name: 'toy model', weights: 500, weightBytes: 1_000_000, layers: 5, kvHeads: 5, headDim: 10, valueBytes: 2 };
const toy = { gpu, model };

const words = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const request = (id, prompt, output, arriveMs = 0) => ({
  id, arriveMs, prompt: Array.isArray(prompt) ? prompt : words(prompt, 1000 * (id + 1)), output: words(output, 500_000 + 1000 * id),
});
const close = (actual, expected, message) => {
  assert.equal(actual.length, expected.length, `${message}: ${actual.length} times, not ${expected.length}`);
  actual.forEach((t, i) => assert.ok(Math.abs(t - expected[i]) < 1e-6, `${message}: token ${i + 1} at ${t} ms, not ${expected[i]} ms`));
};
const times = (result, id) => result.served.find((r) => r.id === id).tokenMs;
// A small load in a small cache: each pass's tokens and requests, as '11/2 1/1', and the times paused.
const passesOf = (requests, blocks, blockTokens, options = {}) => {
  const { passes, paused } = serve(requests, { ...toy, maxRunning: 8, ...options, cache: createCache({ blocks, blockTokens }) });
  return [passes.map((p) => `${p.tokens}/${p.running}`).join(' '), paused];
};

// Step 1

test('the cache for one token: a key and a value, for every key-value head of every layer', () => {
  assert.equal(kvBytesPerToken(model), 1000);
  assert.equal(kvBytesPerToken(LLAMA_8B), 131_072, 'Llama 3.1 8B: 128 KiB');
  assert.equal(kvBytesPerToken({ ...LLAMA_8B, valueBytes: 1 }), 65_536, 'one byte a value halves it');
});

test('how many tokens of cache fit beside the weights', () => {
  assert.equal(cacheTokens(gpu, model), 800, '90% of 2 MB, less 1 MB of weights, at 1,000 bytes a token');
  assert.equal(cacheTokens(gpu, model, { use: 1 }), 1000);
  assert.equal(cacheTokens({ ...gpu, bytes: 2_000_900 }, model, { use: 1 }), 1000, 'rounded down: part of a token is no use');
  assert.equal(cacheTokens(H100, LLAMA_8B), 426_788);
  assert.throws(() => cacheTokens({ ...gpu, bytes: 1_000_000 }, model), RangeError, "the weights alone don't fit");
});

test('a pass reads the cache, and the weights once, however many tokens it works on', () => {
  const ms = (tokens, cached) => Number(passMs(gpu, model, { tokens, cached }).toFixed(6));
  assert.equal(ms(1, 0), 10, 'one token: 10 ms, all of it reading the weights');
  assert.equal(ms(10, 0), 10, 'ten tokens cost what one does');
  assert.equal(ms(30, 0), 30, 'thirty tokens: now the arithmetic takes longer than the reading');
  assert.equal(ms(1, 500), 15, 'and reading 500 tokens of cache adds 5 ms');
  assert.equal(ms(30, 500), 35);
});

// Step 2

test('one at a time: the second question waits for the whole of the first answer', () => {
  const result = serveFixed([request(0, 20, 3), request(1, 5, 2)], { ...toy, size: 1 });
  // Request 0: its prompt is 20 tokens, so 20 ms; then 10 ms and its 20 cached tokens, 0.2; then 21 cached.
  close(times(result, 0), [20, 30.2, 40.41], 'request 0');
  close(times(result, 1), [50.41, 60.46], 'request 1');
  const late = serveFixed([request(0, 5, 1), request(1, 5, 1, 500.25)], { ...toy, size: 1 });
  close(times(late, 1), [510.25], 'a request that arrives at 500.25 ms, with the GPU idle');
});

test('a fixed batch shares its passes, and nobody joins until the longest answer is done', () => {
  const requests = [request(0, 8, 4), request(1, 4, 2), request(2, 4, 2, 5), request(3, 4, 1, 5)];
  const { served, passes } = serveFixed(requests, { ...toy, size: 2 });
  // Pass 1 reads 12 prompt tokens: 12 ms. Pass 2 writes 2, with 8 + 4 cached. Then request 0 is alone.
  close(served[0].tokenMs, [12, 22.12, 32.21, 42.31], 'request 0');
  close(served[1].tokenMs, [12, 22.12], 'request 1');
  close(served[2].tokenMs, [52.31, 62.35], 'request 2: it arrived at 5 ms, and waits for request 0');
  assert.deepEqual(passes.slice(0, 5).map((p) => [p.tokens, p.running]), [[12, 2], [2, 2], [1, 1], [1, 1], [8, 2]]);
  close(served[3].tokenMs, [52.31], 'request 3');
  close(passes.map((p) => p.startMs), [0, 12, 22.12, 32.21, 42.31, 52.31], 'when each pass starts');
  close(passes.map((p) => p.ms), [12, 10.12, 10.09, 10.1, 10, 10.04], 'how long each takes');
  const first = serveFixed([request(0, 5, 1), request(1, 5, 1, 1)], { ...toy, size: 8 });
  close(times(first, 1), [20], "the GPU doesn't wait for a batch to fill: request 1, at 1 ms, is in the next one");
});

// Step 3

test('continuous batching: a new request joins between two tokens, and a finished one leaves', () => {
  const { served, passes, paused } = serve([request(0, 8, 4), request(1, 4, 2), request(2, 4, 2, 5)], { ...toy, maxRunning: 2 });
  // Pass 1 as before: 12 ms. Pass 2: requests 0 and 1 write, and 1 leaves. Pass 3: request 0 writes (9
  // cached), and request 2's prompt is read beside it: 5 tokens, 10.09 ms.
  close(served[0].tokenMs, [12, 22.12, 32.21, 42.35], 'request 0');
  close(served[1].tokenMs, [12, 22.12], 'request 1');
  close(served[2].tokenMs, [32.21, 42.35], 'request 2: its first token comes 20 ms sooner than from a fixed batch');
  assert.deepEqual(passes.map((p) => [p.tokens, p.running]), [[12, 2], [2, 2], [5, 2], [2, 2]]);
  assert.equal(paused, 0);
});

test('a prompt read beside a writer costs its arithmetic in the same pass', () => {
  const { served } = serve([request(0, 5, 3), request(1, 40, 1, 1)], { ...toy, maxRunning: 8 });
  close(served[0].tokenMs, [10, 51.05, 61.11], "request 0's second token waits for request 1's 40-token prompt");
  close(served[1].tokenMs, [51.05], 'request 1');
});

test('the oldest goes first, maxRunning holds, and an idle server waits for the next arrival', () => {
  const requests = [request(0, 5, 3), request(1, 5, 3), request(2, 5, 3), request(3, 5, 1, 2000)];
  const { served, passes } = serve(requests, { ...toy, maxRunning: 2 });
  assert.ok(passes.every((p) => p.running <= 2), 'never more than 2 at once');
  assert.ok(served[2].tokenMs[0] > served[0].tokenMs[2] && served[2].tokenMs[0] > served[1].tokenMs[2] - 1e-9, 'request 2 waits for a slot');
  close(served[3].tokenMs, [2010], 'request 3');
  assert.equal(passes.at(-1).startMs, 2000, 'the clock jumped to its arrival');
  const load = makeRequests({ count: 60, perSecond: 40, seed: 7, promptTokens: [5, 30], outputTokens: [1, 20] });
  const fixed = summarize(serveFixed(load, { ...toy, size: 8 }).served);
  const continuous = summarize(serve(load, { ...toy, maxRunning: 8 }).served);
  assert.ok(continuous.tokensPerSecond > 1.2 * fixed.tokensPerSecond, 'the same 8 slots do more work');
  assert.ok(continuous.firstTokenP50 < fixed.firstTokenP50, 'and answers start sooner');
});

// Step 4

test('blocks: a request takes whole ones, needs a new one when its last is full, and gives them back', () => {
  const cache = createCache({ blocks: 5, blockTokens: 4 });
  assert.equal(cache.admit('a', words(6)), 0, 'nothing to share yet');
  assert.deepEqual(cache.stats(), { used: 2, idle: 0, free: 3 }, '6 tokens take 2 blocks of 4');
  assert.equal(cache.append('a', 6), true);
  assert.equal(cache.append('a', 7), true);
  assert.deepEqual(cache.stats(), { used: 2, idle: 0, free: 3 }, 'the second block had room for both');
  assert.equal(cache.append('a', 8), true);
  assert.deepEqual(cache.stats(), { used: 3, idle: 0, free: 2 });
  assert.equal(cache.admit('b', words(9, 100)), null, '9 tokens need 3 blocks, and 2 are free');
  assert.deepEqual(cache.stats(), { used: 3, idle: 0, free: 2 }, 'a refusal takes nothing');
  assert.equal(cache.admit('b', words(8, 100)), 0);
  assert.equal(cache.append('b', 200), false, "its blocks are full, and there isn't another");
  assert.equal(cache.append('a', 9), true, "request a's last block still has room");
  cache.release('a');
  assert.deepEqual(cache.stats(), { used: 2, idle: 0, free: 3 }, 'nothing was committed, so nothing is kept');
  assert.equal(cache.append('b', 200), true);
});

test('a prefix is shared once it has been read, block by block from the start', () => {
  const cache = createCache({ blocks: 20, blockTokens: 4 });
  cache.admit('a', words(10));
  assert.equal(cache.admit('early', words(10)), 0, "request a's blocks hold nothing until they've been read");
  cache.release('early');
  cache.commit('a', 7);
  assert.equal(cache.admit('b', words(10)), 4, '7 tokens read: one full block of 4');
  cache.commit('a', 10);
  assert.equal(cache.admit('c', [...words(8), 99, 98]), 8, 'two full blocks now');
  assert.equal(cache.admit('d', [99, ...words(9, 1)]), 0, 'one different token at the start, and nothing after it matches');
  assert.equal(cache.admit('e', [...words(4), 99, ...words(5, 5)]), 4, 'a change in the second block leaves the first');
  assert.equal(cache.admit('g', [...words(4), 97, 97, 97, 97, ...words(4, 4), 97]), 4, 'the same four tokens in another place are another block');
  cache.release('g');
  assert.equal(cache.admit('f', words(8)), 4, 'the whole prompt is there, but one token is always left to read');
  // a took 3 blocks. b shares 1 of its own 3, c 2 of 3, d none of 3, e 1 of 3, f 1 of 2: 3 + 2 + 1 + 3 + 2 + 1.
  assert.deepEqual(cache.stats(), { used: 12, idle: 0, free: 8 });
  const chain = createCache({ blocks: 30, blockTokens: 2 });
  chain.admit('a', [1, 2, 3, 4, 5, 6]);
  chain.commit('a', 6);
  chain.admit('b', [9, 9, 3, 4, 7, 7]);
  chain.commit('b', 6);
  assert.equal(chain.admit('c', [1, 2, 3, 4, 7, 7, 0]), 4, "7, 7 after 9, 9, 3, 4 isn't 7, 7 after 1, 2, 3, 4");
  const on = createCache({ blocks: 30, blockTokens: 2 });
  on.admit('a', [1, 2, 3, 4, 0]);
  on.commit('a', 5);
  assert.equal(on.admit('b', [1, 2, 3, 4, 5, 6, 0]), 4);
  on.commit('b', 7);
  assert.equal(on.admit('c', [1, 2, 3, 4, 5, 6, 9]), 6, 'what request b read after the part it shared can be shared too');
  assert.equal(on.admit('d', [5, 6, 9]), 0, 'and 5, 6 at the start of a prompt is another block than 5, 6 after 1, 2, 3, 4');
  const tight = createCache({ blocks: 4, blockTokens: 4 });
  tight.admit('a', words(9));
  tight.commit('a', 9);
  assert.equal(tight.admit('b', words(9)), 8, 'blocks that are shared and in use already need no room');
  const two = createCache({ blocks: 6, blockTokens: 4 });
  two.admit('a', words(9));
  two.admit('b', words(9));
  two.commit('a', 8);
  two.commit('b', 8);
  two.release('b');
  assert.deepEqual(two.stats(), { used: 3, idle: 0, free: 3 }, "read twice at once: request a's blocks are the shared ones, and b's are free again");
  assert.equal(two.admit('c', words(9)), 8, '8 tokens read is two full blocks');
  assert.notEqual(blockKey('', [1, 2]), blockKey('', [12]), 'and the keys tell 1, 2 from 12');
});

test('a prefix nobody uses stays until the memory is needed, and its start goes last', () => {
  const cache = createCache({ blocks: 4, blockTokens: 4 });
  cache.admit('a', words(13));
  cache.commit('a', 13);
  cache.release('a');
  assert.deepEqual(cache.stats(), { used: 0, idle: 3, free: 1 }, 'its 3 full blocks can still be shared; the fourth is free');
  assert.equal(cache.admit('b', words(6, 100)), 0);
  assert.deepEqual(cache.stats(), { used: 2, idle: 2, free: 0 }, 'the free block, then one idle one');
  assert.equal(cache.admit('c', words(13)), null, 'it would need 2 more blocks beside the 2 it shares');
  assert.deepEqual(cache.stats(), { used: 2, idle: 2, free: 0 });
  assert.equal(cache.admit('d', words(8)), 4, "the start of request a's prompt is still there");
  cache.commit('b', 4);
  cache.release('b');
  cache.release('d');
  assert.equal(cache.admit('e', words(16)), 4, 'used again, so it was the newest of the idle ones');
});

test('when the cache is full, the request admitted last pauses, and loses no token', () => {
  // Room for 5 blocks of 4 tokens. Each request takes 2 for its prompt. Request 0 takes the fifth for its
  // ninth token, so in pass 4 request 1 finds none for its own, and pauses with 3 tokens written.
  const requests = [request(0, 7, 10), request(1, 6, 6)];
  const cache = createCache({ blocks: 5, blockTokens: 4 });
  const { served, passes, paused } = serve(requests, { ...toy, maxRunning: 8, cache });
  assert.equal(paused, 1);
  assert.deepEqual(served.map((r) => r.tokenMs.length), [10, 6], 'every token once');
  // Request 0 writes alone, and takes one of request 1's old blocks for its thirteenth token. When it's
  // done, request 1 has 9 tokens to read, its prompt and its 3: its first block is still there, so 5.
  const alone = Array(7).fill([1, 1]);
  assert.deepEqual(passes.map((p) => [p.tokens, p.running]), [[13, 2], [2, 2], [2, 2], ...alone, [5, 1], [1, 1], [1, 1]]);
  assert.equal(cache.stats().used, 0, 'and everything is given back');
  // The same with a shorter answer from request 0, which never needs request 1's old blocks.
  const short = serve([request(0, 7, 6), request(1, 6, 6)], { ...toy, maxRunning: 8, cache: createCache({ blocks: 5, blockTokens: 4 }) });
  assert.deepEqual(short.passes.slice(6).map((p) => p.tokens), [1, 1, 1], 'both full blocks are still there, the tokens it wrote among them, so it reads 1 token');
  assert.deepEqual(passesOf([request(0, 8, 2), request(1, 3, 3)], 6, 2), ['11/2 1/1 2/1 1/1', 1], 'the older one asks, and the one admitted last pauses');
  assert.deepEqual(passesOf([request(0, 2, 6), request(1, 2, 6), request(2, 5, 3, 45)], 5, 3), ['4/2 2/2 2/2 2/2 2/2 1/1 6/2 1/1 1/1', 1], 'request 2 comes while request 1 is paused, and waits behind it');
  assert.deepEqual(passesOf([request(0, 9, 4, 38), request(1, 1, 2, 56)], 6, 2), ['9/1 1/1 1/1 1/1 1/1 1/1', 0], 'a writer gets its room before anyone is admitted');
  assert.deepEqual(passesOf([request(0, 3, 4), request(1, 3, 8, 18)], 5, 2), ['3/1 1/1 4/2 2/2 1/1 1/1 1/1 1/1 1/1 1/1', 0], 'a finished request gives its cache back at the end of its pass, not later');
  assert.deepEqual(passesOf([request(0, 4, 3), request(1, 2, 3), request(2, 1, 2)], 8, 1), ['7/3 2/2 1/1 4/2', 2], 'request 2 pauses, then request 1, and request 1 is first in the queue again');
  assert.deepEqual(passesOf([request(0, 6, 5), request(1, 6, 3), request(2, 2, 3, 8), request(3, 4, 5, 10)], 6, 4), ['12/2 8/4 3/3 7/3 2/2 1/1 1/1', 1], 'it comes back while others are still writing, once there is room');
  assert.deepEqual(
    passesOf([request(0, [0, 1, 1000, 1001], 7), request(1, [0, 1, 2000, 2001, 2002, 2003, 2004, 2005], 5)], 7, 2, { maxRunning: 2 }),
    ['12/2 2/2 2/2 1/1 1/1 1/1 1/1 5/1 1/1', 2], 'a paused request comes back as soon as it fits: here the first time in the pass that paused it',
  );
  assert.throws(() => serve([request(0, 7, 20)], { ...toy, cache: createCache({ blocks: 3, blockTokens: 4 }) }), RangeError, 'an answer longer than the whole cache');
  const tooLong = () => serve([request(0, 5, 1), request(1, 30, 1), request(2, 5, 1)], { ...toy, cache: createCache({ blocks: 3, blockTokens: 4 }) });
  assert.throws(tooLong, { name: 'RangeError', message: /request 1\b/ }, 'a prompt longer than the whole cache: the message names the request');
});

test('shared prefixes save the reading, not the answer', () => {
  const start = words(32, 7000);
  const requests = [request(0, [...start, 1], 2), request(1, [...start, 2], 2, 40), request(2, [9, ...start.slice(1), 3], 2, 80)];
  const { passes } = serve(requests, { ...toy, maxRunning: 8, cache: createCache({ blocks: 40, blockTokens: 4 }) });
  close(passes.slice(0, 4).map((p) => p.ms), [33, 10.33, 10.32, 10.33], 'and every pass still fetches the shared tokens from memory');
  assert.deepEqual(passes.map((p) => p.tokens), [33, 1, 1, 1, 33, 1], 'request 1 reads its last token only; request 2 differs at the start, and reads all 33');
  assert.deepEqual(passesOf([request(0, words(9), 1), request(1, words(9), 1, 50)], 20, 4), ['9/1 1/1', 0], 'an answer of one token leaves its prompt behind too');
  const first = request(0, words(8), 5);
  const next = request(1, [...first.prompt, ...first.output, 1, 2], 1, 500);
  assert.equal(passesOf([first, next], 20, 4)[0].split(' ').at(-1), '3/1', 'the next question of the same conversation shares the prompt and the answer: 12 of its 15 tokens');
});

// Step 5

test('a long prompt is read in parts, and nobody who is writing waits for the whole of it', () => {
  const requests = [request(0, 5, 8), request(1, 40, 2, 1)];
  const { served, passes } = serve(requests, { ...toy, maxRunning: 8, passTokens: 11 });
  assert.deepEqual(passes.slice(0, 6).map((p) => p.tokens), [5, 11, 11, 11, 11, 2], 'request 0 writes 1, and 10 are left for the prompt');
  // The second pass: 11 tokens, 11 ms, and request 0's 5 cached. In the third, 6 and the 10 just read.
  close(served[0].tokenMs.slice(0, 3), [10, 21.05, 32.21], 'request 0');
  assert.equal(served[1].tokenMs[0], passes[5].startMs, 'request 1 writes its first token in the pass that ends its prompt');
  const again = [request(0, words(40), 1), request(1, [...words(40), 1], 1, 1)];
  const run = serve(again, { ...toy, passTokens: 20, cache: createCache({ blocks: 40, blockTokens: 4 }) });
  assert.deepEqual(run.passes.map((p) => p.tokens), [20, 20, 20, 1], 'request 1 comes when half of the same prompt is read: it shares that half, and reads the rest');
  const whole = summarize(serve(requests, { ...toy, maxRunning: 8 }).served);
  const parts = summarize(served);
  assert.ok(whole.gapMax > 40 && parts.gapMax < 12, `the longest gap falls from ${whole.gapMax} ms to ${parts.gapMax} ms`);
  assert.ok(parts.firstTokenP99 > whole.firstTokenP99, 'and the long prompt pays for it with a later first token');
});

test('what is left of a pass goes to prompts in order, and writers never miss a turn', () => {
  const requests = [request(0, 4, 12), request(1, 9, 2, 1), request(2, 9, 2, 1)];
  const { passes, served } = serve(requests, { ...toy, maxRunning: 8, passTokens: 13 });
  assert.deepEqual(passes.slice(0, 4).map((p) => [p.tokens, p.running]), [[4, 1], [13, 3], [8, 3], [2, 2]], '1 + 9 + 3 of request 2, then its other 6');
  const full = serve([request(0, 1, 3), request(1, 1, 3), request(2, 1, 1)], { ...toy, passTokens: 2 });
  assert.deepEqual(full.passes.map((p) => [p.tokens, p.running]), [[2, 2], [2, 2], [2, 2], [1, 1]], 'two writers fill a pass of 2, and request 2 waits');
  assert.deepEqual(passesOf([request(0, 6, 5), request(1, 4, 4)], 5, 2, { passTokens: 9 }), ['9/2 1/1 1/1 1/1 1/1 4/1 1/1 1/1 1/1', 1], 'the one admitted last pauses even when it is still reading');
  assert.deepEqual(passesOf([request(0, 1, 4), request(1, 6, 2)], 3, 3, { passTokens: 3 }), ['3/2 3/2 3/2 1/1 3/1 1/1', 1], 'a paused request is read again in parts too: 3 of its 7 tokens are still there, and it reads the other 4 once each, 3 and then 1');
  assert.deepEqual(passesOf([request(0, 1, 5, 48), request(1, 6, 5, 52), request(2, 4, 1, 52)], 5, 3, { passTokens: 5 }), ['1/1 5/2 5/3 2/2 2/2 5/2 1/1', 1], 'and only as many as it takes');
  const start = words(6);
  const both = serve([request(0, [...start, ...words(5, 1000)], 2, 12), request(1, [...start, ...words(2, 2000)], 1, 12)], { ...toy, maxRunning: 2, passTokens: 3, cache: createCache({ blocks: 8, blockTokens: 2 }) });
  close(both.passes.map((p) => p.ms), [10, 10.03, 10.06, 10.15, 10.18], 'a pass fetches the cache of the requests it works on, and no other');
  const load = makeRequests({ count: 40, perSecond: 60, seed: 11, promptTokens: [5, 60], outputTokens: [2, 20] });
  const run = serve(load, { ...toy, maxRunning: 6, passTokens: 16 });
  assert.ok(run.passes.every((p) => p.tokens <= 16), 'no pass goes over');
  assert.equal(served.length, 3);
  for (const r of run.served) {
    const starts = new Set(run.passes.map((p) => p.startMs + p.ms));
    assert.ok(r.tokenMs.every((t) => starts.has(t)));
    const from = run.passes.findIndex((p) => p.startMs + p.ms === r.tokenMs[0]);
    assert.deepEqual(r.tokenMs, run.passes.slice(from, from + r.tokenMs.length).map((p) => p.startMs + p.ms), `request ${r.id} writes in every pass once it has started`);
  }
});

// Steps 3 to 5 together

test('any load: every token once and in order, inside the memory and the pass, and nobody overtakes', () => {
  let pauses = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const random = seededRandom(seed);
    const pick = (least, most) => least + Math.floor(random() * (most - least + 1));
    const requests = makeRequests({
      count: 25, perSecond: pick(20, 200), seed, sharedTokens: pick(0, 12), promptTokens: [1, 20], outputTokens: [1, 15],
    });
    const blocks = pick(13, 30);
    const cache = createCache({ blocks, blockTokens: 4 });
    const passTokens = pick(9, 40);
    let mostUsed = 0;
    let released = 0;
    const watched = { ...cache, release: (id) => { released++; cache.release(id); }, append: (...a) => { const ok = cache.append(...a); mostUsed = Math.max(mostUsed, cache.stats().used); return ok; } };
    const { served, passes, paused } = serve(requests, { ...toy, maxRunning: 8, cache: watched, passTokens });
    const where = `seed ${seed}`;
    assert.deepEqual(served.map((r) => r.tokenMs.length), requests.map((r) => r.output.length), `${where}: every token once`);
    for (const r of served) assert.ok(r.tokenMs.every((t, i) => t > (r.tokenMs[i - 1] ?? r.arriveMs)), `${where}: request ${r.id}'s tokens in order`);
    assert.ok(served.every((r, i) => i === 0 || r.tokenMs[0] >= served[i - 1].tokenMs[0]), `${where}: first tokens come in the order of arrival`);
    assert.ok(passes.every((p) => p.tokens >= 1 && p.tokens <= passTokens), `${where}: every pass fits`);
    assert.ok(passes.every((p, i) => i === 0 || p.startMs >= passes[i - 1].startMs + passes[i - 1].ms - 1e-9), `${where}: one pass at a time`);
    assert.ok(mostUsed <= blocks && cache.stats().used === 0, `${where}: inside the memory, and all of it given back`);
    assert.equal(paused, released - requests.length, `${where}: one release for each request, and one more for each pause`);
    pauses += paused;
  }
  assert.ok(pauses > 20, `these loads should pause requests, not ${pauses} times`);
});

// Step 6

test('users on one GPU: memory stops some crowds, and speed others', () => {
  const holds = (actual, { users, limit, each }, message = '') => {
    assert.deepEqual({ users: actual.users, limit: actual.limit }, { users, limit }, message);
    if (each !== undefined) close([actual.each], [each], `${message} (each)`);
  };
  holds(usersPerGpu(gpu, model, { contextTokens: 100, tokensPerSecond: 50 }), { users: 8, each: 1000 / 18, limit: 'memory' }, '800 tokens of cache, 100 each: a pass takes 18 ms, so each gets more than the 50 it was promised');
  // 90 tokens a second is a pass of 11.1 ms: 10 for the weights, and 1.1 ms of cache is one user of 100.
  holds(usersPerGpu(gpu, model, { contextTokens: 100, tokensPerSecond: 90 }), { users: 1, limit: 'speed' });
  // With 10 tokens each, it's arithmetic that runs out: n users are n ms of it, and n / 10 ms of cache.
  holds(usersPerGpu(gpu, model, { contextTokens: 10, tokensPerSecond: 50 }), { users: 18, limit: 'speed' });
  holds(usersPerGpu(gpu, model, { contextTokens: 100, tokensPerSecond: 54 }), { users: 8, limit: 'memory' }, 'a ninth would be too slow too, but it has nowhere to go');
  holds(usersPerGpu(gpu, model, { contextTokens: 100, tokensPerSecond: 50, use: 1 }), { users: 10, limit: 'memory' });
  holds(usersPerGpu(gpu, model, { contextTokens: 100, tokensPerSecond: 200 }), { users: 0, each: 0, limit: 'speed' }, 'no pass is under 5 ms');
  holds(usersPerGpu(gpu, model, { contextTokens: 900, tokensPerSecond: 10 }), { users: 0, limit: 'memory' });
  // 50 of each user's 100 tokens are the same for all: 750 tokens of cache are left for 50 each. At 15
  // users a pass takes 15 ms of arithmetic and 15 ms of cache, because it still fetches 100 for each.
  const shared = { contextTokens: 100, sharedTokens: 50 };
  holds(usersPerGpu(gpu, model, { ...shared, tokensPerSecond: 25 }), { users: 15, limit: 'memory' });
  holds(usersPerGpu(gpu, model, { ...shared, tokensPerSecond: 40 }), { users: 12, limit: 'speed' });
  holds(usersPerGpu(gpu, model, { contextTokens: 900, sharedTokens: 850, tokensPerSecond: 1 }), { users: 0, limit: 'memory' }, "the shared part alone doesn't fit");
  // A server at half the speed: a pass of 25 ms is 12.5 by passMs, so 2 users of 100 tokens.
  holds(usersPerGpu(gpu, model, { contextTokens: 100, tokensPerSecond: 40, efficiency: 0.5 }), { users: 2, each: 1000 / 24, limit: 'speed' });
  holds(usersPerGpu(H100, LLAMA_8B, { contextTokens: 2400, tokensPerSecond: 25 }), { users: 177, limit: 'memory' });
});

test('the plan: questions to answers in flight to GPUs', () => {
  const inputs = { gpu, model, onlineUsers: 1200, secondsBetweenQuestions: 60, promptTokens: 80, outputTokens: 20, tokensPerSecond: 50 };
  const says = (change, expected, message) => {
    const p = plan({ ...inputs, ...change });
    for (const [name, value] of Object.entries(expected)) close([p[name]], [value], `${message}: ${name}`);
  };
  // 8 users fit, and get 1000 / 18 tokens a second each, so an answer of 20 takes 0.36 seconds.
  says({}, { questionsPerSecond: 20, usersPerGpu: 8, answering: 7.2, writingGpus: 0.9, readingGpus: 1.6 }, "Little's law, at the speed they really get, and 1 ms for each of 1,600 prompt tokens a second");
  says({}, { gpus: 4 }, '2.5 / 0.7 is 3.6, and there is no such thing as 0.6 of a GPU');
  says({ targetUtilization: 0.6 }, { gpus: 5 }, 'rounded up, not to the nearest');
  says({ spares: 2 }, { gpus: 6 }, 'spares come on top, after the rounding');
  says({ targetUtilization: 1, spares: 2 }, { gpus: 5 }, 'run flat out');
  says({ promptTokens: 60, outputTokens: 40 }, { usersPerGpu: 8 }, 'the whole answer needs room');
  says({ tokensPerSecond: 90 }, { usersPerGpu: 1 }, 'a promise that speed sets');
  // With 40 shared tokens, 12 fit, but 10 is as many as get 50 tokens a second.
  says({ sharedTokens: 40 }, { usersPerGpu: 10, answering: 8, writingGpus: 0.8, readingGpus: 0.8 }, 'half of each prompt is already there');
  says({ sharedTokens: 80 }, { usersPerGpu: 10, readingGpus: 0 }, 'nothing left to read');
  // At half the speed, 2 users get a token every 24 ms.
  says({ tokensPerSecond: 40, efficiency: 0.5 }, { usersPerGpu: 2, answering: 9.6, writingGpus: 4.8, readingGpus: 3.2 }, 'a server that reaches half');
  assert.throws(() => plan({ ...inputs, tokensPerSecond: 500 }), RangeError, 'too fast for one GPU to promise anyone');
  assert.throws(() => plan({ ...inputs, promptTokens: 900 }), RangeError, 'too long for one GPU to hold');
});

test("the worked estimate's numbers are what your plan says", () => {
  const rows = check(readFileSync(new URL('./estimates/million-users.md', import.meta.url), 'utf8'));
  assert.equal(rows.length, 6);
  for (const r of rows) assert.ok(r.ok, `${r.name}: the document says ${r.claimed}, your plan says ${r.computed}`);
  // 10 questions a second: 9 and 11 are exactly 10% off, which passes.
  const inputs = { onlineUsers: 1200, secondsBetweenQuestions: 120, promptTokens: 80, outputTokens: 20, tokensPerSecond: 25 };
  const claims = (questionsPerSecond) => check(`\`\`\`json\n${JSON.stringify({ inputs, claims: { questionsPerSecond } })}\n\`\`\``)[0];
  for (const claimed of [9, 11]) assert.ok(claims(claimed).ok, `check.mjs refused ${claimed}, exactly 10% off 10`);
  for (const claimed of [8.99, 11.01]) assert.ok(!claims(claimed).ok, `check.mjs accepted ${claimed}, more than 10% off 10`);
  inputs.sharedTokens = 81;
  assert.throws(() => claims(10), /sharedTokens/, 'check.mjs must refuse 81 shared tokens in a prompt of 80');
});
