// Chapter 38: timeouts, a retry budget, a circuit breaker and a bulkhead, the cache behind a breaker,
// an SLO's error budget with burn-rate alerts, and a deadline on Postgres. No Postgres or Redis: fake
// clocks and fakes, and for the deadline, fake Postgres servers that never answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { getEventListeners, once } from 'node:events';
import { inspect } from 'node:util';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { withTimeout, createRetryBudget, createCircuitBreaker, createBulkhead, resilient } from '../resilience.mjs';
import { guardRedis } from '../guard-redis.mjs';
import { createCachedStore } from '../cache.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { errorBudget, burnRate, createSloMonitor, MINUTE, HOUR, DAY } from '../slo.mjs';
import { postgresTimeouts, ClosingClient } from '../guard-postgres.mjs';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { fakeAuth } from './helpers.mjs';

const fakeClock = (start = 1_800_000_000_000) => {
  const clock = { t: start, now: () => clock.t, advance: (ms) => (clock.t += ms) };
  return clock;
};
const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
// A promise the test settles by hand, to keep a call in flight.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}
const code = (promise) => promise.then(() => 'resolved', (err) => err.code ?? err.message);
const near = (x, y, eps = 1e-9) => Math.abs(x - y) < eps;

// --- Step 1: timeouts -----------------------------------------------------------------------------

test('withTimeout returns the value, and leaves no timer behind', { timeout: 5_000 }, async () => {
  const before = timers();
  const start = Date.now();
  assert.equal(await withTimeout(async () => 42, 10_000), 42);
  assert.ok(Date.now() - start < 100, `a value ready at once took ${Date.now() - start} ms to come back`);
  assert.equal(await withTimeout(() => 'not a promise', 10_000), 'not a promise');
  assert.equal(timers(), before, 'a 10-second timer is still pending after the call returned: clear it');
  await assert.rejects(withTimeout(async () => { throw new Error('boom'); }, 10_000), /boom/);
  assert.equal(timers(), before, 'a timer is still pending after the call failed');
  await assert.rejects(withTimeout(() => { throw new Error('thrown at once'); }, 10_000), /thrown at once/);
  assert.equal(timers(), before, 'a timer is still pending after fn threw before returning a promise');
});

test('withTimeout gives up after ms, with code timeout, and aborts the signal it gave', { timeout: 5_000 }, async () => {
  let given;
  const start = Date.now();
  const err = await withTimeout((signal) => {
    given = signal;
    return new Promise(() => {}); // never settles
  }, 50).then(() => assert.fail('a call that never settles resolved'), (e) => e);
  const took = Date.now() - start;
  assert.equal(err.code, 'timeout', `rejected with ${err.message}, not a ResilienceError with code 'timeout'`);
  assert.ok(took >= 45 && took < 300, `gave up after ${took} ms, not 50`);
  assert.ok(given instanceof AbortSignal, 'fn gets an AbortSignal as its argument');
  assert.equal(given.aborted, true, 'the signal given to fn is aborted when time runs out, so fn can stop');
  assert.equal(given.reason, err, "the signal's reason is the timeout error");
});

test("the caller's signal ends the wait at once", { timeout: 5_000 }, async () => {
  const before = timers();
  const controller = new AbortController();
  const gone = new Error('the client went away');
  setTimeout(() => controller.abort(gone), 20);
  let given;
  const start = Date.now();
  await assert.rejects(withTimeout((signal) => ((given = signal), new Promise(() => {})), 10_000, { signal: controller.signal }), (e) => e === gone);
  assert.ok(Date.now() - start < 1_000, 'it waited for its own timeout instead of the abort');
  assert.equal(timers(), before, "after the caller's abort, the 10-second timer is still pending, although fn never settled: clear it");
  assert.equal(given.aborted, true, "the caller's abort reaches fn's signal");
  let called = false;
  await assert.rejects(withTimeout(() => (called = true), 10_000, { signal: controller.signal }), (e) => e === gone);
  assert.equal(called, false, 'with a signal already aborted, fn is never called');
  const live = new AbortController(); // a signal that outlives many calls, such as a server's
  for (let i = 0; i < 20; i++) await withTimeout(async () => i, 10_000, { signal: live.signal });
  await withTimeout(async () => { throw new Error('failed'); }, 10_000, { signal: live.signal }).catch(() => {});
  assert.equal(getEventListeners(live.signal, 'abort').length, 0, "listeners are left on the caller's signal after the calls settled: remove them");
});

// --- Step 2: a retry budget -----------------------------------------------------------------------

test('a retry budget allows retries up to its ratio of requests, plus its floor', () => {
  const clock = fakeClock();
  const budget = createRetryBudget({ ratio: 0.1, minPerSecond: 0, windowMs: 10_000, now: clock.now });
  assert.equal(budget.tryRetry(), false, 'no requests and no floor: no retries');
  for (let i = 0; i < 100; i++) budget.recordRequest();
  const allowed = Array.from({ length: 12 }, () => budget.tryRetry());
  assert.deepEqual(allowed.filter(Boolean).length, 10, `100 requests at 10% allow 10 retries, not ${allowed.filter(Boolean).length}`);
  assert.deepEqual(allowed.slice(10), [false, false], 'the 11th retry is refused');
  assert.equal(budget.stats().retries, 10, 'a refused retry is not counted');

  const half = createRetryBudget({ ratio: 0.1, minPerSecond: 0, windowMs: 10_000, now: clock.now });
  for (let i = 0; i < 15; i++) half.recordRequest();
  assert.deepEqual([half.tryRetry(), half.tryRetry()], [true, false], '15 requests at 10% allow 1.5 retries: one, not two');

  const quiet = createRetryBudget({ ratio: 0.1, minPerSecond: 1, windowMs: 10_000, now: clock.now });
  const floor = Array.from({ length: 11 }, () => quiet.tryRetry()).filter(Boolean).length;
  assert.equal(floor, 10, `a floor of 1 a second over 10 seconds allows 10 retries without requests, not ${floor}`);
});

test("old requests and retries leave the budget's window", () => {
  const clock = fakeClock();
  const budget = createRetryBudget({ ratio: 0.1, minPerSecond: 0, windowMs: 10_000, now: clock.now });
  for (let i = 0; i < 100; i++) budget.recordRequest();
  for (let i = 0; i < 10; i++) budget.tryRetry();
  clock.advance(9_999);
  assert.equal(budget.tryRetry(), false, 'within the window, the 10 retries still count');
  clock.advance(1);
  for (let i = 0; i < 100; i++) budget.recordRequest();
  const fresh = Array.from({ length: 11 }, () => budget.tryRetry()).filter(Boolean).length;
  assert.equal(fresh, 10, `10 seconds on, the old retries have left the window, so 100 new requests allow 10 retries, not ${fresh}: does tryRetry forget old retries?`);
  clock.advance(10_000);
  assert.deepEqual(budget.stats(), { requests: 0, retries: 0, allowed: 0 }, 'after 10 more seconds, every request and retry is gone');
  for (let i = 0; i < 30; i++) budget.recordRequest();
  clock.advance(5_000);
  for (let i = 0; i < 20; i++) budget.recordRequest();
  assert.equal(Array.from({ length: 6 }, () => budget.tryRetry()).filter(Boolean).length, 5, '50 requests in the window allow 5');
  clock.advance(5_000);
  assert.equal(budget.stats().requests, 20, 'the first 30 requests left the window 10 seconds after they came');
  assert.equal(budget.stats().retries, 5, 'the retries, 5 seconds old, are still in it');
});

// --- Step 3: a circuit breaker ----------------------------------------------------------------------

const ok = async () => 'ok';
const fail = async () => { throw Object.assign(new Error('dependency failed'), { status: 503 }); };
const notFound = async () => { throw Object.assign(new Error('no such note'), { status: 404 }); };

test('the breaker opens once enough calls fail, and then refuses at once', async () => {
  const clock = fakeClock();
  const breaker = createCircuitBreaker({ failureRate: 0.5, minimumCalls: 4, windowMs: 10_000, openMs: 5_000, now: clock.now });
  assert.equal(await breaker.call(ok), 'ok');
  await assert.rejects(breaker.call(fail));
  await assert.rejects(breaker.call(fail));
  assert.equal(breaker.state(), 'closed', '3 calls, fewer than minimumCalls: 4, so it stays closed however many failed');
  assert.equal(await breaker.call(ok), 'ok');
  assert.equal(breaker.state(), 'open', '2 of 4 calls failed, the failure rate of 0.5: it opens');
  let called = false;
  assert.equal(await code(breaker.call(async () => (called = true))), 'breaker_open', "an open breaker refuses with code 'breaker_open'");
  assert.equal(called, false, 'an open breaker never calls the dependency');
});

test('the breaker counts only failures isFailure accepts, and only within its window', async () => {
  const clock = fakeClock();
  const breaker = createCircuitBreaker({ minimumCalls: 4, windowMs: 10_000, isFailure: (err) => err.status >= 500, now: clock.now });
  for (let i = 0; i < 10; i++) await assert.rejects(breaker.call(notFound));
  assert.equal(breaker.state(), 'closed', 'a 404 means the dependency works: isFailure says it is not a failure');
  assert.deepEqual(breaker.stats(), { state: 'closed', calls: 10, failures: 0 }, 'an error isFailure rejects counts as a success: the dependency answered');
  for (let i = 0; i < 4; i++) await assert.rejects(breaker.call(fail));
  assert.deepEqual(breaker.stats(), { state: 'closed', calls: 14, failures: 4 }, '4 failures in 14 calls is below 0.5: the 404s count as successes, so it stays closed');
  const fresh = createCircuitBreaker({ minimumCalls: 4, windowMs: 10_000, now: clock.now });
  for (let i = 0; i < 3; i++) await assert.rejects(fresh.call(fail));
  clock.advance(10_000);
  await assert.rejects(fresh.call(fail));
  assert.equal(fresh.state(), 'closed', 'three failures 10 seconds ago have left the window: one call is in it');
  for (let i = 0; i < 3; i++) await fresh.call(ok);
  assert.equal(fresh.state(), 'closed', '1 failure in 4 calls is below 0.5');
  const busy = createCircuitBreaker({ failureRate: 0.5, minimumCalls: 10, windowMs: 10_000, now: clock.now });
  for (let i = 0; i < 100; i++) await busy.call(i % 10 === 9 ? fail : ok).catch(() => {});
  assert.deepEqual(busy.stats(), { state: 'closed', calls: 100, failures: 10 }, '10 failures in 100 calls is a rate of 0.1, below 0.5: a rate, not a count');
});

test('after openMs one probe goes through: success closes the breaker, failure opens it again', async () => {
  const clock = fakeClock();
  const changes = [];
  const breaker = createCircuitBreaker({ minimumCalls: 2, openMs: 5_000, now: clock.now, onStateChange: (from, to) => changes.push(`${from}->${to}`) });
  await assert.rejects(breaker.call(fail));
  await assert.rejects(breaker.call(fail));
  clock.advance(4_999);
  assert.equal(await code(breaker.call(ok)), 'breaker_open', 'still open just before openMs');
  clock.advance(1);
  assert.equal(breaker.state(), 'half-open', 'openMs after it opened, it is half-open');
  const probe = deferred();
  const first = breaker.call(() => probe.promise);
  assert.equal(await code(breaker.call(ok)), 'breaker_open', 'while the probe runs, other calls are refused');
  probe.reject(new Error('still down'));
  await assert.rejects(first);
  assert.equal(breaker.state(), 'open', 'a failed probe opens it again');
  assert.equal(await code(breaker.call(ok)), 'breaker_open', 'for another openMs');
  clock.advance(5_000);
  assert.equal(await breaker.call(ok), 'ok', 'the next probe goes through');
  assert.equal(breaker.state(), 'closed', 'and closes it');
  assert.equal(breaker.stats().calls, 0, 'closed again, it starts with an empty window');
  assert.deepEqual(changes, ['closed->open', 'open->half-open', 'half-open->open', 'open->half-open', 'half-open->closed']);
  const picky = createCircuitBreaker({ minimumCalls: 2, openMs: 5_000, isFailure: (err) => err.status >= 500, now: clock.now });
  await assert.rejects(picky.call(fail));
  await assert.rejects(picky.call(fail));
  clock.advance(5_000);
  await assert.rejects(picky.call(notFound));
  assert.equal(picky.state(), 'closed', 'a probe answered with a 404 found the dependency working: it closes the breaker');
  const sync = createCircuitBreaker({ minimumCalls: 2, openMs: 5_000, now: clock.now });
  const throwsAtOnce = () => { throw Object.assign(new Error('thrown at once'), { status: 503 }); };
  await assert.rejects(sync.call(throwsAtOnce), /thrown at once/);
  await assert.rejects(sync.call(throwsAtOnce), /thrown at once/);
  assert.equal(sync.state(), 'open', 'a fn that throws before it returns a promise fails too: two such calls open it (call fn inside try)');
  clock.advance(5_000);
  await assert.rejects(sync.call(throwsAtOnce), /thrown at once/);
  assert.equal(sync.state(), 'open', 'a probe that throws at once opens the breaker again, with no probe left running');
  clock.advance(5_000);
  assert.equal(await sync.call(() => 'not a promise'), 'not a promise', 'the next probe goes through, and a plain value is a success');
  assert.equal(sync.state(), 'closed');
});

test('a call that started before the breaker changed state does not count when it ends', async () => {
  const clock = fakeClock();
  const breaker = createCircuitBreaker({ minimumCalls: 2, openMs: 5_000, now: clock.now });
  const slow = deferred();
  const slowOk = deferred();
  const old = breaker.call(() => slow.promise); // in flight while the breaker opens and closes
  const oldOk = breaker.call(() => slowOk.promise);
  await assert.rejects(breaker.call(fail));
  await assert.rejects(breaker.call(fail));
  assert.equal(breaker.state(), 'open');
  clock.advance(5_000);
  await breaker.call(ok);
  assert.equal(breaker.state(), 'closed');
  slow.reject(new Error('timed out long ago'));
  await assert.rejects(old);
  assert.equal(breaker.stats().calls, 0, 'the old call measured the old state: it must not count in the new window');
  slowOk.resolve('late');
  await oldOk;
  assert.equal(breaker.stats().calls, 0, 'nor does an old call that succeeds');
  await assert.rejects(breaker.call(fail));
  assert.equal(breaker.state(), 'closed', 'one new failure in a window of one is not minimumCalls');
});

test('a call whose caller gave up counts as neither a success nor a failure', async () => {
  const clock = fakeClock();
  const breaker = createCircuitBreaker({ minimumCalls: 2, openMs: 5_000, now: clock.now });
  const hangUp = async (fn) => {
    const caller = new AbortController();
    const work = deferred();
    const call = breaker.call(() => work.promise, { signal: caller.signal });
    caller.abort(new Error('the client went away'));
    fn(work);
    return call;
  };
  for (let i = 0; i < 5; i++) await assert.rejects(hangUp((w) => w.reject(new Error('aborted'))));
  assert.equal(breaker.state(), 'closed', 'five callers hung up and their calls failed: that says nothing about the dependency');
  await hangUp((w) => w.resolve('ok'));
  assert.equal(breaker.stats().calls, 0, 'nor does a success after the caller left count');
  const live = new AbortController();
  await assert.rejects(breaker.call(fail, { signal: live.signal }));
  await assert.rejects(breaker.call(fail, { signal: live.signal }));
  assert.equal(breaker.state(), 'open', 'a signal that never aborts changes nothing: two failures open it');
  clock.advance(5_000);
  await assert.rejects(hangUp((w) => w.reject(new Error('aborted'))));
  assert.equal(breaker.state(), 'half-open', 'a probe whose caller gave up leaves the breaker half-open');
  assert.equal(await breaker.call(ok), 'ok', 'and the next call is the probe');
  assert.equal(breaker.state(), 'closed');
});

// --- Step 4: a bulkhead ----------------------------------------------------------------------------

test('a bulkhead runs at most limit calls, queues up to queue more, and refuses the rest', { timeout: 5_000 }, async () => {
  const bulkhead = createBulkhead({ limit: 2, queue: 1 });
  const gates = [deferred(), deferred(), deferred()];
  const started = [];
  const calls = gates.map((g, i) => bulkhead.run(() => (started.push(i), g.promise)));
  await sleep(5);
  assert.deepEqual(started, [0, 1], 'two calls run, the third waits');
  assert.deepEqual(bulkhead.stats(), { active: 2, waiting: 1 }, 'two running, one waiting');
  assert.equal(await code(bulkhead.run(ok)), 'bulkhead_full', "a fourth is refused at once with code 'bulkhead_full'");
  gates[0].resolve('a');
  assert.equal(await calls[0], 'a');
  await sleep(5);
  assert.deepEqual(started, [0, 1, 2], 'a finished call hands its slot to the one waiting');
  assert.deepEqual(bulkhead.stats(), { active: 2, waiting: 0 }, 'the waiting call took the freed slot: still two running, none waiting');
  gates[1].reject(new Error('failed'));
  await assert.rejects(calls[1]);
  gates[2].resolve('c');
  await calls[2];
  assert.deepEqual(bulkhead.stats(), { active: 0, waiting: 0 }, 'a failed call frees its slot too');
  assert.equal(await bulkhead.run(ok), 'ok');
  await assert.rejects(bulkhead.run(() => { throw new Error('thrown at once'); }), /thrown at once/);
  assert.deepEqual(bulkhead.stats(), { active: 0, waiting: 0 }, 'a fn that throws before it returns a promise frees its slot too: call it inside try');
  assert.equal(await bulkhead.run(() => 'not a promise'), 'not a promise', 'a fn may return a plain value');
  assert.deepEqual(bulkhead.stats(), { active: 0, waiting: 0 }, 'a fn that returns a plain value frees its slot too');
  const fifo = createBulkhead({ limit: 1, queue: 3 });
  const gate = deferred();
  const order = [];
  const first = fifo.run(() => gate.promise);
  const rest = [1, 2, 3].map((i) => fifo.run(async () => order.push(i)));
  gate.resolve();
  await first;
  await Promise.all(rest);
  assert.deepEqual(order, [1, 2, 3], 'waiting calls get the slot in the order they came');
});

// --- Step 5: putting them together ------------------------------------------------------------------

test('resilient retries a timeout within its budget, and never retries a refusal', { timeout: 5_000 }, async () => {
  const clock = fakeClock();
  const quick = { timeoutMs: 20, retries: 2, sleep: async () => {} };
  let calls = 0;
  const hang = () => (calls++, new Promise(() => {}));
  const generous = createRetryBudget({ ratio: 2, minPerSecond: 0, now: clock.now }); // two retries a request
  assert.equal(await code(resilient(hang, { ...quick, budget: generous })), 'timeout');
  assert.equal(calls, 3, 'a timed-out call is tried three times: once, then two retries');
  calls = 0;
  const empty = createRetryBudget({ ratio: 0, minPerSecond: 0, now: clock.now });
  assert.equal(await code(resilient(hang, { ...quick, budget: empty })), 'timeout');
  assert.equal(calls, 1, 'with no budget left, the timeout is not retried');
  calls = 0;
  const breaker = createCircuitBreaker({ minimumCalls: 1, now: clock.now });
  await assert.rejects(breaker.call(fail));
  assert.equal(await code(resilient(hang, { ...quick, breaker })), 'breaker_open');
  assert.equal(calls, 0, 'an open breaker is not retried');
});

test("resilient keeps a bulkhead slot until fn stops, and a caller's abort isn't the dependency's failure", { timeout: 5_000 }, async () => {
  const clock = fakeClock();
  const bulkhead = createBulkhead({ limit: 1 });
  const work = deferred();
  const stubborn = () => work.promise; // ignores its signal: the dependency keeps working after the timeout
  assert.equal(await code(resilient(stubborn, { timeoutMs: 20, retries: 0, bulkhead })), 'timeout', 'the caller gets the timeout at once');
  assert.equal(await code(resilient(ok, { retries: 0, bulkhead })), 'bulkhead_full', 'but fn is still running, so its slot is still taken');
  work.resolve('done late');
  await sleep(5);
  assert.equal(await resilient(ok, { retries: 0, bulkhead }), 'ok', 'once fn settles, the slot is free');

  const breaker = createCircuitBreaker({ minimumCalls: 2, now: clock.now });
  for (let i = 0; i < 4; i++) {
    const caller = new AbortController();
    const call = resilient(() => new Promise(() => {}), { timeoutMs: 1_000, breaker, signal: caller.signal });
    caller.abort(new Error('the client hung up'));
    await assert.rejects(call);
  }
  assert.equal(breaker.state(), 'closed', 'four clients hung up: that is no failure of the dependency');
  assert.equal(breaker.stats().calls, 0);
});

test('the guarded cache stops calling a slow Redis, and calls it again once it recovers', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  let slow = true;
  const seen = { get: 0, del: 0 };
  const values = new Map();
  const fakeRedis = {
    async get(k) { seen.get++; if (slow) await sleep(200); return values.get(k) ?? null; },
    async set(k, v) { if (slow) await sleep(200); values.set(k, v); return 'OK'; },
    async del(k) { seen.del++; values.delete(k); return 1; },
  };
  const store = createMemoryStore();
  const note = await store.create({ title: 'cached', body: '', ownerId: 'u1' });
  const breaker = createCircuitBreaker({ minimumCalls: 5, failureRate: 0.5, openMs: 1_000, now: clock.now });
  const cache = createCachedStore(store, { redis: guardRedis(fakeRedis, { breaker, timeoutMs: 20 }) });
  for (let i = 0; i < 3; i++) assert.equal((await cache.get(note.id, { ownerId: 'u1' })).title, 'cached', 'a slow cache still answers, from the store');
  assert.equal(breaker.state(), 'open', 'gets and sets that time out open the breaker');
  const before = seen.get;
  const start = Date.now();
  for (let i = 0; i < 20; i++) await cache.get(note.id, { ownerId: 'u1' });
  assert.equal(seen.get, before, 'while the breaker is open, the cache never calls Redis');
  assert.ok(Date.now() - start < 200, `20 reads took ${Date.now() - start} ms: an open breaker answers at once`);
  await cache.update(note.id, { title: 'renamed' }, { ownerId: 'u1' });
  assert.equal(seen.del, 1, 'an invalidation is sent even while the breaker is open: a skipped one would serve the old note after Redis recovers');
  slow = false;
  clock.advance(1_000);
  await cache.get(note.id, { ownerId: 'u1' });
  assert.equal(breaker.state(), 'closed', 'after openMs, a probe finds Redis fast again');
  const stats = cache.stats();
  await cache.get(note.id, { ownerId: 'u1' });
  assert.equal(cache.stats().hits, stats.hits + 1, 'and reads hit the cache again');
});

// --- Step 6: an error budget --------------------------------------------------------------------------

test('error budget and burn rate', () => {
  const a = errorBudget({ objective: 0.999, total: 1_000_000, bad: 250 });
  assert.ok(near(a.allowed, 1000) && a.bad === 250 && near(a.remaining, 750) && near(a.spent, 0.25), `99.9% of a million with 250 bad: ${JSON.stringify(a)}`);
  const b = errorBudget({ objective: 0.99, total: 10_000, bad: 150 });
  assert.ok(near(b.allowed, 100) && near(b.remaining, -50) && near(b.spent, 1.5), `99% of 10,000 with 150 bad: ${JSON.stringify(b)}`);
  assert.ok(near(burnRate({ objective: 0.999, total: 10_000, bad: 200 }), 20), '2% errors against a 0.1% allowance burn 20 times too fast');
  assert.ok(near(burnRate({ objective: 0.999, total: 10_000, bad: 10 }), 1), '0.1% errors burn exactly the allowance');
  assert.equal(burnRate({ objective: 0.999, total: 0, bad: 0 }), 0, 'no requests, no burn');
  assert.equal(errorBudget({ objective: 0.999, total: 0, bad: 0 }).spent, 0, 'no requests spend none of the budget');
  const none = errorBudget({ objective: 1, total: 100, bad: 5 });
  assert.ok(none.allowed === 0 && none.spent === Infinity, `an objective of 1 allows no failures, so 5 overspend it: spent should be Infinity, not ${none.spent}`);
  assert.equal(burnRate({ objective: 1, total: 100, bad: 0 }), 0, 'nothing failed: no burn, whatever the objective');
  assert.equal(burnRate({ objective: 1, total: 100, bad: 1 }), Infinity, 'one failure against an objective of 1 burns infinitely fast');
});

// --- Step 7: burn-rate alerts on simulated time ---------------------------------------------------

// Three days of steady traffic, so every window is full before the test starts.
function steadyMonitor(perMinute) {
  const clock = fakeClock(Math.floor(1_800_000_000_000 / MINUTE) * MINUTE);
  const monitor = createSloMonitor({ objective: 0.999, now: clock.now });
  for (let m = 0; m < (3 * DAY) / MINUTE; m++) {
    monitor.record(perMinute, 0);
    clock.advance(MINUTE);
  }
  return { clock, monitor };
}
const names = (alerts) => alerts.map((a) => a.name).sort();

test('a full outage pages within two minutes; the fast page stops within 6 minutes of recovery, the slow one in about 30', { timeout: 30_000 }, () => {
  const { clock, monitor } = steadyMonitor(600);
  assert.deepEqual(monitor.evaluate(), [], 'nothing fires on steady good traffic');
  let paged = null;
  for (let m = 0; m < 10; m++) {
    monitor.record(0, 600); // every request fails
    if (m === 0) {
      const burn = monitor.burn(5 * MINUTE);
      assert.ok(near(burn, 200), `after one bad minute, the last 5 minutes hold 600 bad of 3,000 requests, a burn rate of 200, not ${burn}: the window holds the current bucket and the 4 before it`);
      const fast = monitor.evaluate().find((a) => a.name === 'fast-burn');
      assert.ok(fast && near(fast.short, 200) && near(fast.long, 600 / 36_000 / 0.001), `evaluate gives each alert with its two burn rates: ${JSON.stringify(fast)}`);
      assert.equal(fast.severity, 'page');
    }
    if (paged === null && names(monitor.evaluate()).includes('fast-burn')) paged = m + 1;
    clock.advance(MINUTE);
  }
  assert.ok(paged !== null && paged <= 2, `the fast-burn alert paged after ${paged ?? 'more than 10'} minutes of a full outage, not within 2`);
  assert.ok(names(monitor.evaluate()).includes('slow-burn'), 'ten minutes of a full outage burns 5% of the budget in six hours too');
  let stopped = null;
  let slowStopped = null;
  for (let m = 0; m < 35; m++) {
    monitor.record(600, 0);
    const firing = monitor.evaluate();
    if (stopped === null && !names(firing).includes('fast-burn')) {
      stopped = m + 1;
      assert.ok(monitor.burn(HOUR) > 14.4, 'when the page stops, the hour still burns fast: the short window stopped it');
    }
    if (slowStopped === null && !names(firing).includes('slow-burn')) slowStopped = m + 1;
    clock.advance(MINUTE);
  }
  assert.ok(stopped !== null && stopped <= 6, `the fast-burn page went on for ${stopped ?? 'more than 35'} minutes after the errors stopped, not at most 6: does the short window stop it?`);
  assert.ok(slowStopped !== null && slowStopped >= 29 && slowStopped <= 31, `the slow-burn page stopped ${slowStopped ?? 'more than 35'} minutes after the errors did, not about 30, when they leave its 30-minute window`);
});

test('a slow burn at twice the allowance opens a ticket after about 36 hours, never pages, and the ticket stops about 3 hours after it ends', { timeout: 60_000 }, () => {
  const { clock, monitor } = steadyMonitor(1000);
  let ticket = null;
  for (let m = 1; m <= 48 * 60; m++) {
    monitor.record(998, 2); // 0.2% of requests fail: a burn rate of 2
    clock.advance(MINUTE);
    if (m % 30 === 0) {
      const firing = monitor.evaluate();
      assert.ok(!firing.some((a) => a.severity === 'page'), `paged after ${m / 60} hours of a burn rate of 2: ${JSON.stringify(firing)}`);
      if (ticket === null && names(firing).includes('steady-burn')) ticket = m / 60;
    }
  }
  assert.ok(ticket !== null && ticket >= 35 && ticket <= 37, `the ticket opened after ${ticket ?? 'more than 48'} hours, not about 36`);
  let closed = null;
  for (let m = 1; m <= 6 * 60 && closed === null; m++) {
    monitor.record(1000, 0); // the errors stop
    clock.advance(MINUTE);
    if (m % 10 === 0 && !names(monitor.evaluate()).includes('steady-burn')) {
      closed = m / 60;
      assert.ok(monitor.burn(3 * DAY) > 1, 'when the ticket stops, the 3 days still burn faster than 1: the 6-hour window stopped it');
    }
  }
  assert.ok(closed !== null && closed >= 2.5 && closed <= 3.5, `the ticket stopped ${closed ?? 'more than 6'} hours after the errors did, not about 3, when the last 6 hours burn below 1: does its short window stop it?`);
});

test('the monitor keeps 30 days of buckets and forgets older ones', { timeout: 60_000 }, () => {
  const clock = fakeClock(Math.floor(1_800_000_000_000 / MINUTE) * MINUTE);
  const monitor = createSloMonitor({ objective: 0.999, now: clock.now });
  for (let m = 0; m < 40 * 24 * 60; m++) {
    if (m < 10 * 24 * 60) monitor.record(0, 1); // ten bad days, then thirty good ones
    else monitor.record(1, 0);
    clock.advance(MINUTE);
  }
  assert.ok(monitor.size() <= 30 * 24 * 60 + 1, `${monitor.size()} buckets kept: only the last 30 days are needed`);
  const budget = monitor.budget();
  assert.equal(budget.bad, 0, 'the bad days are older than 30 days: they no longer spend the budget');
  assert.ok(near(budget.allowed, 43.199, 1e-6), `the buckets that start in the last 30 days hold 43,199 requests (the current one is empty), so 0.1% is 43.199, not ${budget.allowed}`);
});

test('the monitor buckets by bucketMs, and uses its own alerts and periodMs', () => {
  const clock = fakeClock(Math.floor(1_800_000_000_000 / HOUR) * HOUR + 17_000); // 17 seconds into a minute
  const monitor = createSloMonitor({ objective: 0.999, now: clock.now });
  for (let s = 0; s < 60; s++) {
    monitor.record(1, 0);
    clock.advance(1_000);
  }
  assert.equal(monitor.size(), 2, `60 records a second apart, across one minute boundary, fill 2 one-minute buckets, not ${monitor.size()}`);

  const alerts = [{ name: 'any-errors', severity: 'ticket', longMs: 20 * MINUTE, shortMs: 10 * MINUTE, burnRate: 1 }];
  const five = createSloMonitor({ objective: 0.99, alerts, bucketMs: 5 * MINUTE, periodMs: HOUR, now: clock.now });
  clock.advance(HOUR - (clock.now() % HOUR)); // to the top of an hour
  for (let m = 0; m < 120; m++) {
    five.record(1, 0);
    clock.advance(MINUTE);
  }
  assert.equal(five.size(), 12, `an hour of 5-minute buckets is 12, not ${five.size()}: use bucketMs and periodMs`);
  assert.ok(near(five.budget().allowed, 0.55), `the budget counts the 11 buckets that start after an hour ago, 55 requests, 1% of them 0.55, not ${five.budget().allowed}`);
  five.record(0, 5);
  assert.deepEqual(names(five.evaluate()), ['any-errors'], 'evaluate checks the alerts it was given');
});

// --- Step 10: a deadline on Postgres ----------------------------------------------------------------

// A fake Postgres on a port of its own. 'silent' accepts each connection and never says a word.
// 'after-startup' answers the startup (AuthenticationOk, then ReadyForQuery), then answers a simple
// query only while `answering` is true, and otherwise swallows it: a database that hangs after the
// pool has connected to it. It counts the connections opened and closed.
async function fakePostgres(kind) {
  const fake = { answering: false, opened: 0, closed: 0 };
  const sockets = new Set();
  const ready = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]); // ReadyForQuery, idle
  const server = net.createServer((socket) => {
    fake.opened++;
    sockets.add(socket);
    socket.on('close', () => (fake.closed++, sockets.delete(socket)));
    socket.on('error', () => {});
    if (kind === 'silent') return;
    let buffer = Buffer.alloc(0);
    let started = false;
    socket.on('data', (data) => {
      buffer = Buffer.concat([buffer, data]);
      for (;;) {
        const at = started ? 1 : 0; // the startup message has no type byte
        if (buffer.length < at + 4 || buffer.length < at + buffer.readInt32BE(at)) return;
        const type = started ? String.fromCharCode(buffer[0]) : 'startup';
        buffer = buffer.subarray(at + buffer.readInt32BE(at));
        if (type === 'startup') {
          started = true;
          socket.write(Buffer.concat([Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]), ready])); // AuthenticationOk
        } else if (type === 'Q' && fake.answering) {
          const tag = Buffer.from('SELECT 0\0');
          const complete = Buffer.from([0x43, 0, 0, 0, 4 + tag.length]); // CommandComplete
          socket.write(Buffer.concat([complete, tag, ready]));
        }
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  fake.url = `postgres://test@127.0.0.1:${server.address().port}/hung`;
  fake.close = () => {
    for (const socket of sockets) socket.destroy();
    server.close();
  };
  return fake;
}

// One request, with a session cookie, so server.mjs's sign-in reads Postgres (appOn's fakeAuth ignores
// it): its status and how long it took, or 'waiting' if no answer came within waitMs (the request is
// then aborted).
async function request(url, waitMs) {
  const controller = new AbortController();
  const start = Date.now();
  const answer = fetch(url, { headers: { cookie: 'sid=no-such-session' }, signal: controller.signal }).then((res) => res.status, () => 'aborted');
  const status = await Promise.race([answer, sleep(waitMs).then(() => 'waiting')]);
  controller.abort();
  return { status, ms: Date.now() - start };
}

// The notes app, from createApp, on a pool to `fake` with these options.
async function appOn(fake, options) {
  const pool = new pg.Pool({ connectionString: fake.url, ...options });
  pool.on('error', () => {}); // a fake server's socket closed under an idle client
  const server = createApp({ store: createPgStore(pool), auth: fakeAuth(), log: () => {} }).listen(0);
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}/notes/${randomUUID()}`,
    async close() {
      fake.close();
      server.closeAllConnections();
      server.close();
      await Promise.race([pool.end(), sleep(1_000)]);
    },
  };
}

// server.mjs itself, as a program, on `fake`, with no Redis or telemetry: its URL, and stop().
async function serverOn(fake, env) {
  const free = net.createServer().listen(0, '127.0.0.1');
  await once(free, 'listening');
  const port = free.address().port;
  await new Promise((resolve) => free.close(resolve));
  let output = '';
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { PATH: process.env.PATH, DATABASE_URL: fake.url, PORT: String(port), SECURE_COOKIES: 'false', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (data) => (output += data));
  child.stderr.on('data', (data) => (output += data));
  const exited = once(child, 'exit');
  const stop = async () => {
    child.kill('SIGKILL');
    await Promise.race([exited, sleep(2_000)]);
    fake.close();
  };
  const url = `http://127.0.0.1:${port}`;
  for (let tries = 0; ; tries++) {
    if (await fetch(`${url}/health`).then((res) => res.ok, () => false)) break;
    if (child.exitCode !== null || tries === 200) {
      await stop();
      throw new Error(`server.mjs didn't answer /health within 10 s:\n${output}`);
    }
    await sleep(50);
  }
  return { url: `${url}/auth/me`, stop };
}

test('a deadline on Postgres turns a hang into a fast 500, and throws away a connection whose query timed out', { timeout: 30_000 }, async () => {
  const hangs = {
    silent: 'a Postgres that accepts connections and never answers: give opening a connection, and waiting for a free one, a deadline (connectionTimeoutMillis)',
    'after-startup': "a Postgres that answered the startup, then never answers a query: give each query a deadline on the client's side (query_timeout). statement_timeout is Postgres's own, and a Postgres that doesn't answer can't tell you it gave up",
  };
  for (const [kind, why] of Object.entries(hangs)) {
    const options = postgresTimeouts(200);
    const fake = await fakePostgres(kind);
    const app = await appOn(fake, options);
    try {
      const { status, ms } = await request(app.url, 3_000);
      assert.notEqual(status, 'waiting', `with postgresTimeouts(200), GET /notes/:id was still waiting after 3 s on ${why}`);
      assert.equal(status, 500, `a request Postgres can't answer fails with a 500, which the SLO counts, not ${status}`);
      assert.ok(ms >= 150 && ms < 1_000, `it failed after ${ms} ms, not about the 200 ms deadline`);
    } finally {
      await app.close();
    }
  }
  const deadline = postgresTimeouts(200);
  assert.deepEqual(deadline, { connectionTimeoutMillis: 200, query_timeout: 200, Client: ClosingClient }, `postgresTimeouts(200) returned ${inspect(deadline)}, not { connectionTimeoutMillis: 200, query_timeout: 200, Client: ClosingClient }: both deadlines are ms, and nothing else in the pool changes`);
  for (const unset of [0, undefined, -1]) {
    assert.deepEqual(postgresTimeouts(unset), {}, `postgresTimeouts(${unset}) changed the pool: without DB_TIMEOUT_MS, or with 0 or less, it returns {}, so the app waits exactly as before`);
  }

  const options = postgresTimeouts(200);
  const fake = await fakePostgres('after-startup');
  const pool = new pg.Pool({ connectionString: fake.url, max: 1, ...options });
  pool.on('error', () => {});
  try {
    fake.answering = true;
    await pool.query('SELECT 1');
    await sleep(20);
    await pool.query('SELECT 1');
    assert.equal(fake.opened, 1, `two queries on a healthy Postgres opened ${fake.opened} connections, not 1: the pool should keep one that works`);
    fake.answering = false;
    const client = await pool.connect();
    await assert.rejects(client.query('BEGIN'), /Query read timeout/, 'a query with no answer times out on the client');
    const rollback = Date.now();
    await assert.rejects(client.query('ROLLBACK'));
    const waited = Date.now() - rollback;
    client.release(); // without the error, as code that forgets it would
    assert.ok(waited < 100, `the ROLLBACK after the BEGIN that timed out waited ${waited} ms: the connection still waits for the BEGIN's answer, so each later query on it waits out a deadline of its own. Make ClosingClient the pool's Client, which closes it at once`);
    for (let i = 0; i < 50 && fake.closed === 0; i++) await sleep(10);
    assert.equal(fake.closed, 1, "the connection whose BEGIN timed out went back to the pool: Postgres may still run that BEGIN, and leave a transaction open on it for the next caller's writes. Make ClosingClient the pool's Client");
    fake.answering = true;
    await pool.query('SELECT 1');
    assert.equal(fake.opened, 2, 'the next query opens a new connection');
  } finally {
    fake.close();
    await Promise.race([pool.end(), sleep(1_000)]);
  }

  // server.mjs: DB_TIMEOUT_MS reaches the pool, and without it nothing changes.
  const started = await Promise.allSettled([
    fakePostgres('silent').then((f) => serverOn(f, { DB_TIMEOUT_MS: '400' })),
    fakePostgres('silent').then((f) => serverOn(f, {})),
  ]);
  const failed = started.find((s) => s.status === 'rejected');
  if (failed) {
    await Promise.all(started.map((s) => s.value?.stop()));
    throw failed.reason;
  }
  const [timed, untimed] = started.map((s) => s.value);
  try {
    const [withDeadline, without] = await Promise.all([request(timed.url, 3_000), request(untimed.url, 3_000)]);
    assert.equal(withDeadline.status, 500, `server.mjs with DB_TIMEOUT_MS=400 ${withDeadline.status === 'waiting' ? 'was still waiting after 3 s' : `answered ${withDeadline.status}`} on a Postgres that never answers, not a 500 after about 400 ms: build its pool with ...postgresTimeouts(Number(process.env.DB_TIMEOUT_MS ?? 0))`);
    assert.ok(withDeadline.ms >= 350 && withDeadline.ms < 1_000, `server.mjs with DB_TIMEOUT_MS=400 took ${withDeadline.ms} ms to fail, not about 400 ms: pass the variable's value to postgresTimeouts as it is`);
    assert.equal(without.status, 'waiting', `server.mjs without DB_TIMEOUT_MS answered ${without.status} after ${without.ms} ms, within 3 s: unset, the pool waits exactly as before, with no deadline at all`);
  } finally {
    await Promise.all([timed.stop(), untimed.stop()]);
  }
});
