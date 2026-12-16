import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createTaskPool } from './task-pool.mjs';

const T = { timeout: 10_000 };

// A task the test finishes by hand.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('never runs more than `concurrency` tasks at once', T, async () => {
  const pool = createTaskPool({ concurrency: 3 });
  let now = 0, most = 0;
  const results = await Promise.all(Array.from({ length: 60 }, (_, i) => pool.run(async () => {
    now++;
    most = Math.max(most, now);
    await sleep(i % 4); // 0 to 3 ms, so tasks finish out of order
    now--;
    return i * 2;
  })));
  assert.equal(most, 3, `ran ${most} tasks at once with concurrency 3`);
  assert.deepEqual(results, Array.from({ length: 60 }, (_, i) => i * 2), 'each run() resolves with its own task\'s result');
});

test('starts tasks in the order run() was called', T, async () => {
  const pool = createTaskPool({ concurrency: 2 });
  const started = [];
  const gates = Array.from({ length: 6 }, deferred);
  const all = gates.map((gate, i) => pool.run(() => { started.push(i); return gate.promise; }));
  await sleep(1);
  assert.deepEqual(started, [0, 1], 'only two may start');
  assert.equal(pool.running, 2);
  assert.equal(pool.waiting, 4);
  gates[1].resolve();
  await sleep(1);
  assert.deepEqual(started, [0, 1, 2], 'a freed slot goes to the oldest waiting task');
  for (const gate of gates) gate.resolve();
  await Promise.all(all);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5]);
});

test('a failing task rejects only its own run(), and gives its slot back', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const failed = pool.run(async () => { throw new Error('boom'); });
  const next = pool.run(async () => 'next');
  await assert.rejects(failed, /boom/);
  assert.equal(await next, 'next', 'the task after a failure must still run');
});

test('a task that throws before returning a promise also gives its slot back', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const thrower = () => { throw new Error('sync boom'); }; // not async: it throws during the call
  await assert.rejects(pool.run(thrower), /sync boom/, 'run() must turn a synchronous throw into a rejection');
  const after = await Promise.race([pool.run(() => 'free'), sleep(500).then(() => 'stuck')]);
  assert.equal(after, 'free', 'a task that throws synchronously never gave its slot back, so the pool is stuck');
  assert.equal(pool.running, 0);
});

test('a task that returns a plain value resolves with it', T, async () => {
  const pool = createTaskPool({ concurrency: 2 });
  assert.equal(await pool.run(() => 42), 42);
});

test('aborting a waiting task rejects it with the signal\'s reason, and it never starts', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const gate = deferred();
  const first = pool.run(() => gate.promise);
  const controller = new AbortController();
  let started = false;
  const second = pool.run(() => { started = true; }, { signal: controller.signal });
  assert.equal(pool.waiting, 1);
  controller.abort();
  await assert.rejects(second, { name: 'AbortError' });
  assert.equal(pool.waiting, 0, 'an aborted task must leave the queue');
  gate.resolve('done');
  assert.equal(await first, 'done');
  await pool.onIdle();
  assert.equal(started, false, 'an aborted task must never start');

  const already = AbortSignal.abort();
  await assert.rejects(pool.run(() => 'x', { signal: already }), { name: 'AbortError' }, 'a signal that is already aborted rejects at once');
});

test('a running task gets the signal, and aborting it is up to the task', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const controller = new AbortController();
  const result = pool.run((signal) => new Promise((resolve, reject) => {
    assert.ok(signal === controller.signal, 'the task is called with the signal passed to run()');
    signal.addEventListener('abort', () => reject(signal.reason));
  }), { signal: controller.signal });
  await sleep(1);
  assert.equal(pool.running, 1);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await pool.onIdle();
  assert.equal(pool.running, 0);
});

test('onIdle resolves when nothing is running or waiting', T, async () => {
  const pool = createTaskPool({ concurrency: 2 });
  await pool.onIdle(); // idle from the start
  const order = [];
  for (let i = 0; i < 5; i++) pool.run(async () => { await sleep(2); order.push(i); });
  await pool.onIdle();
  assert.equal(order.length, 5, 'onIdle resolved before every task had finished');
  assert.equal(pool.running + pool.waiting, 0);
});

test('10,000 tasks that finish at once complete without a stack overflow', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const results = await Promise.all(Array.from({ length: 10_000 }, (_, i) => pool.run(() => i)));
  assert.equal(results.length, 10_000);
  assert.equal(results.at(-1), 9_999);
});

test('the pool rejects a bad concurrency', T, () => {
  for (const concurrency of [0, -1, 1.5, '2', undefined, Infinity]) {
    assert.throws(() => createTaskPool({ concurrency }), RangeError, `concurrency ${String(concurrency)} should throw a RangeError`);
  }
});
