import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import express from 'express';
import pg from 'pg';
import { createClient } from 'redis';
import { createApp } from '../app.mjs';
import { createAuth } from '../auth.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { hashPassword } from '../passwords.mjs';
import { addressBlock, createLimiter, loginKey, rateLimit } from '../rate-limit.mjs';
import { freshDatabase } from './db.mjs';
import { testRedis } from './redis.mjs';

const ADA = { id: '00000000-0000-4000-8000-000000000001', email: 'ada@example.com' };
const BOB = { id: '00000000-0000-4000-8000-000000000002', email: 'bob@example.com' };
const PASSWORD = 'correct horse battery staple';
let redis, prefix, cleanup, pool, store, others = [];
const servers = [];

before(async () => {
  ({ redis, prefix, cleanup } = await testRedis());
  const url = await freshDatabase('ch27');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  const hash = await hashPassword(PASSWORD);
  for (const user of [ADA, BOB]) await pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [user.id, user.email, hash]);
  store = createPgStore(pool);
  // Two more connections, as two more app copies would have: each copy talks to Redis on its own.
  for (let i = 0; i < 2; i++) {
    const client = createClient({ url: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379' });
    await client.connect();
    others.push(client);
  }
});
after(async () => {
  for (const server of servers) {
    server.closeAllConnections(); // a request a bug left hanging must not keep the test process alive
    server.close();
  }
  for (const client of others) await client.close();
  await cleanup();
  await pool.end();
});

// A clock the tests move by hand, so nothing depends on how fast the machine is.
function fakeClock(start = 1_800_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; }, set: (ms) => { t = ms; } };
}
let limiters = 0;
const limiter = (options) => createLimiter({ redis, prefix: `${prefix}rl${++limiters}:`, ...options });

// Signs requests in as whoever the X-Test-User header names, so tests can act as Ada or Bob.
const headerAuth = () => ({
  router: express.Router(),
  requireUser: (req, res, next) => { req.user = req.get('x-test-user') === 'bob' ? BOB : ADA; next(); },
});
async function listen(app) {
  const server = app.listen(0);
  await once(server, 'listening');
  servers.push(server);
  return `http://localhost:${server.address().port}`;
}

test('a token bucket allows a burst up to its capacity, then refills at its rate', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const bucket = limiter({ name: 'api', algorithm: 'token-bucket', limit: 5, refillPerSecond: 2, now: clock.now });
  const burst = [];
  for (let i = 0; i < 6; i++) burst.push((await bucket.take('ada')).allowed);
  assert.deepEqual(burst, [true, true, true, true, true, false], 'five at once, then empty');
  const refused = await bucket.take('ada');
  assert.equal(refused.allowed, false);
  assert.equal(refused.retryAfterMs, 500, 'one token takes 500 ms at 2 a second');
  clock.advance(500);
  assert.equal((await bucket.take('ada')).allowed, true);
  assert.equal((await bucket.take('ada')).allowed, false);
  clock.advance(60_000);
  const full = [];
  for (let i = 0; i < 6; i++) full.push((await bucket.take('ada')).allowed);
  assert.deepEqual(full, [true, true, true, true, true, false], 'a long rest refills it to capacity, no more');
  assert.equal((await bucket.take('bob')).remaining, 4, 'each key has its own bucket');
  for (let i = 0; i < 5; i++) await bucket.take('carol');
  clock.advance(250);
  const half = await bucket.take('carol');
  assert.equal(half.allowed, false, 'after 250 ms, half a token: not enough');
  assert.equal(half.retryAfterMs, 250, 'the other half takes 250 ms: return the tokens in thousandths, or the part already there is lost');
  clock.advance(150);
  assert.equal((await bucket.take('carol')).allowed, false, 'after 400 ms, 0.8 of a token: the refill is counted once, not again from the last refusal');
  clock.advance(100);
  assert.equal((await bucket.take('carol')).allowed, true, 'after 500 ms, the fractions add up to one token');
  assert.equal((await bucket.take('dan', 3)).remaining, 2, 'a cost of 3 takes 3 tokens');
  const tooDear = await bucket.take('dan', 3);
  assert.equal(tooDear.allowed, false, 'and the next 3 are more than the 2 left');
  assert.equal(tooDear.retryAfterMs, 500, 'one more token takes 500 ms');
  assert.equal((await bucket.take('dan', 2)).remaining, 0, 'a cost of 2 still fits');
  await assert.rejects(bucket.take('dan', 6), RangeError, 'a cost above the capacity could never be allowed');
  // Rates that don't divide evenly: whoever waits exactly as long as they were told gets in.
  for (const [refillPerSecond, restMs] of [[0.7, 0], [1 / 3, 1_000]]) {
    const slow = limiter({ name: 'api', algorithm: 'token-bucket', limit: 1, refillPerSecond, now: clock.now });
    await slow.take('ada');
    clock.advance(restMs);
    clock.advance((await slow.take('ada')).retryAfterMs);
    assert.equal((await slow.take('ada')).allowed, true, `at ${refillPerSecond} tokens a second, a client that waited retryAfterMs is let in`);
  }
  // Asking often must not slow the refill: 100 tries in 200 ms at 0.4 a second add up to 0.08 of a token.
  const often = limiter({ name: 'api', algorithm: 'token-bucket', limit: 1, refillPerSecond: 0.4, now: clock.now });
  await often.take('ada');
  let last;
  for (let i = 0; i < 100; i++) {
    clock.advance(2);
    last = await often.take('ada');
  }
  assert.ok(last.retryAfterMs <= 2_310, `200 ms of 2,500 have passed, but the client is told to wait ${last.retryAfterMs} ms: save every fraction of a token, unrounded`);
});

test('a sliding window counts the previous window by how much of it is still in the last minute', { timeout: 10_000 }, async () => {
  const clock = fakeClock(60_000 * 1000);
  const window = limiter({ name: 'login', algorithm: 'sliding-window', limit: 10, windowMs: 60_000, now: clock.now });
  clock.advance(55_000); // 55 s into a window
  let allowed = 0;
  for (let i = 0; i < 12; i++) allowed += (await window.take('ada')).allowed;
  assert.equal(allowed, 10);
  clock.advance(5_500); // 0.5 s into the next window: the last minute still holds 59.5 s of the 10
  const refused = await window.take('ada');
  assert.equal(refused.allowed, false, 'the last minute still holds 59.5 s of the previous 10');
  assert.equal(refused.retryAfterMs, 5_500, 'at 6 s in, the previous window counts 9, so one more fits');
  clock.advance(5_500);
  assert.equal((await window.take('ada')).allowed, true);
  assert.equal((await window.take('ada')).allowed, false);
  clock.advance(120_000);
  assert.equal((await window.take('ada')).remaining, 9, 'two windows later, only the new request counts');
  assert.equal((await window.take('eve', 6)).allowed, true, 'a cost of 6 fits a limit of 10');
  assert.equal((await window.take('eve', 5)).allowed, false, 'then 5 more would make 11');
  assert.equal((await window.take('eve', 4)).remaining, 0, 'and 4 more make exactly 10');
  await window.take('gil}');
  assert.equal((await window.take('gil{')).remaining, 9, 'keys that differ only in a brace have counts of their own');
  const second = fakeClock(60_000 * 3000);
  const steady = limiter({ name: 'login', algorithm: 'sliding-window', limit: 10, windowMs: 60_000, now: second.now });
  assert.equal((await steady.take('ada', 8)).resetMs, 120_000, 'the whole limit is back once this window has left the last minute');
  second.advance(85_000); // 25 s into the next window: 35/60 of the 8 is 4.67
  assert.equal((await steady.take('ada')).remaining, 4, '10 less the 4.67 still counted, less this one, leaves 4.33: 4 whole requests');
});

test('a fixed window lets twice the limit through at its boundary; the sliding window does not', { timeout: 10_000 }, async () => {
  const clock = fakeClock(60_000 * 2000);
  const fixed = limiter({ name: 'fixed', algorithm: 'fixed-window', limit: 10, windowMs: 60_000, now: clock.now });
  const sliding = limiter({ name: 'sliding', algorithm: 'sliding-window', limit: 10, windowMs: 60_000, now: clock.now });
  const burst = async (l) => { let n = 0; for (let i = 0; i < 15; i++) n += (await l.take('ada')).allowed; return n; };
  clock.advance(59_000);
  const before = [await burst(fixed), await burst(sliding)];
  clock.advance(2_000); // 1 s into the next window
  const afterwards = [await burst(fixed), await burst(sliding)];
  assert.deepEqual(before, [10, 10]);
  assert.equal(afterwards[0], 10, 'the fixed window starts again from zero: 20 requests in 2 seconds');
  assert.equal(afterwards[1], 0, "1 s into the new minute, the sliding window still weighs the last minute's 10 requests at 59/60, about 9.8, so none of the new ones fit");
});

test('three app copies taking from one bucket at once never get more than its capacity', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const copies = [redis, ...others].map((client) => createLimiter({ redis: client, prefix: `${prefix}shared:`, name: 'api', algorithm: 'token-bucket', limit: 10, refillPerSecond: 1, now: clock.now }));
  const results = await Promise.all(Array.from({ length: 60 }, (_, i) => copies[i % 3].take('ada')));
  assert.equal(results.filter((r) => r.allowed).length, 10, 'exactly the capacity, however the 60 calls interleave');
  const windows = [redis, ...others].map((client) => createLimiter({ redis: client, prefix: `${prefix}shared:`, name: 'login', algorithm: 'sliding-window', limit: 10, windowMs: 60_000, now: clock.now }));
  const counted = await Promise.all(Array.from({ length: 60 }, (_, i) => windows[i % 3].take('ada')));
  assert.equal(counted.filter((r) => r.allowed).length, 10, 'exactly the limit, however the 60 calls interleave');
});

test('an app copy whose clock runs behind still gets the tokens that are left', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const options = { redis, prefix: `${prefix}skew:`, name: 'api', algorithm: 'token-bucket', limit: 5, refillPerSecond: 1 };
  const onTime = createLimiter({ ...options, now: clock.now });
  const behind = createLimiter({ ...options, now: () => clock.now() - 3_000 });
  assert.equal((await onTime.take('ada')).allowed, true);
  const late = await behind.take('ada');
  assert.equal(late.allowed, true, 'four tokens are left, whatever this copy believes the time is');
  assert.equal(late.remaining, 3);
  assert.equal((await onTime.take('ada')).remaining, 2, 'and the bucket did not move back in time');
});

test('every key the limiters write expires, so idle keys leave Redis', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const own = `${prefix}ttl:`;
  const bucket = createLimiter({ redis, prefix: own, name: 'api', algorithm: 'token-bucket', limit: 20, refillPerSecond: 10, now: clock.now });
  const slow = createLimiter({ redis, prefix: own, name: 'slow', algorithm: 'token-bucket', limit: 5, refillPerSecond: 0.5, now: clock.now });
  const window = createLimiter({ redis, prefix: own, name: 'login', algorithm: 'sliding-window', limit: 5, windowMs: 60_000, now: clock.now });
  const fixed = createLimiter({ redis, prefix: own, name: 'fixed', algorithm: 'fixed-window', limit: 5, windowMs: 60_000, now: clock.now });
  const started = Date.now(); // the keys' clocks run in real time, from their first write
  await bucket.take('ada');
  await slow.take('ada');
  await window.take('ada'); // the test's clock stands at the start of a window
  await fixed.take('ada');
  await window.take('}eve{@example.com|203.0.113.7'); // braces in a key must not break the hash tag
  const keys = [];
  for await (const batch of redis.scanIterator({ MATCH: `${own}*` })) keys.push(...batch);
  assert.equal(keys.length, 5);
  for (const key of keys) {
    const open = key.indexOf('{');
    assert.ok(open !== -1, `${key} has no hash tag: Redis Cluster could keep a client's two window counters on different nodes, and refuse the script`);
    const tag = key.slice(open + 1, key.indexOf('}', open + 1));
    assert.ok(tag.length > 0 && !tag.includes('{'), `${key}: Redis Cluster would hash the tag "${tag}"; it must be the whole client key`);
  }
  for (const key of keys) {
    const ttl = await redis.pTTL(key);
    // A bucket must last until it would be full again (2 s, or 10 s for the slow one), plus a second for
    // app copies whose clocks run a little behind; a sliding window's count must last to the end of the
    // next window, where it is the previous count; a fixed window's, to the end of its own. None should
    // last much longer. On a busy machine, time passes before PTTL answers: allow for it in the lower bound.
    const most = { api: 3_000, slow: 11_000, login: 120_000, fixed: 60_000 }[key.slice(own.length).split(':')[0]];
    const elapsed = Date.now() - started;
    assert.ok(ttl > most - 100 - elapsed && ttl <= most,
      `${key} expires in ${ttl} ms, ${elapsed} ms after it was written: expected more than ${most - 100 - elapsed} and at most ${most}`);
  }
  // A bucket in use must not expire: a missing bucket is full, so a busy client would get 20 more tokens.
  const used = keys.find((key) => key.startsWith(`${own}api:`));
  await redis.pExpire(used, 1_000); // as if 2 seconds had passed since the last request
  await bucket.take('ada');
  assert.ok((await redis.pTTL(used)) > 1_000, 'every request starts the expiry again, not only the first');
});

test('the middleware sets the RateLimit headers, and refuses with 429 and Retry-After', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const bucket = limiter({ name: 'api', algorithm: 'token-bucket', limit: 3, refillPerSecond: 0.7, now: clock.now });
  const app = express();
  let handled = 0;
  app.use(rateLimit({ limiter: bucket, key: () => 'ada' }));
  app.get('/', (req, res) => { handled++; res.json({ ok: true }); });
  const base = await listen(app);
  const first = await fetch(base);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('ratelimit-policy'), 'api;q=3;w=5', 'an empty bucket takes 4.29 s to fill, rounded up');
  assert.equal(first.headers.get('ratelimit'), 'api;a=2;w=2', 'this one is full again in 1.43 s, rounded up');
  await fetch(base);
  await fetch(base);
  const fourth = await fetch(base);
  assert.equal(fourth.status, 429);
  assert.equal(fourth.headers.get('retry-after'), '2', 'one token takes 1.43 s at 0.7 a second, rounded up, never down');
  assert.equal(fourth.headers.get('ratelimit'), 'api;a=0;w=2', 'a refusal says to use none until Retry-After');
  assert.deepEqual(await fourth.json(), { error: { code: 'rate_limited', message: 'Too many requests: try again in 2 s' } });
  assert.equal(handled, 3, 'a refused request never reaches the route');
  clock.advance(1_429);
  assert.equal((await fetch(base)).status, 200, 'once the token is back, the request goes through');
  assert.equal(handled, 4);
});

test('when Redis is down, the middleware lets requests through, or refuses them with 503', { timeout: 10_000 }, async () => {
  const dead = createClient({ url: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379' });
  await dead.connect();
  await dead.close(); // every command on it now fails
  const broken = createLimiter({ redis: dead, name: 'api', algorithm: 'token-bucket', limit: 1, refillPerSecond: 1 });
  const logged = [];
  const app = express();
  app.get('/open', rateLimit({ limiter: broken, key: () => 'ada', log: (m) => logged.push(m) }), (req, res) => res.json({ ok: true }));
  app.get('/closed', rateLimit({ limiter: broken, key: () => 'ada', failOpen: false, log: (m) => logged.push(m) }), (req, res) => res.json({ ok: true }));
  // A Redis that has stopped answering, without closing the connection: take() never settles.
  const silent = { name: 'api', take: () => new Promise(() => {}) };
  app.get('/silent', rateLimit({ limiter: silent, key: () => 'ada', timeoutMs: 50, log: (m) => logged.push(m) }), (req, res) => res.json({ ok: true }));
  app.get('/silent-closed', rateLimit({ limiter: silent, key: () => 'ada', failOpen: false, log: (m) => logged.push(m) }), (req, res) => res.json({ ok: true }));
  const base = await listen(app);
  assert.equal((await fetch(`${base}/open`)).status, 200);
  const closed = await fetch(`${base}/closed`);
  assert.equal(closed.status, 503);
  assert.equal(closed.headers.get('retry-after'), '1');
  assert.deepEqual(await closed.json(), { error: { code: 'unavailable', message: 'Try again in a moment.' } });
  const started = Date.now();
  assert.equal((await fetch(`${base}/silent`, { signal: AbortSignal.timeout(2_000) })).status, 200, 'a silent Redis counts as down');
  assert.ok(Date.now() - started < 1_000, `it waited ${Date.now() - started} ms; timeoutMs is 50`);
  const silentClosed = await fetch(`${base}/silent-closed`, { signal: AbortSignal.timeout(2_000) });
  assert.equal(silentClosed.status, 503, 'failing closed, a silent Redis is refused like one that is down');
  assert.deepEqual(await silentClosed.json(), { error: { code: 'unavailable', message: 'Try again in a moment.' } });
  assert.equal(logged.length, 4);
  assert.match(logged[0], /^rate limiter api unavailable, letting the request through: ./);
  assert.match(logged[1], /^rate limiter api unavailable, refusing it: ./);
  assert.equal(logged[2], 'rate limiter api unavailable, letting the request through: no answer in 50 ms');
  assert.equal(logged[3], 'rate limiter api unavailable, refusing it: no answer in 100 ms', 'without the option, timeoutMs is 100');
  // An answer that comes after the timeout is too late: the request has gone on, and must not run again.
  const answersAfter = (ms) => ({ name: 'api', take: async () => { await sleep(ms); return { allowed: true, limit: 5, remaining: 4, retryAfterMs: 0, resetMs: 1_000, windowMs: 1_000 }; } });
  let ran = 0;
  app.post('/late', rateLimit({ limiter: answersAfter(60), key: () => 'ada', timeoutMs: 20, log: () => {} }), async (req, res) => {
    ran++;
    await sleep(120); // still at work when the limiter's answer comes
    res.status(201).json({ ok: true });
  });
  assert.equal((await fetch(`${base}/late`, { method: 'POST' })).status, 201, "the limiter's late answer must not answer the request too");
  assert.equal(ran, 1, 'one request, one note: the late answer must not call next() again');
  // And one that comes in time counts, however long timeoutMs is. The headers name the policy option.
  app.get('/patient', rateLimit({ limiter: answersAfter(150), key: () => 'ada', policy: 'burst', timeoutMs: 5_000, log: () => {} }), (req, res) => res.json({ ok: true }));
  const patient = await fetch(`${base}/patient`);
  assert.equal(patient.headers.get('ratelimit'), 'burst;a=4;w=1', 'timeoutMs is 5 s here, and the answer came after 150 ms');
  assert.equal(patient.headers.get('ratelimit-policy'), 'burst;q=5;w=1');
  // A setting that can't work would look like all this too, a Redis that is down: createLimiter refuses it.
  for (const [wrong, setting] of [
    [{ algorithm: 'token-bucket', limit: 5, refillPerSec: 1 }, /refillPerSecond/], [{ algorithm: 'token-bucket', limit: 0, refillPerSecond: 1 }, /limit must/],
    [{ algorithm: 'sliding-window', limit: 5 }, /windowMs/], [{ algorithm: 'fixed-window', limit: 5, windowMs: Number('') }, /windowMs/],
  ]) assert.throws(() => limiter({ name: 'api', ...wrong }), (err) => err instanceof RangeError && setting.test(err.message), JSON.stringify(wrong));
  assert.throws(() => limiter({ name: 'api', algorithm: 'token bucket', limit: 5, refillPerSecond: 1 }), /unknown algorithm/);
});

test('createApp limits each user on their own, on /notes, /imports and /jobs', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const bucket = limiter({ name: 'api', algorithm: 'token-bucket', limit: 3, refillPerSecond: 1, now: clock.now });
  let takes = 0;
  const counted = { name: 'api', take: (...args) => { takes++; return bucket.take(...args); } };
  const base = await listen(createApp({ store, auth: headerAuth(), log: () => {}, rateLimit: { requests: rateLimit({ limiter: counted, key: (req) => req.user.id }) } }));
  const as = (user) => ({ headers: { 'x-test-user': user } });
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await fetch(`${base}/notes`, as('ada'))).status);
  assert.deepEqual(statuses, [200, 200, 200, 429]);
  assert.equal((await fetch(`${base}/jobs/no-such-job`, as('ada'))).status, 429, '/jobs shares the same limit');
  assert.equal((await fetch(`${base}/imports`, { method: 'POST', ...as('ada') })).status, 429, 'and so does /imports');
  const write = { method: 'POST', headers: { 'x-test-user': 'ada', 'content-type': 'application/json' }, body: JSON.stringify({ title: 'one too many' }) };
  assert.equal((await fetch(`${base}/notes`, write)).status, 429, 'writes share it too');
  assert.equal((await fetch(`${base}/notes/00000000-0000-4000-8000-0000000000aa`, as('ada'))).status, 429, 'and so does one note');
  assert.equal((await fetch(`${base}/notes`, as('bob'))).status, 200, "Bob's requests have a bucket of their own");
  const before = takes;
  assert.equal((await fetch(`${base}/health`)).status, 200);
  assert.equal(takes, before, 'the health check never asks the limiter');
  clock.advance(1_000);
  assert.equal((await fetch(`${base}/notes`, as('ada'))).status, 200, 'a second later, Ada has one token again');
});

test('without the rateLimit option, createApp limits nothing', { timeout: 10_000 }, async () => {
  const base = await listen(createApp({ store, auth: headerAuth(), log: () => {} }));
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${base}/notes`, { headers: { 'x-test-user': 'ada' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('ratelimit'), null);
  }
});

test('sign-in attempts are limited per email and IP address, even with the right password', { timeout: 10_000 }, async () => {
  const clock = fakeClock();
  const window = limiter({ name: 'login', algorithm: 'sliding-window', limit: 5, windowMs: 15 * 60_000, now: clock.now });
  const app = createApp({
    store, auth: createAuth({ pool, secureCookies: false }), log: () => {},
    rateLimit: { login: rateLimit({ limiter: window, key: loginKey }) },
  });
  app.set('trust proxy', true); // the test sends X-Forwarded-For to play two different clients
  const base = await listen(app);
  const login = (email, password, ip) => fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email, password }),
  });
  // Sign-in trims and lowercases the email, so the limit must too: these are all Ada.
  for (const email of [ADA.email, 'ADA@example.com', ' ada@example.com', 'Ada@Example.com ', ADA.email]) {
    assert.equal((await login(email, 'wrong guess', '203.0.113.7')).status, 401);
  }
  const sixth = await login(ADA.email, PASSWORD, '203.0.113.7');
  assert.equal(sixth.status, 429, 'the sixth attempt is refused before the password is checked');
  assert.equal(sixth.headers.get('ratelimit-policy'), 'login;q=5;w=900');
  // All five fell at the start of a window, so the counter waits until the next window's share of
  // them drops below 4: 15 minutes, then a fifth of the next 15. A sliding log would say 15 minutes.
  assert.equal(sixth.headers.get('retry-after'), '1080');
  assert.equal(sixth.headers.get('ratelimit'), 'login;a=0;w=1080');
  const signup = await fetch(`${base}/auth/signup`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' }, body: JSON.stringify({ email: ADA.email, password: PASSWORD }),
  });
  assert.equal(signup.status, 409, 'the sign-in limit covers POST /auth/login only, not the other /auth routes');
  assert.equal((await login(ADA.email, PASSWORD, '198.51.100.4')).status, 200, 'Ada still signs in from another address');
  assert.equal((await login(BOB.email, PASSWORD, '203.0.113.7')).status, 200, "Bob's attempts are counted apart");
  clock.advance(1_079_000);
  assert.equal((await login(ADA.email, PASSWORD, '203.0.113.7')).status, 429, 'a second before Retry-After, still refused');
  clock.advance(1_000);
  assert.equal((await login(ADA.email, PASSWORD, '203.0.113.7')).status, 200, 'after Retry-After, Ada signs in');
  // The key: an IPv6 client counts by its /64 block, so changing the last 64 bits gives no fresh tries.
  assert.equal(loginKey({ body: { email: ' ADA@Example.com ' }, ip: '2001:db8:1:2:aaaa::1' }), 'ada@example.com|2001:db8:1:2::/64');
  assert.equal(addressBlock('2001:db8:1:2:bbbb:cccc:dddd:eeee'), '2001:db8:1:2::/64');
  assert.equal(addressBlock('2001:db8::1'), '2001:db8:0:0::/64', ':: stands for zeros, and they count among the first four groups');
  assert.notEqual(addressBlock('2001:db8:1:3::1'), '2001:db8:1:2::/64');
  assert.equal(addressBlock('::ffff:203.0.113.7'), '203.0.113.7', 'an IPv4 address seen through IPv6 is still that address');
  assert.equal(loginKey({ body: { email: 'a'.repeat(300) }, ip: '203.0.113.7' }), `${'a'.repeat(254)}|203.0.113.7`, 'the email is cut to 254 characters');
  assert.equal(loginKey({ body: { email: `${' '.repeat(300)}ada@example.com` }, ip: '203.0.113.7' }), 'ada@example.com|203.0.113.7', 'after the spaces are gone, as sign-in does');
  assert.equal(loginKey({ body: JSON.parse('{"email":{"toString":1}}'), ip: '203.0.113.7' }), '|203.0.113.7', 'an email that is not text is no email, as sign-in reads it');
});
