import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import pg from 'pg';
import { createClient } from 'redis';
import { createApp } from '../app.mjs';
import { createAuth } from '../auth.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { hashPassword } from '../passwords.mjs';
import { createLimiter, rateLimit } from '../rate-limit.mjs';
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
  for (const server of servers) server.close();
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

test('a token bucket allows a burst up to its capacity, then refills at its rate', async () => {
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
});

test('a sliding window counts the previous window by how much of it is still in the last minute', async () => {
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
});

test('a fixed window lets twice the limit through at its boundary; the sliding window does not', async () => {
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
  assert.equal(afterwards[1], 0, 'the sliding window still counts 59 s of the last 10');
});

test('three app copies taking from one bucket at once never get more than its capacity', async () => {
  const clock = fakeClock();
  const copies = [redis, ...others].map((client) => createLimiter({ redis: client, prefix: `${prefix}shared:`, name: 'api', algorithm: 'token-bucket', limit: 10, refillPerSecond: 1, now: clock.now }));
  const results = await Promise.all(Array.from({ length: 60 }, (_, i) => copies[i % 3].take('ada')));
  assert.equal(results.filter((r) => r.allowed).length, 10, 'exactly the capacity, however the 60 calls interleave');
  const windows = [redis, ...others].map((client) => createLimiter({ redis: client, prefix: `${prefix}shared:`, name: 'login', algorithm: 'sliding-window', limit: 10, windowMs: 60_000, now: clock.now }));
  const counted = await Promise.all(Array.from({ length: 60 }, (_, i) => windows[i % 3].take('ada')));
  assert.equal(counted.filter((r) => r.allowed).length, 10, 'exactly the limit, however the 60 calls interleave');
});

test('an app copy whose clock runs behind still gets the tokens that are left', async () => {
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

test('every key the limiters write expires, so idle keys leave Redis', async () => {
  const clock = fakeClock();
  const own = `${prefix}ttl:`;
  const bucket = createLimiter({ redis, prefix: own, name: 'api', algorithm: 'token-bucket', limit: 20, refillPerSecond: 10, now: clock.now });
  const window = createLimiter({ redis, prefix: own, name: 'login', algorithm: 'sliding-window', limit: 5, windowMs: 60_000, now: clock.now });
  await bucket.take('ada');
  await window.take('ada');
  const keys = [];
  for await (const batch of redis.scanIterator({ MATCH: `${own}*` })) keys.push(...batch);
  assert.equal(keys.length, 2);
  for (const key of keys) {
    const ttl = await redis.pTTL(key);
    // A bucket must last until it would be full again (2 s); a window's count must last through
    // the next window, where it is the previous count. Neither should last much longer.
    const [least, most] = key.includes(':api:') ? [2_000, 3_000] : [60_000, 120_000];
    assert.ok(ttl > least && ttl <= most, `${key} expires in ${ttl} ms, expected more than ${least} and at most ${most}`);
  }
});

test('the middleware sets the RateLimit headers, and refuses with 429 and Retry-After', async () => {
  const clock = fakeClock();
  const bucket = limiter({ name: 'api', algorithm: 'token-bucket', limit: 2, refillPerSecond: 0.4, now: clock.now });
  const app = express();
  app.use(rateLimit({ limiter: bucket, key: () => 'ada' }));
  app.get('/', (req, res) => res.json({ ok: true }));
  const base = await listen(app);
  const first = await fetch(base);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('ratelimit-policy'), 'api;q=2;w=5', 'an empty bucket takes 5 s to fill');
  assert.equal(first.headers.get('ratelimit'), 'api;a=1;w=3', 'this one is full again in 2.5 s, rounded up');
  await fetch(base);
  const third = await fetch(base);
  assert.equal(third.status, 429);
  assert.equal(third.headers.get('retry-after'), '3', 'one token takes 2.5 s at 0.4 a second, rounded up');
  assert.equal(third.headers.get('ratelimit'), 'api;a=0;w=3', 'a refusal says to use none until Retry-After');
  assert.deepEqual(await third.json(), { error: { code: 'rate_limited', message: 'Too many requests: try again in 3 s' } });
  clock.advance(2_500);
  assert.equal((await fetch(base)).status, 200, 'once the token is back, the request goes through');
});

test('when Redis is down, the middleware lets requests through, or refuses them with 503', async () => {
  const dead = createClient({ url: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379' });
  await dead.connect();
  await dead.close(); // every command on it now fails
  const broken = createLimiter({ redis: dead, name: 'api', algorithm: 'token-bucket', limit: 1, refillPerSecond: 1 });
  const logged = [];
  const app = express();
  app.get('/open', rateLimit({ limiter: broken, key: () => 'ada', log: (m) => logged.push(m) }), (req, res) => res.json({ ok: true }));
  app.get('/closed', rateLimit({ limiter: broken, key: () => 'ada', failOpen: false, log: (m) => logged.push(m) }), (req, res) => res.json({ ok: true }));
  const base = await listen(app);
  assert.equal((await fetch(`${base}/open`)).status, 200);
  const closed = await fetch(`${base}/closed`);
  assert.equal(closed.status, 503);
  assert.equal(closed.headers.get('retry-after'), '1');
  assert.equal(logged.length, 2);
  assert.match(logged[0], /letting the request through/);
  assert.match(logged[1], /refusing it/);
});

test('createApp limits each user on their own, on every route behind sign-in', async () => {
  const clock = fakeClock();
  const bucket = limiter({ name: 'api', algorithm: 'token-bucket', limit: 3, refillPerSecond: 1, now: clock.now });
  const base = await listen(createApp({ store, auth: headerAuth(), log: () => {}, rateLimit: { requests: rateLimit({ limiter: bucket, key: (req) => req.user.id }) } }));
  const as = (user) => ({ headers: { 'x-test-user': user } });
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await fetch(`${base}/notes`, as('ada'))).status);
  assert.deepEqual(statuses, [200, 200, 200, 429]);
  assert.equal((await fetch(`${base}/jobs/no-such-job`, as('ada'))).status, 429, '/jobs shares the same limit');
  assert.equal((await fetch(`${base}/imports`, { method: 'POST', ...as('ada') })).status, 429, 'and so does /imports');
  assert.equal((await fetch(`${base}/notes`, as('bob'))).status, 200, "Bob's requests have a bucket of their own");
  assert.equal((await fetch(`${base}/health`)).status, 200, 'the health check is never limited');
  clock.advance(1_000);
  assert.equal((await fetch(`${base}/notes`, as('ada'))).status, 200, 'a second later, Ada has one token again');
});

test('without the rateLimit option, createApp limits nothing', async () => {
  const base = await listen(createApp({ store, auth: headerAuth(), log: () => {} }));
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${base}/notes`, { headers: { 'x-test-user': 'ada' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('ratelimit'), null);
  }
});

test('sign-in attempts are limited per email and IP address, even with the right password', async () => {
  const clock = fakeClock();
  const window = limiter({ name: 'login', algorithm: 'sliding-window', limit: 5, windowMs: 15 * 60_000, now: clock.now });
  const app = createApp({
    store, auth: createAuth({ pool, secureCookies: false }), log: () => {},
    rateLimit: { login: rateLimit({ limiter: window, key: (req) => `${String(req.body?.email ?? '').toLowerCase()}|${req.ip}` }) },
  });
  app.set('trust proxy', true); // the test sends X-Forwarded-For to play two different clients
  const base = await listen(app);
  const login = (email, password, ip) => fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email, password }),
  });
  for (let i = 0; i < 5; i++) assert.equal((await login(ADA.email, 'wrong guess', '203.0.113.7')).status, 401);
  const sixth = await login(ADA.email, PASSWORD, '203.0.113.7');
  assert.equal(sixth.status, 429, 'the sixth attempt is refused before the password is checked');
  assert.equal(sixth.headers.get('ratelimit-policy'), 'login;q=5;w=900');
  // All five fell at the start of a window, so the counter waits until the next window's share of
  // them drops below 4: 15 minutes, then a fifth of the next 15. A sliding log would say 15 minutes.
  assert.equal(sixth.headers.get('retry-after'), '1080');
  assert.equal(sixth.headers.get('ratelimit'), 'login;a=0;w=1080');
  assert.equal((await login(ADA.email, PASSWORD, '198.51.100.4')).status, 200, 'Ada still signs in from another address');
  assert.equal((await login(BOB.email, PASSWORD, '203.0.113.7')).status, 200, "Bob's attempts are counted apart");
  clock.advance(1_079_000);
  assert.equal((await login(ADA.email, PASSWORD, '203.0.113.7')).status, 429, 'a second before Retry-After, still refused');
  clock.advance(1_000);
  assert.equal((await login(ADA.email, PASSWORD, '203.0.113.7')).status, 200, 'after Retry-After, Ada signs in');
});
