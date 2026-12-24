import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createTaskPool } from './task-pool.mjs';

const T = { timeout: 10_000 };

// Fails with message unless promise settles within ms, so a pool that hangs fails this test only.
function within(promise, ms, message) {
  const timer = new AbortController(); // stopped at the end, or it keeps the test file running for ms
  const late = sleep(ms, undefined, { signal: timer.signal }).then(() => { throw new Error(message); }, () => {});
  return Promise.race([promise, late]).finally(() => timer.abort());
}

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
  await assert.rejects(within(failed, 500, 'a failing task never settled its run()'), /boom/);
  assert.equal(await within(next, 500, 'the task after a failure never ran: did the failure keep its slot?'), 'next', 'the task after a failure must still run');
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
  assert.equal(await pool.run(() => undefined), undefined, 'undefined is a result too');
});

test('aborting a waiting task rejects it with the signal\'s reason, and it never starts', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const gate = deferred();
  const first = pool.run(() => gate.promise);
  const controller = new AbortController();
  let started = false;
  const ran = [];
  const before = pool.run(() => { ran.push('before'); });
  const second = pool.run(() => { started = true; }, { signal: controller.signal });
  const after = pool.run(() => { ran.push('after'); });
  assert.equal(pool.waiting, 3);
  const left = new Error('the user left');
  controller.abort(left);
  await assert.rejects(within(second, 500, 'aborting a waiting task never rejected its run()'), (err) => err === left, 'run() rejects with the reason the caller gave abort()');
  assert.equal(pool.waiting, 2, 'an aborted task must leave the queue, and only that task');
  let thirdStarted = false;
  const third = pool.run(() => { thirdStarted = true; });
  await sleep(2);
  assert.equal(thirdStarted, false, 'a task started while the only slot was still taken: aborting a waiting task must not free a slot');

  const reason = new Error('deadline passed');
  await assert.rejects(within(pool.run(() => 'x', { signal: AbortSignal.abort(reason) }), 100, 'a signal that is already aborted must reject at once, even while the pool is busy'),
    (err) => err === reason, 'run() rejects with the signal\'s own reason');
  assert.equal(pool.waiting, 3, 'a task whose signal was already aborted must never join the queue');

  gate.resolve('done');
  assert.equal(await within(first, 500, 'the first task never finished'), 'done');
  await within(Promise.all([before, after, third, pool.onIdle()]), 500, 'the tasks around the aborted one never ran');
  assert.deepEqual(ran, ['before', 'after'], 'aborting one waiting task must not lose the others');
  await assert.rejects(pool.run(() => { started = true; }, { signal: AbortSignal.abort(reason) }), (err) => err === reason, 'an already aborted signal is refused on an idle pool too');
  assert.equal(started, false, 'an aborted task must never start');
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
  await assert.rejects(within(result, 500, 'the task rejected on abort, but run() never settled'), { name: 'AbortError' });
  await within(pool.onIdle(), 500, 'the pool never became idle');
  assert.equal(pool.running, 0);
});

test('a running task that ignores the abort still settles run() with its own result', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const controller = new AbortController();
  const gate = deferred();
  const first = pool.run(() => sleep(1)); // so the next task waits for a slot before it runs
  const result = pool.run(() => gate.promise, { signal: controller.signal });
  const next = pool.run(() => 'next');
  await first;
  await sleep(1);
  controller.abort();
  gate.resolve('finished anyway');
  assert.equal(await within(result, 500, 'run() never settled'), 'finished anyway',
    'once a task is running, run() settles with what the task returns: did an abort listener stay in place after the task started?');
  assert.equal(await within(next, 500, 'aborting a running task lost the task waiting behind it'), 'next');

  const longLived = new AbortController(); // such as one signal for a server's whole life
  pool.run(() => sleep(1));
  await pool.run(() => 'waited, then ran', { signal: longLived.signal });
  assert.equal(getEventListeners(longLived.signal, 'abort').length, 0, 'a finished task must leave no abort listener behind, or a long-lived signal collects one per task');
});

test('onIdle resolves when nothing is running or waiting', T, async () => {
  const pool = createTaskPool({ concurrency: 2 });
  await pool.onIdle(); // idle from the start
  const order = [];
  for (let i = 0; i < 5; i++) pool.run(async () => { await sleep(2); order.push(i); });
  await within(pool.onIdle(), 500, 'onIdle never resolved');
  assert.equal(order.length, 5, 'onIdle resolved before every task had finished');
  assert.equal(pool.running + pool.waiting, 0);

  pool.run(async () => { await sleep(2); throw new Error('last one fails'); }).catch(() => {});
  await within(pool.onIdle(), 500, 'onIdle never resolved after the last task failed');

  let late = false;
  pool.run(() => sleep(2));
  const idle = [pool.onIdle(), pool.onIdle()];
  pool.run(async () => { await sleep(10); late = true; });
  await within(Promise.all(idle), 500, 'onIdle never resolved for two callers at once');
  assert.equal(late, true, 'onIdle resolved while a task added after the call was still running');
});

test('a freed slot goes to the oldest waiting task, even if run() is called again before it starts', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const started = [];
  let now = 0, most = 0;
  const task = (name) => async () => { started.push(name); now++; most = Math.max(most, now); await sleep(2); now--; };
  const gate = deferred();
  const first = pool.run(() => gate.promise);
  const b = pool.run(task('B'));
  gate.resolve();
  const c = await new Promise((resolve) => queueMicrotask(() => resolve(pool.run(task('C'))))); // a microtask later
  await within(Promise.all([first, b, c]), 500, 'the tasks never finished');
  assert.deepEqual(started, ['B', 'C'], 'C started before B, which was waiting first: count a task as running in the same step that frees the slot, not after an await');
  assert.equal(most, 1, `ran ${most} tasks at once with concurrency 1`);
});

test('onIdle waits for a task that was just handed a slot', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const gate = deferred();
  pool.run(() => gate.promise);
  let finished = false;
  pool.run(async () => { await sleep(5); finished = true; });
  gate.resolve();
  await Promise.resolve();
  await within(pool.onIdle(), 500, 'onIdle never resolved');
  assert.equal(finished, true, 'onIdle resolved before the last task had run: between leaving the queue and starting, it was counted nowhere');
});

test('10,000 queued tasks that finish at once complete without a stack overflow', T, async () => {
  const pool = createTaskPool({ concurrency: 1 });
  const gate = deferred();
  const first = pool.run(() => gate.promise); // holds the only slot, so the other 10,000 queue up
  const all = Array.from({ length: 10_000 }, (_, i) => pool.run(() => i));
  gate.resolve();
  await first;
  const results = await within(Promise.all(all), 5000, 'the queued tasks never finished');
  assert.equal(results.length, 10_000);
  assert.equal(results.at(-1), 9_999);
});

test('the pool rejects a bad concurrency', T, () => {
  for (const concurrency of [0, -1, 1.5, '2', undefined, Infinity]) {
    assert.throws(() => createTaskPool({ concurrency }), RangeError, `concurrency ${String(concurrency)} should throw a RangeError`);
  }
});
