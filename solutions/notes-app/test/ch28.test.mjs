import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { createConcurrencyLimit, concurrencyLimit, defaultPriority, Overloaded } from '../concurrency-limit.mjs';
import { backoffDelay, retryAfterMs, fetchWithRetry } from '../backoff.mjs';
import { createScaler } from '../scaler.mjs';
import { fakeAuth } from './helpers.mjs';

const servers = [];
after(() => servers.forEach((server) => server.closeAllConnections?.() ?? server.close()));

async function listen(app) {
  const server = app.listen(0);
  await once(server, 'listening');
  servers.push(server);
  return `http://localhost:${server.address().port}`;
}

// A store whose reads and writes wait until the test opens the gate, so requests stay in flight.
function gatedStore() {
  const store = createMemoryStore();
  let open;
  let opened = new Promise((resolve) => (open = resolve));
  const wait = (fn) => async (...args) => {
    await opened;
    return fn(...args);
  };
  return {
    store: { ...store, list: wait(store.list), get: wait(store.get), create: wait(store.create) },
    open: () => open(),
  };
}

// 'ok' if the promise settles within 10 ms, else 'waiting'.
const soon = (promise) => Promise.race([promise.then(() => 'ok'), sleep(10).then(() => 'waiting')]);
const pick = ({ copies, reason }) => ({ copies, reason });
// A request that should be shed at once, or within maxWaitMs, fails the test after `ms` instead of hanging.
const within = (ms, promise, what) => Promise.race([promise, sleep(ms).then(() => assert.fail(`${what}: no answer within ${ms} ms`))]);

test('at most `limit` requests run at once; the next waits for a free slot', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 2, maxWaitMs: 1_000 });
  const a = await limiter.acquire('normal');
  await limiter.acquire('normal');
  let third = false;
  const waiting = limiter.acquire('normal').then((release) => {
    third = true;
    return release;
  });
  await sleep(10);
  assert.equal(third, false, 'the third request waits');
  assert.deepEqual(limiter.stats().waiting, { critical: 0, normal: 1, low: 0 });
  a();
  (await waiting)();
  assert.equal(third, true, 'a released slot goes to the waiter');
  a(); // releasing twice frees one slot, not two
  assert.equal(limiter.stats().inFlight, 1);
});

test('a freed slot goes to the highest priority first, and in arrival order within a priority', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 1, maxWaitMs: 1_000, queueLimits: { critical: 10, normal: 10, low: 10 } });
  let release = await limiter.acquire('critical');
  const order = [];
  const releases = {};
  const ask = (priority, name) => limiter.acquire(priority).then((r) => {
    order.push(name);
    releases[name] = r;
  });
  ask('normal', 'normal 1');
  ask('low', 'low 1');
  ask('critical', 'critical 1');
  ask('normal', 'normal 2');
  for (let i = 0; i < 4; i++) {
    release(); // each release lets exactly one waiter in
    await sleep(1);
    release = releases[order.at(-1)];
  }
  assert.deepEqual(order, ['critical 1', 'normal 1', 'normal 2', 'low 1']);
});

test('reserved slots are kept for critical requests', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 3, reserved: 1, maxWaitMs: 50 });
  await limiter.acquire('normal');
  await limiter.acquire('normal');
  const thirdNormal = limiter.acquire('normal');
  const critical = limiter.acquire('critical');
  assert.equal(await soon(critical), 'ok', 'a critical request takes the reserved slot at once');
  await assert.rejects(thirdNormal, (err) => err instanceof Overloaded && err.reason === 'waited too long', 'a normal one may not');
  assert.deepEqual(limiter.stats().shed, { critical: 0, normal: 1, low: 0 });
});

test('a low-priority request is shed at once when there is no free slot', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 1 });
  await limiter.acquire('critical');
  await assert.rejects(limiter.acquire('low'), (err) => err instanceof Overloaded && err.reason === 'queue full');
  const tooMany = createConcurrencyLimit({ limit: 1, queueLimits: { critical: 1, normal: 1, low: 0 }, maxWaitMs: 1_000 });
  await tooMany.acquire('critical');
  const queued = tooMany.acquire('normal');
  await assert.rejects(tooMany.acquire('normal'), (err) => err.reason === 'queue full', 'a full queue sheds the next one');
  assert.equal(tooMany.stats().waiting.normal, 1);
  queued.catch(() => {});
});

test('a waiter whose client goes away leaves the queue, and every slot comes back', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 1, maxWaitMs: 1_000 });
  const release = await limiter.acquire('critical');
  const controller = new AbortController();
  const waiting = limiter.acquire('normal', { signal: controller.signal });
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(limiter.stats().waiting.normal, 0);
  release();
  assert.equal(limiter.stats().inFlight, 0);
});

test('the notes app sheds low-priority requests first, and still serves writes and /health', { timeout: 5_000 }, async (t) => {
  const { store, open } = gatedStore();
  t.after(open);
  const limiter = createConcurrencyLimit({ limit: 2, reserved: 1, maxWaitMs: 50 });
  const base = await listen(createApp({ store, auth: fakeAuth(), log: () => {}, concurrency: concurrencyLimit({ limiter }) }));
  const list = fetch(`${base}/notes`); // low: takes the one unreserved slot, and waits at the gate
  await sleep(20);
  const shedList = await within(1_000, fetch(`${base}/notes?tag=work`), 'a second list, with every slot for it taken');
  assert.equal(shedList.status, 503, 'a second list is shed at once');
  assert.ok(['1', '2', '3'].includes(shedList.headers.get('retry-after')), `Retry-After ${shedList.headers.get('retry-after')}`);
  assert.deepEqual(await shedList.json(), { error: { code: 'overloaded', message: 'The service is busy. Try again in a moment.' } });
  const waits = new Set();
  for (let i = 0; i < 20; i++) waits.add((await within(1_000, fetch(`${base}/notes`), 'a shed list')).headers.get('retry-after'));
  assert.ok(waits.size >= 2, `Retry-After varies, so refused clients don't return together: ${[...waits]}`);
  const write = fetch(`${base}/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Saved under load' }) });
  await sleep(20);
  assert.equal(limiter.stats().inFlight, 2, 'the write took the reserved slot');
  const read = await within(1_000, fetch(`${base}/notes/no-such-note`), 'a normal read, waiting for a slot');
  assert.equal(read.status, 503, 'a normal read waited 50 ms for a slot, then was shed');
  assert.equal((await fetch(`${base}/health`)).status, 200, 'the health check is never limited');
  open();
  assert.equal((await list).status, 200);
  assert.equal((await write).status, 201);
  await sleep(20);
  assert.equal(limiter.stats().inFlight, 0, 'every slot came back');
});

test('requests whose clients give up free their slots', { timeout: 5_000 }, async () => {
  const { store, open } = gatedStore();
  const limiter = createConcurrencyLimit({ limit: 1, maxWaitMs: 1_000 });
  const base = await listen(createApp({ store, auth: fakeAuth(), log: () => {}, concurrency: concurrencyLimit({ limiter }) }));
  const running = new AbortController();
  const queued = new AbortController();
  const a = fetch(`${base}/notes/x`, { signal: running.signal }).catch(() => 'aborted');
  await sleep(20);
  const b = fetch(`${base}/notes/y`, { signal: queued.signal }).catch(() => 'aborted');
  await sleep(20);
  assert.deepEqual(limiter.stats().waiting.normal, 1);
  queued.abort();
  running.abort();
  assert.equal(await a, 'aborted');
  assert.equal(await b, 'aborted');
  await sleep(50);
  assert.equal(limiter.stats().waiting.normal, 0, 'the queued request left the queue');
  assert.equal(limiter.stats().inFlight, 0, 'the running one gave its slot back');
  open();
  assert.equal((await fetch(`${base}/notes/z`)).status, 404, 'the next request runs');
});

test('without the concurrency option, createApp limits nothing', { timeout: 5_000 }, async () => {
  const { store, open } = gatedStore();
  const base = await listen(createApp({ store, auth: fakeAuth(), log: () => {} }));
  const requests = Array.from({ length: 30 }, () => fetch(`${base}/notes`));
  await sleep(20);
  open();
  const statuses = await Promise.all(requests.map(async (r) => (await r).status));
  assert.deepEqual([...new Set(statuses)], [200]);
});

test('defaultPriority: sign-in and writes are critical, one note is normal, the rest are low', () => {
  const req = (method, path) => ({ method, path });
  assert.equal(defaultPriority(req('POST', '/auth/login')), 'critical');
  assert.equal(defaultPriority(req('POST', '/notes')), 'critical');
  assert.equal(defaultPriority(req('DELETE', '/notes/abc')), 'critical');
  assert.equal(defaultPriority(req('GET', '/notes/abc')), 'normal');
  assert.equal(defaultPriority(req('GET', '/notes')), 'low');
  assert.equal(defaultPriority(req('POST', '/imports')), 'low');
  assert.equal(defaultPriority(req('GET', '/jobs/1')), 'low');
});

test('backoffDelay is full jitter: random below an exponential ceiling, capped', () => {
  const at = (r, attempt) => backoffDelay(attempt, { baseMs: 100, capMs: 1_000, random: () => r });
  assert.equal(at(0, 3), 0);
  assert.equal(at(0.5, 0), 50);
  assert.equal(at(0.5, 2), 200);
  assert.equal(at(0.999, 10), 999, 'never above the cap');
  const spread = new Set(Array.from({ length: 200 }, () => backoffDelay(3, { baseMs: 100, capMs: 10_000 })));
  assert.ok(spread.size > 100, 'two clients rarely wait the same time');
  assert.ok([...spread].every((ms) => ms >= 0 && ms < 800));
});

test('retryAfterMs reads seconds and HTTP dates', () => {
  const now = Date.parse('2027-08-01T12:00:00Z');
  assert.equal(retryAfterMs('3', now), 3_000);
  assert.equal(retryAfterMs('Sun, 01 Aug 2027 12:00:05 GMT', now), 5_000);
  assert.equal(retryAfterMs('Sun, 01 Aug 2027 11:59:00 GMT', now), 0);
  assert.equal(retryAfterMs(null, now), null);
  assert.equal(retryAfterMs('soon', now), null);
});

test('fetchWithRetry waits at least Retry-After, plus jitter, and gives up after `retries`', { timeout: 5_000 }, async () => {
  const calls = [];
  const waits = [];
  const answers = [503, 429, 200];
  const send = async (url, init) => {
    calls.push(init.method ?? 'GET');
    return new Response('{}', { status: answers.shift() ?? 503, headers: { 'retry-after': '2' } });
  };
  const options = { fetch: send, sleep: async (ms) => waits.push(ms), random: () => 0.5, baseMs: 100 };
  const res = await fetchWithRetry('http://x/notes', {}, options);
  assert.equal(res.status, 200);
  assert.deepEqual(waits, [2_050, 2_100], 'Retry-After plus half of 100 ms, then half of 200 ms');
  waits.length = 0;
  answers.push(503, 503, 503, 503, 503);
  const last = await fetchWithRetry('http://x/notes', {}, { ...options, retries: 2 });
  assert.equal(last.status, 503, 'after 2 retries, the last answer comes back');
  assert.equal(waits.length, 2);
});

test('fetchWithRetry retries a POST only when it carries an Idempotency-Key', { timeout: 5_000 }, async () => {
  let calls = 0;
  const send = async () => {
    calls++;
    return new Response('', { status: 503 });
  };
  const options = { fetch: send, sleep: async () => {}, retries: 3 };
  await fetchWithRetry('http://x/notes', { method: 'POST' }, options);
  assert.equal(calls, 1, 'a POST that may have run is not sent again');
  calls = 0;
  await fetchWithRetry('http://x/notes', { method: 'POST', headers: { 'Idempotency-Key': 'k1' } }, options);
  assert.equal(calls, 4, 'with a key, the server runs it once however often it arrives');
  calls = 0;
  const failing = async () => {
    calls++;
    throw new TypeError('fetch failed');
  };
  await assert.rejects(fetchWithRetry('http://x/notes', {}, { ...options, fetch: failing }), /fetch failed/);
  assert.equal(calls, 4, 'a network error on a GET is retried, then thrown');
});

// The scaler on simulated time: one decision every 15 seconds, and the copies change at once.
const MIN = 60_000;
const at = (hh, mm) => Date.UTC(2027, 9, 24, hh, mm);
function simulate(scaler, { from, to, load, copies = 3, onTick }) {
  const log = [];
  for (let now = from; now <= to; now += 15_000) {
    onTick?.(now);
    const decision = scaler.decide({ now, current: copies, rps: load(now) });
    copies = decision.copies;
    log.push({ now, ...decision });
  }
  return { log, copies, atTime: (t) => log.findLast((d) => d.now <= t) };
}
const final = { name: 'final', start: at(14, 0), end: at(17, 30), copies: 12, leadMs: 30 * MIN, graceMs: 15 * MIN };

test('the scaler scales up before a scheduled match, whatever the load', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, schedule: [final] });
  const run = simulate(scaler, { from: at(13, 0), to: at(14, 0), load: () => 50 });
  assert.deepEqual(pick(run.atTime(at(13, 29))), { copies: 3, reason: 'minimum' });
  assert.deepEqual(pick(run.atTime(at(13, 30))), { copies: 12, reason: 'scheduled: final' }, '30 minutes ahead');
});

test('the scaler follows the load up at once, up to max', () => {
  const scaler = createScaler({ min: 3, max: 20, perCopy: 100 });
  assert.deepEqual(scaler.decide({ now: at(15, 0), current: 3, rps: 1_250 }), { copies: 13, reason: 'load' });
  assert.deepEqual(scaler.decide({ now: at(15, 0) + 15_000, current: 13, rps: 5_000 }), { copies: 20, reason: 'load' });
});

test('after a sudden drop, it holds, then steps down slowly, never below the match floor until the grace ends', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, schedule: [final], cooldownMs: 10 * MIN, stepDownEveryMs: 2 * MIN });
  // 2,000 requests a second through the match; at 17:00 the result is all but decided, and 90% of viewers leave.
  const load = (now) => (now >= at(14, 0) && now < at(17, 0) ? 2_000 : 200);
  const run = simulate(scaler, { from: at(13, 0), to: at(18, 30), load });
  assert.equal(run.atTime(at(16, 59)).copies, 20, 'load needed 20 during the match');
  assert.equal(run.atTime(at(17, 9)).copies, 20, 'no copy goes for the 10-minute cooldown');
  const steps = run.log.filter((d) => d.now >= at(17, 0) && d.now < at(17, 45)).map((d) => d.copies);
  assert.deepEqual(steps.filter((c, i) => c !== steps[i - 1]), [20, 19, 18, 17, 16, 15, 14, 13, 12], 'one copy every 2 minutes, down to the floor');
  assert.equal(run.atTime(at(17, 44)).copies, 12, 'the floor holds until the grace period ends at 17:45');
  assert.equal(run.atTime(at(17, 46)).copies, 11, 'then the steps go on');
  assert.equal(run.copies, 3, 'by 18:30 it is back to the minimum');
  assert.ok(run.log.every((d, i) => i === 0 || d.copies >= run.log[i - 1].copies - 1), 'never more than one copy at a time');
});

test('a surge during the step-down gets every copy back at once', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, schedule: [final] });
  const load = (now) => (now >= at(14, 0) && now < at(17, 20) ? 2_000 : now >= at(17, 40) && now < at(17, 50) ? 2_500 : 200);
  const run = simulate(scaler, { from: at(13, 0), to: at(18, 0), load });
  assert.ok(run.atTime(at(17, 39)).copies < 20);
  assert.deepEqual(pick(run.atTime(at(17, 40))), { copies: 25, reason: 'load' });
});

test('a warning with seconds to spare scales up at once, and lasts as long as it said', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, cooldownMs: 5 * MIN, stepDownEveryMs: 15_000, stepDown: 5 });
  const run = simulate(scaler, {
    from: at(15, 0), to: at(15, 30), copies: 3, load: () => 300,
    onTick: (now) => now === at(15, 2) && scaler.warn({ now, copies: 18, forMs: 10 * MIN }),
  });
  assert.deepEqual(pick(run.atTime(at(15, 2))), { copies: 18, reason: 'warning' });
  assert.equal(run.atTime(at(15, 11)).copies, 18, 'held for the warning');
  assert.equal(run.atTime(at(15, 12)).copies, 13, 'then down in steps, after its cooldown');
  assert.equal(run.copies, 3);
});

test('a brief dip in load does not make the scaler flap', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, cooldownMs: 10 * MIN });
  const load = (now) => (now >= at(15, 10) && now < at(15, 13) ? 300 : 1_000);
  const run = simulate(scaler, { from: at(15, 0), to: at(15, 30), copies: 10, load });
  assert.ok(run.log.every((d) => d.copies === 10), `copies: ${[...new Set(run.log.map((d) => d.copies))]}`);
});
