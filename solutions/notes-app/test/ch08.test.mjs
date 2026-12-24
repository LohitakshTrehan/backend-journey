import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { createCachedStore } from '../cache.mjs';
import { percentile } from '../bench/percentile.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';
import { testRedis } from './redis.mjs';

const ADA = TEST_USER.id;
const BOB = '00000000-0000-4000-8000-000000000002';
let redis, prefix, cleanup;

before(async () => ({ redis, prefix, cleanup } = await testRedis()));
after(() => cleanup());

// A memory store that counts its reads, so a test can tell a cache hit from a trip to the store.
function countingStore({ delayMs = 0 } = {}) {
  const store = createMemoryStore();
  const counting = {
    ...store,
    reads: 0,
    async get(...args) {
      counting.reads++;
      await new Promise((r) => setTimeout(r, delayMs));
      return store.get(...args);
    },
  };
  return counting;
}
const cachedStore = (store, options = {}) => createCachedStore(store, { redis, prefix, log: () => {}, ...options });

test('the second read of a note comes from Redis, not the store', async () => {
  const store = countingStore();
  const cache = cachedStore(store);
  const note = await store.create({ title: 'hot', body: '', ownerId: ADA });
  assert.equal((await cache.get(note.id, { ownerId: ADA })).title, 'hot');
  assert.equal((await cache.get(note.id, { ownerId: ADA })).title, 'hot');
  assert.equal(store.reads, 1, 'only the first read may reach the store');
  assert.ok(await redis.get(`${prefix}note:${note.id}`), `the note is cached under ${prefix}note:<id>`);
  assert.deepEqual(cache.stats(), { hits: 1, misses: 1, errors: 0, hitRate: 0.5 });
  assert.equal(cachedStore(store).stats().hitRate, 0, 'the hit rate is 0, not NaN, before the first read');
  const missing = randomUUID();
  assert.equal(await cache.get(missing, { ownerId: ADA }), null);
  assert.equal(await redis.get(`${prefix}note:${missing}`), null, "a note that doesn't exist must not be cached: it may be created in a moment");
  await redis.set(`${prefix}note:${note.id}`, '{"id":'); // half a note
  assert.equal((await cache.get(note.id, { ownerId: ADA })).title, 'hot', "a copy that isn't JSON must not break the read");
  assert.equal(cache.stats().errors, 1);
});

test('writes invalidate the cached note, through the app and whatever case its id is in', async (t) => {
  const server = createApp({ store: cachedStore(createMemoryStore()), auth: fakeAuth(), log: () => {} }).listen(0);
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const send = (method, path, body) =>
    fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const note = await (await send('POST', '/notes', { title: 'before' })).json();
  assert.equal((await (await send('GET', `/notes/${note.id}`)).json()).title, 'before'); // now cached
  assert.equal((await send('PATCH', `/notes/${note.id}`, { title: 'after' })).status, 200);
  assert.equal((await (await send('GET', `/notes/${note.id}`)).json()).title, 'after', 'a read after a write must not be stale');
  assert.equal((await send('DELETE', `/notes/${note.id}`)).status, 204);
  assert.equal((await send('GET', `/notes/${note.id}`)).status, 404, 'a deleted note must not live on in the cache');

  // Postgres accepts a UUID in either case, so the cache must too: one note, one key.
  const store = createMemoryStore();
  const caseless = {
    ...store,
    get: (id, scope) => store.get(id.toLowerCase(), scope),
    update: (id, changes, scope) => store.update(id.toLowerCase(), changes, scope),
    remove: (id, scope) => store.remove(id.toLowerCase(), scope),
  };
  const cache = cachedStore(caseless);
  const other = await store.create({ title: 'v1', body: '', ownerId: ADA });
  assert.equal((await cache.get(other.id.toUpperCase(), { ownerId: ADA })).title, 'v1'); // now cached
  await cache.update(other.id, { title: 'v2' }, { ownerId: ADA });
  assert.equal((await cache.get(other.id.toUpperCase(), { ownerId: ADA })).title, 'v2', 'an upper-case id must not find a stale copy');
  await cache.remove(other.id, { ownerId: ADA });
  assert.equal(await cache.get(other.id.toUpperCase(), { ownerId: ADA }), null, 'nor a deleted one');

  // A reader that arrives in the middle of a write caches the old note, so the delete must come after the write.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let busy;
  const readBefore = (method) => async (id, ...rest) => { await sleep(20); await busy.get(id, { ownerId: ADA }); return store[method](id, ...rest); };
  const slowDel = { get: (k) => redis.get(k), set: (...args) => redis.set(...args), del: async (k) => { await sleep(10); return redis.del(k); } };
  busy = cachedStore({ ...store, get: async (...args) => structuredClone(await store.get(...args)), update: readBefore('update'), remove: readBefore('remove') }, { redis: slowDel, timeoutMs: 2000 });
  const raced = await store.create({ title: 'old', body: '', ownerId: ADA });
  for (const write of [() => busy.update(raced.id, { title: 'new' }, { ownerId: ADA }), () => busy.remove(raced.id, { ownerId: ADA })]) {
    await write();
    assert.equal(await redis.get(`${prefix}note:${raced.id}`), null, 'change the store first, then delete the key, and wait for both');
  }
});

test("a cached note is still private: Bob can't read Ada's note, an admin can", async () => {
  const store = countingStore();
  const cache = cachedStore(store);
  const note = await store.create({ title: 'ada only', body: '', ownerId: ADA });
  await cache.get(note.id, { ownerId: ADA }); // now cached
  assert.equal(await cache.get(note.id, { ownerId: BOB }), null, 'a cache hit must check the owner');
  assert.equal((await cache.get(note.id, { allOwners: true })).title, 'ada only');
  const cold = await store.create({ title: 'also ada', body: '', ownerId: ADA });
  assert.equal(await cache.get(cold.id, { ownerId: BOB }), null, 'a cache miss must check the owner too');
  const shared = await store.create({ title: 'both at once', body: '', ownerId: ADA });
  const [bobs, adas] = await Promise.all([cache.get(shared.id, { ownerId: BOB }), cache.get(shared.id, { ownerId: ADA })]);
  assert.deepEqual([bobs, adas?.title], [null, 'both at once'], "Ada must not get the answer to Bob's read");
  assert.equal(await cache.update(note.id, { title: 'bob was here' }, { ownerId: BOB }), null, 'writes pass the scope on to the store');
  assert.equal(await cache.remove(note.id, { ownerId: BOB }), false);
  assert.equal((await cache.get(note.id, { ownerId: ADA })).title, 'ada only');
  await assert.rejects(cache.get(note.id), /Store calls must pass/, 'a call without a scope still throws');
  await assert.rejects(cache.get(note.id, {}), /Store calls must pass/, 'an empty scope throws too, even on a cache hit');
});

test('cached notes expire after ttlSeconds, plus up to 10% random jitter', async () => {
  const store = createMemoryStore();
  const cache = cachedStore(store, { ttlSeconds: 1000 });
  const ttls = [];
  for (let i = 0; i < 20; i++) {
    const note = await store.create({ title: `n${i}`, body: '', ownerId: ADA });
    await cache.get(note.id, { ownerId: ADA });
    ttls.push(await redis.ttl(`${prefix}note:${note.id}`));
  }
  for (const ttl of ttls) assert.ok(ttl >= 999 && ttl <= 1100, `TTL ${ttl} should be 1000 to 1100 seconds`);
  assert.ok(Math.max(...ttls) - Math.min(...ttls) > 10, 'notes cached together must not all expire at the same second');
  const [note] = await store.list({ ownerId: ADA });
  await redis.expire(`${prefix}note:${note.id}`, 5);
  await cache.get(note.id, { ownerId: ADA });
  assert.ok((await redis.ttl(`${prefix}note:${note.id}`)) <= 5, 'a hit must not extend the TTL, or a hot note would never expire');
});

test('50 concurrent reads of a cold note make one trip to the store', async () => {
  const store = countingStore({ delayMs: 20 });
  const cache = cachedStore(store);
  const note = await store.create({ title: 'popular', body: '', ownerId: ADA });
  const results = await Promise.all(Array.from({ length: 50 }, (_, i) => cache.get(i % 2 ? note.id.toUpperCase() : note.id, { ownerId: ADA })));
  assert.ok(results.every((n) => n.title === 'popular'));
  assert.equal(store.reads, 1, 'concurrent misses for one note must share a single store read');
  assert.equal(cache.stats().misses, 50, "every read that isn't a hit is a miss");

  // A load that fails is over too: the next read starts a new one.
  let calls = 0;
  const flaky = cachedStore({ ...store, get: async (...args) => { if (++calls === 1) throw new Error('connection lost'); return store.get(...args); } });
  const other = await store.create({ title: 'after a failure', body: '', ownerId: ADA });
  await assert.rejects(flaky.get(other.id, { ownerId: ADA }), /connection lost/, "a store error isn't a missing note");
  assert.equal((await flaky.get(other.id, { ownerId: ADA })).title, 'after a failure');
});

test('when Redis fails or hangs, reads and writes still work, within timeoutMs', { timeout: 10_000 }, async () => {
  const fail = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:6379'); };
  const hang = () => new Promise(() => {});
  for (const [name, redisDown] of [['failing', { get: fail, set: fail, del: fail }], ['hung', { get: hang, set: hang, del: hang }]]) {
    const store = countingStore();
    const logged = [];
    const cache = createCachedStore(store, { redis: redisDown, timeoutMs: 50, log: (line) => logged.push(line) });
    const note = await cache.create({ title: 'still here', body: '', ownerId: ADA });
    const started = performance.now();
    assert.equal((await cache.get(note.id, { ownerId: ADA })).title, 'still here', name);
    assert.ok(performance.now() - started < 500, `a ${name} cache must not stall the read`);
    assert.equal((await cache.update(note.id, { title: 'changed' }, { ownerId: ADA })).title, 'changed', name);
    assert.equal(await cache.get(note.id, { ownerId: BOB }), null, `with a ${name} cache, the owner is still checked`);
    assert.equal(await cache.remove(note.id, { ownerId: ADA }), true, name);
    assert.ok(cache.stats().errors >= 2, `${name} Redis calls are counted as errors`);
    assert.ok(logged.length >= cache.stats().errors, 'log each one');
  }
});

test('percentile() uses the nearest-rank method', () => {
  assert.equal(percentile([15, 20, 35, 40, 50], 30), 20);
  assert.equal(percentile([15, 20, 35, 40, 50], 50), 35);
  assert.equal(percentile([15, 20, 35, 40, 50], 100), 50);
  assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 99), 99);
  assert.equal(percentile([100, 9, 10, 2], 50), 9, 'numbers sort as numbers, not as strings');
  const values = [3, 1, 2];
  percentile(values, 50);
  assert.deepEqual(values, [3, 1, 2], 'the input is not reordered');
  assert.equal(percentile([15, 20, 35, 40, 50], 5), 15);
  for (const p of [0, -1, 100.1, NaN]) assert.throws(() => percentile([1, 2], p), RangeError);
  assert.throws(() => percentile([], 50), RangeError);
  assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 7), 7, 'p7 of 1 to 100 is 7');
  assert.equal(percentile(Array.from({ length: 1000 }, (_, i) => i + 1), 99.9), 999, 'p99.9 of 1 to 1,000 is 999, not the maximum');
});
