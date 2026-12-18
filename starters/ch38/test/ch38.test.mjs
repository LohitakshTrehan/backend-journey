// Chapter 38: timeouts, a retry budget, a circuit breaker and a bulkhead, the cache behind a breaker,
// and an SLO's error budget with burn-rate alerts. No Postgres or Redis: fake clocks and fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { getEventListeners } from 'node:events';
import { withTimeout, createRetryBudget, createCircuitBreaker, createBulkhead, resilient } from '../resilience.mjs';
import { guardRedis } from '../guard-redis.mjs';
import { createCachedStore } from '../cache.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { errorBudget, burnRate, createSloMonitor, MINUTE, HOUR, DAY } from '../slo.mjs';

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

test('a slow burn at twice the allowance opens a ticket after about 36 hours, and never pages', { timeout: 60_000 }, () => {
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
