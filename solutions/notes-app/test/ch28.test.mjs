import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { createConcurrencyLimit, concurrencyLimit, defaultPriority, Overloaded } from '../concurrency-limit.mjs';
import { backoffDelay, retryAfterMs, fetchWithRetry, pause } from '../backoff.mjs';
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
// Polls until check() is true, so a test waits for a request to arrive however busy the machine is.
async function until(check, what, ms = 2_000) {
  for (const end = Date.now() + ms; !check(); await sleep(5)) {
    if (Date.now() > end) assert.fail(`${what}: not within ${ms} ms`);
  }
}

test('at most `limit` requests run at once; the next waits for a free slot', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 2, maxWaitMs: 300 });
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
  await sleep(350); // past the third request's maxWaitMs: its wait ended when it got its slot
  assert.deepEqual(limiter.stats().shed, { critical: 0, normal: 0, low: 0 }, 'a request that got a slot is never counted as shed');
  assert.deepEqual(limiter.stats().admitted, { critical: 0, normal: 3, low: 0 });
  const patient = createConcurrencyLimit({ limit: 1, maxWaitMs: 2_000 });
  const busy = await patient.acquire('normal');
  const later = patient.acquire('normal').catch((err) => err);
  await sleep(150);
  busy();
  assert.equal(typeof (await later), 'function', 'with a maxWaitMs of 2,000, a slot that comes free after 150 ms is in time');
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
  // The slot is the waiter's as soon as it's released: a request that arrives next finds it taken.
  const handed = createConcurrencyLimit({ limit: 1, maxWaitMs: 1_000 });
  const first = await handed.acquire('low');
  const save = handed.acquire('critical');
  first();
  await assert.rejects(handed.acquire('low'), Overloaded, 'a list that arrives just after the release must not take the slot from the save that waited');
  (await save)();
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
  // When a slot frees, the reserved slots still count: a waiting critical request may use every slot...
  const freed = createConcurrencyLimit({ limit: 2, reserved: 1, maxWaitMs: 200 });
  const normal = await freed.acquire('normal');
  await freed.acquire('critical');
  const waitingCritical = freed.acquire('critical');
  normal();
  assert.equal(await soon(waitingCritical), 'ok', 'a freed slot goes to the waiting critical request, which may use every slot');
  // ...and a waiting normal one may not take a reserved slot that a critical request gave back.
  const kept = createConcurrencyLimit({ limit: 3, reserved: 1, maxWaitMs: 50 });
  await kept.acquire('normal');
  await kept.acquire('normal');
  const criticalRelease = await kept.acquire('critical');
  const waitingNormal = kept.acquire('normal');
  criticalRelease();
  assert.equal(await soon(kept.acquire('critical')), 'ok', 'a freed reserved slot is never handed to a normal waiter');
  await assert.rejects(waitingNormal, (err) => err instanceof Overloaded && err.reason === 'waited too long');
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
  assert.deepEqual(tooMany.stats().shed, { critical: 0, normal: 1, low: 0 }, 'a request shed for a full queue is counted');
  const save = tooMany.acquire('critical');
  assert.deepEqual(tooMany.stats().waiting, { critical: 1, normal: 1, low: 0 }, "each priority has a queue of its own: a waiting read doesn't take a save's place");
  queued.catch(() => {});
  save.catch(() => {});
  const partly = createConcurrencyLimit({ limit: 1, queueLimits: { critical: 5 } });
  await partly.acquire('critical');
  await assert.rejects(partly.acquire('low'), (err) => err.reason === 'queue full', 'a queue limit left out keeps its default: 0 for low');
});

test('a waiter whose client goes away leaves the queue, and every slot comes back', { timeout: 5_000 }, async () => {
  const limiter = createConcurrencyLimit({ limit: 1, maxWaitMs: 50 });
  const release = await limiter.acquire('critical');
  const controller = new AbortController();
  const waiting = limiter.acquire('normal', { signal: controller.signal });
  controller.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(limiter.stats().waiting.normal, 0);
  await sleep(80); // past its maxWaitMs: the abort stopped its timer, so the timer counts nothing
  assert.deepEqual(limiter.stats().shed, { critical: 0, normal: 0, low: 0 }, 'a request whose client left was not shed, then or later');
  const late = limiter.acquire('normal', { signal: AbortSignal.abort() });
  assert.equal(limiter.stats().waiting.normal, 0, 'a request whose client has already gone never joins the queue');
  await assert.rejects(late, { name: 'AbortError' });
  release();
  assert.equal(limiter.stats().inFlight, 0);
});

test('the notes app sheds low-priority requests first, and still serves writes and /health', { timeout: 5_000 }, async (t) => {
  const { store, open } = gatedStore();
  t.after(open);
  const limiter = createConcurrencyLimit({ limit: 2, reserved: 1, maxWaitMs: 50 });
  // An auth router with a sign-in route of its own, to check that the limiter runs before it.
  const auth = { ...fakeAuth(), router: express.Router().post('/auth/login', (req, res) => res.json({ ok: true })) };
  let attempts = 0; // what Chapter 27's sign-in limit would count
  const rateLimit = { login: (req, res, next) => { attempts++; next(); } };
  const base = await listen(createApp({ store, auth, rateLimit, log: () => {}, concurrency: concurrencyLimit({ limiter }) }));
  const list = fetch(`${base}/notes`); // low: takes the one unreserved slot, and waits at the gate
  await until(() => limiter.stats().inFlight === 1, 'the list took a slot');
  const shedList = await within(1_000, fetch(`${base}/notes?tag=work`), 'a second list, with every slot for it taken');
  assert.equal(shedList.status, 503, 'a second list is shed at once');
  assert.ok(['1', '2', '3'].includes(shedList.headers.get('retry-after')), `Retry-After ${shedList.headers.get('retry-after')}`);
  assert.deepEqual(await shedList.json(), { error: { code: 'overloaded', message: 'The service is busy. Try again in a moment.' } });
  const waits = new Set();
  for (let i = 0; i < 20; i++) {
    const wait = (await within(1_000, fetch(`${base}/notes`), 'a shed list')).headers.get('retry-after');
    assert.ok(['1', '2', '3'].includes(wait), `Retry-After ${wait}: 1 to 3 seconds`);
    waits.add(wait);
  }
  assert.ok(waits.size >= 2, `Retry-After varies, so refused clients don't return together: ${[...waits]}`);
  const write = fetch(`${base}/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Saved under load' }) });
  await until(() => limiter.stats().inFlight === 2, 'the write took the reserved slot');
  const read = await within(1_000, fetch(`${base}/notes/no-such-note`), 'a normal read, waiting for a slot');
  assert.equal(read.status, 503, 'a normal read waited 50 ms for a slot, then was shed');
  const login = await within(1_000, fetch(`${base}/auth/login`, { method: 'POST' }), 'a sign-in, with every slot taken');
  assert.equal(login.status, 503, 'sign-in waits for a slot too: the limiter runs before the auth routes');
  assert.equal(attempts, 0, "and before Chapter 27's sign-in limit: a sign-in that was shed must not use up one of the user's tries");
  assert.equal((await fetch(`${base}/health`)).status, 200, 'the health check is never limited');
  open();
  assert.equal((await list).status, 200);
  assert.equal((await write).status, 201);
  await until(() => limiter.stats().inFlight === 0, 'every slot came back');
  const taken = createConcurrencyLimit({ limit: 1 });
  await taken.acquire('critical');
  const slow = await listen(createApp({ store: createMemoryStore(), auth: fakeAuth(), log: () => {}, concurrency: concurrencyLimit({ limiter: taken, retryAfterSeconds: () => 7 }) }));
  assert.equal((await within(1_000, fetch(`${slow}/notes`), 'a shed list')).headers.get('retry-after'), '7', 'the retryAfterSeconds option decides Retry-After');
  // Any other error from the limiter is a bug, not load: it reaches the error handler as a 500.
  const errors = [];
  const unknown = concurrencyLimit({ limiter: createConcurrencyLimit({ limit: 1 }), priorityOf: () => 'urgent' });
  const buggy = await listen(createApp({ store: createMemoryStore(), auth: fakeAuth(), log: (line) => errors.push(String(line)), concurrency: unknown }));
  const broken = await within(1_000, fetch(`${buggy}/notes`), 'a request with a priority the limiter does not know');
  assert.equal(broken.status, 500, 'an unknown priority is a bug to fix, not a request to shed');
  assert.ok(errors.some((line) => line.includes('unknown priority urgent')), `the error handler logged it: ${JSON.stringify(errors)}`);
});

test('requests whose clients give up free their slots', { timeout: 5_000 }, async () => {
  const { store, open } = gatedStore();
  const limiter = createConcurrencyLimit({ limit: 1, maxWaitMs: 1_000 });
  const logs = [];
  const base = await listen(createApp({ store, auth: fakeAuth(), log: (line) => logs.push(String(line)), concurrency: concurrencyLimit({ limiter }) }));
  const running = new AbortController();
  const queued = new AbortController();
  const a = fetch(`${base}/notes/x`, { signal: running.signal }).catch(() => 'aborted');
  await until(() => limiter.stats().inFlight === 1, 'the first request took the slot');
  const b = fetch(`${base}/notes/y`, { signal: queued.signal }).catch(() => 'aborted');
  await until(() => limiter.stats().waiting.normal === 1, 'the second request queued');
  queued.abort();
  assert.equal(await b, 'aborted');
  // Well before its 1-second wait runs out: the abort, not the timeout, takes it out of the queue.
  await until(() => limiter.stats().waiting.normal === 0, 'the queued request left the queue when its client went away', 500);
  assert.equal(limiter.stats().inFlight, 1, 'while the running one still holds its slot');
  running.abort();
  assert.equal(await a, 'aborted');
  await until(() => limiter.stats().inFlight === 0, 'the running one gave its slot back');
  open();
  assert.equal((await fetch(`${base}/notes/z`)).status, 404, 'the next request runs');
  assert.deepEqual(logs.filter((line) => /AbortError|went away/.test(line)), [], 'a client that left is not an error to log');
  // A limiter can grant a slot just as its client leaves: the middleware gives it straight back.
  let grant;
  let signal;
  let ran = 0;
  const released = [];
  const slow = { acquire: (priority, options) => new Promise((resolve) => ((signal = options.signal), (grant = () => resolve(() => released.push(priority))))) };
  const store2 = { ...createMemoryStore(), get: async () => (ran++, null) };
  const late = await listen(createApp({ store: store2, auth: fakeAuth(), log: () => {}, concurrency: concurrencyLimit({ limiter: slow }) }));
  const leaving = new AbortController();
  const gone = fetch(`${late}/notes/q`, { signal: leaving.signal }).catch(() => 'aborted');
  await until(() => signal, 'the request asked for a slot');
  leaving.abort();
  assert.equal(await gone, 'aborted');
  await until(() => signal.aborted, 'the server saw its client go');
  grant();
  await until(() => released.length === 1, 'a slot granted after its client left came straight back', 500);
  assert.equal(ran, 0, 'and the route never ran');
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
  assert.equal(defaultPriority(req('POST', '/notes/import')), 'low', "Chapter 7's import fetches a page: low, like Chapter 9's");
  assert.equal(defaultPriority(req('GET', '/auth/me')), 'normal');
  assert.equal(defaultPriority(req('HEAD', '/auth/me')), 'normal', 'a HEAD reads, like the GET it mirrors');
  assert.equal(defaultPriority(req('HEAD', '/notes/abc')), 'normal');
  assert.equal(defaultPriority(req('OPTIONS', '/notes')), 'critical', 'a preflight goes with its write');
  for (const path of ['/', '/index.html']) assert.equal(defaultPriority(req('GET', path)), 'low', `${path} is a static file`);
  // Express ignores case and one slash at the end, so these reach the same routes and need the same priority.
  for (const path of ['/notes/import/', '/Notes/Import', '/IMPORTS/']) assert.equal(defaultPriority(req('POST', path)), 'low', `POST ${path} is an import, and must not take the slots kept for saves`);
  for (const path of ['/notes/abc/', '/NOTES/abc', '/auth/me/']) assert.equal(defaultPriority(req('GET', path)), 'normal', `GET ${path}`);
  assert.equal(defaultPriority(req('GET', '/notes/')), 'low', 'a slash at the end of a list is not one note');
});

test('backoffDelay is full jitter: random below an exponential ceiling, capped', () => {
  const at = (r, attempt) => backoffDelay(attempt, { baseMs: 100, capMs: 1_000, random: () => r });
  assert.equal(at(0, 3), 0);
  assert.equal(at(0.5, 0), 50);
  assert.equal(at(0.5, 2), 200);
  assert.equal(at(0.999, 10), 999, 'never above the cap');
  assert.equal(at(0.9999, 10), 999, 'nor at it: rounded down');
  const spread = new Set(Array.from({ length: 200 }, () => backoffDelay(3, { baseMs: 100, capMs: 10_000 })));
  assert.ok(spread.size > 100, 'two clients rarely wait the same time');
  assert.ok([...spread].every((ms) => ms >= 0 && ms < 800));
  const told = (r, attempt) => backoffDelay(attempt, { baseMs: 100, capMs: 10_000, random: () => r, atLeastMs: 2_000 });
  assert.equal(told(0.5, 0), 1_000, 'told to wait 2 s, the jitter spreads over 2 s, not 100 ms');
  assert.equal(told(0.5, 6), 3_200, 'unless the exponential ceiling is longer: 6,400 ms');
  assert.equal(told(0.9999, 10), 9_999, 'still below the cap');
});

test('retryAfterMs reads seconds and HTTP dates', () => {
  const now = Date.parse('2027-08-01T12:00:00Z');
  assert.equal(retryAfterMs('3', now), 3_000);
  assert.equal(retryAfterMs('Sun, 01 Aug 2027 12:00:05 GMT', now), 5_000);
  assert.equal(retryAfterMs('Sun, 01 Aug 2027 11:59:00 GMT', now), 0);
  assert.equal(retryAfterMs(null, now), null);
  assert.equal(retryAfterMs('soon', now), null);
  assert.equal(retryAfterMs('1.5', now), null, 'not whole seconds, and not a date');
  assert.equal(retryAfterMs('-1', now), null);
  const zone = process.env.TZ;
  process.env.TZ = 'Asia/Kolkata'; // the asctime form has no zone, and means GMT wherever the client runs
  try {
    assert.equal(retryAfterMs('Sun Aug  1 12:00:05 2027', now), 5_000);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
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
  assert.deepEqual(waits, [3_000, 3_000], 'Retry-After of 2 s, plus half of 2 s: jitter spread over Retry-After, which is longer than 100 or 200 ms');
  waits.length = 0;
  answers.push(503, 503, 503, 503, 503);
  const last = await fetchWithRetry('http://x/notes', {}, { ...options, retries: 2 });
  assert.equal(last.status, 503, 'after 2 retries, the last answer comes back');
  assert.equal(await last.text(), '{}', 'with its body unread, so the caller can see why it failed');
  assert.equal(waits.length, 2);
  waits.length = 0;
  calls.length = 0;
  answers.length = 0;
  answers.push(503, 503, 503, 503);
  await fetchWithRetry('http://x/notes', {}, options);
  assert.equal(calls.length, 3, 'by default, 2 retries: three attempts in all');
  waits.length = 0;
  answers.length = 0;
  answers.push(200);
  const day = async (url, init) => (answers.length === 1 && !waits.length ? new Response('', { status: 503, headers: { 'retry-after': '86400' } }) : send(url, init));
  await fetchWithRetry('http://x/notes', {}, { ...options, fetch: day });
  assert.deepEqual(waits, [30_000], 'a Retry-After of a day waits capMs, plus jitter spread over capMs');
  waits.length = 0;
  answers.push(503, 503, 200);
  const silent = async () => new Response('{}', { status: answers.shift() });
  await fetchWithRetry('http://x/notes', {}, { ...options, fetch: silent });
  assert.deepEqual(waits, [50, 100], 'without Retry-After, full jitter: half of 100 ms, then half of 200 ms');
  waits.length = 0;
  answers.push(503, 200);
  const dated = async () => new Response('{}', { status: answers.shift(), headers: { 'retry-after': 'Sun, 01 Aug 2027 12:00:05 GMT' } });
  await fetchWithRetry('http://x/notes', {}, { ...options, fetch: dated, now: () => Date.parse('2027-08-01T12:00:00Z') });
  assert.deepEqual(waits, [7_500], 'a date 5 s after now(), plus half of 5 s');
  // Against a real server: the 503's body is never read, so it's canceled, which frees its connection.
  let first = null;
  let closed = false;
  const base = await listen(express().get('/x', (req, res) => {
    if (first) return res.json({ ok: true });
    first = res;
    res.on('close', () => (closed = true));
    res.status(503).set('retry-after', '0').write('a body that never ends');
  }));
  assert.equal((await fetchWithRetry(`${base}/x`, {}, { sleep: async () => {} })).status, 200);
  await until(() => closed, 'the unread 503 body was canceled, and its response closed', 1_000);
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
  for (const headers of [new Headers({ 'Idempotency-Key': 'k2' }), [['idempotency-key', 'k3']], { 'idempotency-key': 'k4' }]) {
    calls = 0;
    await fetchWithRetry('http://x/notes', { method: 'POST', headers }, options);
    assert.equal(calls, 4, `the key counts however the headers are given: ${JSON.stringify([...new Headers(headers)])}`);
  }
  calls = 0;
  await fetchWithRetry('http://x/notes', { method: 'put' }, options);
  assert.equal(calls, 4, 'a lowercase put is a PUT, so it is retried');
  calls = 0;
  const failing = async () => {
    calls++;
    throw new TypeError('fetch failed');
  };
  await assert.rejects(fetchWithRetry('http://x/notes', {}, { ...options, fetch: failing }), /fetch failed/);
  assert.equal(calls, 4, 'a network error on a GET is retried, then thrown');
  calls = 0;
  await assert.rejects(fetchWithRetry('http://x/notes', { method: 'POST' }, { ...options, fetch: failing }), /fetch failed/);
  assert.equal(calls, 1, 'a POST with no answer may have run: it is not sent again');
  for (const [method, status] of [['GET', 404], ['GET', 408], ['GET', 500], ['PATCH', 503]]) {
    calls = 0;
    const answer = async () => {
      calls++;
      return new Response('', { status });
    };
    assert.equal((await fetchWithRetry('http://x/notes', { method }, { ...options, fetch: answer })).status, status);
    assert.equal(calls, 1, `${method} answered ${status}: not retried`);
  }
  for (const [method, status] of [['HEAD', 429], ['OPTIONS', 502], ['PUT', 503], ['DELETE', 504]]) {
    const sent = [];
    const answer = async (url, init) => {
      sent.push(init);
      return new Response(null, { status });
    };
    await fetchWithRetry('http://x/notes', { method, body: method === 'PUT' ? '{"title":"New"}' : undefined }, { ...options, fetch: answer });
    assert.equal(sent.length, 4, `${method} answered ${status}: retried`);
    if (method === 'PUT') assert.deepEqual(sent.map((init) => init.body), Array(4).fill('{"title":"New"}'), 'every attempt carries the body');
  }
  // A stream can be read only once, so a request that sends one is never retried: its first answer comes back.
  for (const body of [new Blob(['x']).stream(), Readable.from(['x'])]) {
    calls = 0;
    const res = await fetchWithRetry('http://x/notes', { method: 'PUT', body, duplex: 'half' }, options);
    assert.equal(res.status, 503);
    assert.equal(calls, 1, 'the first attempt used the stream up: it cannot be sent again');
  }
  // An answer whose body has already failed can't be canceled. The retry goes on.
  calls = 0;
  const broken = () => new ReadableStream({ start: (controller) => controller.error(new TypeError('terminated')) });
  const cutOff = async () => new Response(calls++ === 0 ? broken() : '{}', { status: calls === 1 ? 503 : 200 });
  assert.equal((await fetchWithRetry('http://x/notes', {}, { ...options, fetch: cutOff })).status, 200, 'an error from cancel() must not end the retries');
  calls = 0;
  const controller = new AbortController();
  controller.abort();
  const canceled = async (url, init) => {
    calls++;
    init.signal.throwIfAborted();
    return new Response('');
  };
  await assert.rejects(fetchWithRetry('http://x/notes', { signal: controller.signal }, { ...options, fetch: canceled }), { name: 'AbortError' });
  assert.equal(calls, 1, 'a request the caller canceled is not retried');
  // An abort during a wait ends the wait at once, with the default sleep: Retry-After asks for 2 s.
  calls = 0;
  const caller = new AbortController();
  const busy = async (url, init) => {
    calls++;
    init.signal.throwIfAborted();
    setTimeout(() => caller.abort(), 20); // the caller gives up 20 ms into the wait
    return new Response('', { status: 503, headers: { 'retry-after': '2' } });
  };
  await within(500, assert.rejects(fetchWithRetry('http://x/notes', { signal: caller.signal }, { fetch: busy }), { name: 'AbortError' }), 'an abort during the wait');
  assert.equal(calls, 1, 'and nothing was sent after the abort');
  await within(500, assert.rejects(pause(2_000, AbortSignal.abort()), { name: 'AbortError' }), 'a wait that begins after the abort');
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
  const small = createScaler({ min: 3, max: 10, perCopy: 100, schedule: [final] });
  assert.deepEqual(small.decide({ now: at(14, 0), current: 3, rps: 50 }), { copies: 10, reason: 'scheduled: final' }, 'never more than max, even for a match');
  const both = createScaler({ min: 3, max: 30, perCopy: 100, schedule: [final, { ...final, name: 'preview', copies: 8 }] });
  assert.deepEqual(both.decide({ now: at(14, 0), current: 3, rps: 50 }), { copies: 12, reason: 'scheduled: final' }, 'of two events at once, the bigger floor counts');
  // A schedule with a mistake is refused when the scaler starts, not ignored until the match.
  for (const mistake of [{ start: Date.parse('24/10/2027 14:00') }, { end: final.start }, { copies: 4.5 }, { leadMs: NaN }]) {
    assert.throws(() => createScaler({ min: 3, max: 30, perCopy: 100, schedule: [{ ...final, ...mistake }] }), { name: 'RangeError', message: /^final: / }, JSON.stringify(mistake));
  }
});

test('the scaler follows the load up at once, up to max', () => {
  const scaler = createScaler({ min: 3, max: 20, perCopy: 100 });
  assert.deepEqual(scaler.decide({ now: at(15, 0), current: 3, rps: 1_250 }), { copies: 13, reason: 'load' });
  assert.deepEqual(scaler.decide({ now: at(15, 0) + 15_000, current: 13, rps: 5_000 }), { copies: 20, reason: 'load' });
  assert.equal(scaler.decide({ now: at(15, 0) + 30_000, current: 3, rps: 1_201 }).copies, 13, '1,201 a second needs 13 copies of 100, rounded up');
  const covered = createScaler({ min: 3, max: 20, perCopy: 100 }).decide({ now: at(15, 0), current: 3, rps: 300 });
  assert.deepEqual(covered, { copies: 3, reason: 'minimum' }, 'load the minimum already covers is not the reason');
  const quick = createScaler({ min: 3, max: 30, perCopy: 100, cooldownMs: 0, stepDownEveryMs: 0, stepDown: 5 });
  assert.equal(quick.decide({ now: at(16, 0), current: 10, rps: 400 }).copies, 5, 'a step of 5');
  assert.equal(quick.decide({ now: at(16, 1), current: 5, rps: 400 }).copies, 4, 'and never below what the load needs');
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
  const stepTimes = run.log.filter((d, i) => i > 0 && d.copies < run.log[i - 1].copies && d.now < at(17, 45)).map((d) => d.now);
  assert.deepEqual(stepTimes.slice(1).map((t, i) => (t - stepTimes[i]) / MIN), [2, 2, 2, 2, 2, 2, 2], 'each step exactly 2 minutes after the last');
  assert.equal(run.atTime(at(17, 11)).reason, 'stepping down', 'between steps, the reason is the step-down, not the cooldown');
  assert.equal(run.atTime(at(17, 44)).copies, 12, 'the floor holds until the grace period ends at 17:45');
  assert.equal(run.atTime(at(17, 45)).copies, 11, 'and ends at 17:45 exactly');
  assert.equal(run.atTime(at(17, 46)).copies, 11, 'then the steps go on');
  assert.equal(run.copies, 3, 'by 18:30 it is back to the minimum');
  assert.ok(run.log.every((d, i) => i === 0 || d.copies >= run.log[i - 1].copies - 1), 'never more than one copy at a time');
  // After the drop, the load may still need more than the minimum: the scaler steps down to what it needs.
  const busier = simulate(createScaler({ min: 3, max: 30, perCopy: 100 }), { from: at(15, 0), to: at(18, 0), load: (now) => (now < at(16, 0) ? 2_000 : 500) });
  assert.equal(busier.copies, 5, 'two hours after the drop, 500 requests a second need 5 copies: only a load that needs every copy restarts the cooldown');
  // A scaler that has just started, after a crash say, doesn't know when the load last needed these copies.
  const restarted = simulate(createScaler({ min: 3, max: 30, perCopy: 100 }), { from: at(15, 0), to: at(15, 11), copies: 20, load: () => 200 });
  assert.deepEqual(pick(restarted.log[0]), { copies: 20, reason: 'cooldown' }, 'the first decision starts the cooldown');
  assert.equal(restarted.atTime(at(15, 9)).copies, 20, 'so no copy goes for 10 minutes');
  assert.equal(restarted.atTime(at(15, 10)).copies, 19);
});

test('a surge during the step-down gets every copy back at once', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, schedule: [final] });
  const load = (now) => (now >= at(14, 0) && now < at(17, 20) ? 2_000 : now >= at(17, 40) && now < at(17, 50) ? 2_500 : 200);
  const run = simulate(scaler, { from: at(13, 0), to: at(18, 0), load });
  assert.ok(run.atTime(at(17, 39)).copies < 20);
  assert.deepEqual(pick(run.atTime(at(17, 40))), { copies: 25, reason: 'load' });
  // Load that needs every copy again, right after a step, restarts the cooldown.
  const quick = createScaler({ min: 3, max: 30, perCopy: 100, cooldownMs: MIN, stepDownEveryMs: 2 * MIN });
  quick.decide({ now: at(18, 0), current: 10, rps: 1_000 });
  assert.deepEqual(quick.decide({ now: at(18, 1), current: 10, rps: 300 }), { copies: 9, reason: 'stepping down' });
  quick.decide({ now: at(18, 1) + 15_000, current: 9, rps: 900 });
  assert.deepEqual(quick.decide({ now: at(18, 1) + 30_000, current: 9, rps: 300 }), { copies: 9, reason: 'cooldown' }, 'the load needed every copy 15 s ago');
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
  // A warning shorter than the cooldown: the cooldown counts from the scale-up, so the copies stay a while.
  const brief = createScaler({ min: 3, max: 30, perCopy: 100, cooldownMs: 5 * MIN, stepDownEveryMs: 15_000 });
  brief.decide({ now: at(15, 0), current: 5, rps: 300 }); // an hour before, so the cooldown from its start is long over
  brief.warn({ now: at(16, 0), copies: 18, forMs: 2 * MIN });
  assert.deepEqual(brief.decide({ now: at(16, 0), current: 5, rps: 300 }), { copies: 18, reason: 'warning' });
  assert.deepEqual(brief.decide({ now: at(16, 3), current: 18, rps: 300 }), { copies: 18, reason: 'cooldown' }, 'the warning is over, but the scale-up was 3 minutes ago');
  assert.deepEqual(brief.decide({ now: at(16, 5), current: 18, rps: 300 }), { copies: 17, reason: 'stepping down' });
  // Two warnings, and a warning during a match: the bigger floor counts, whichever came last.
  const two = createScaler({ min: 3, max: 30, perCopy: 100, schedule: [final] });
  two.warn({ now: at(12, 0), copies: 18, forMs: 30 * MIN });
  two.warn({ now: at(12, 1), copies: 6, forMs: MIN });
  assert.deepEqual(two.decide({ now: at(12, 3), current: 3, rps: 300 }), { copies: 18, reason: 'warning' }, 'a second, smaller warning does not cancel the first');
  two.warn({ now: at(14, 0), copies: 6, forMs: MIN });
  assert.deepEqual(two.decide({ now: at(14, 0), current: 3, rps: 300 }), { copies: 12, reason: 'scheduled: final' });
});

test('a brief dip in load does not make the scaler flap', () => {
  const scaler = createScaler({ min: 3, max: 30, perCopy: 100, cooldownMs: 10 * MIN });
  const load = (now) => (now >= at(15, 10) && now < at(15, 13) ? 300 : 1_000);
  const run = simulate(scaler, { from: at(15, 0), to: at(15, 30), copies: 10, load });
  assert.ok(run.log.every((d) => d.copies === 10), `copies: ${[...new Set(run.log.map((d) => d.copies))]}`);
});
