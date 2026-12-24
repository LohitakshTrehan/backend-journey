import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LruCache } from './lru-cache.mjs';

const T = { timeout: 10_000 };

// A clock the test moves by hand, so expiry is exact and instant.
function fakeClock(start = 1000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('get returns what set stored, and counts hits and misses', T, () => {
  const cache = new LruCache({ maxEntries: 3 });
  assert.equal(cache.set('a', 1), cache, 'set returns the cache, so calls can chain');
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('nope'), undefined);
  assert.equal(cache.size, 1);
  assert.deepEqual(cache.stats(), { hits: 1, misses: 1, evictions: 0, expirations: 0 });
  cache.stats().hits = 99;
  assert.equal(cache.stats().hits, 1, 'stats() must return a copy, so a caller can\'t change the counts');
  for (const value of [0, '', false, null, undefined]) { // each is a value like any other, not a miss
    cache.set('falsy', value);
    assert.equal(cache.get('falsy'), value);
    assert.equal(cache.has('falsy'), true, `has() is about the key: a stored ${JSON.stringify(value)} is there`);
    assert.equal(cache.delete('falsy'), true, 'and so is delete()');
  }
  assert.deepEqual(cache.stats(), { hits: 6, misses: 1, evictions: 0, expirations: 0 }, 'a stored 0, "", false, null or undefined is a hit: look for the entry, not at its value');
});

test('a full cache evicts the least recently used key, and get counts as a use', T, () => {
  const evicted = [];
  const cache = new LruCache({ maxEntries: 3, onEvict: (key, value, reason) => evicted.push([key, value, reason]) });
  cache.set('a', 1).set('b', 2).set('c', 3);
  cache.get('a'); // a is now the most recently used; b is the least
  assert.equal(cache.set('d', 4), cache, 'set returns the cache when it evicts, too');
  assert.equal(cache.has('b'), false, 'b was the least recently used key, so it should have been evicted');
  assert.equal(cache.get('a'), 1, 'a was just read, so it must survive: get() has to move it to the most recent end');
  assert.deepEqual(evicted, [['b', 2, 'capacity']]);
  assert.equal(cache.size, 3);
  assert.equal(cache.stats().evictions, 1);

  const one = new LruCache({ maxEntries: 1 });
  one.set('a', 1).set('b', 2);
  assert.deepEqual([one.size, one.get('a'), one.get('b')], [1, undefined, 2], 'a cache of one entry holds the last one set');
});

test('setting an existing key replaces it and makes it the most recent, without evicting anything', T, () => {
  const evicted = [];
  const cache = new LruCache({ maxEntries: 2, onEvict: (key) => evicted.push(key) });
  cache.set('a', 1).set('b', 2);
  cache.set('a', 10); // a is now the most recent
  assert.deepEqual(evicted, [], 'replacing a value must not evict another key');
  assert.equal(cache.size, 2);
  cache.set('c', 3);
  assert.deepEqual(evicted, ['b'], 'after a was set again, b was the least recently used');
  assert.equal(cache.get('a'), 10);
});

test('has() is a peek: it does not count as a use', T, () => {
  const cache = new LruCache({ maxEntries: 2 });
  cache.set('a', 1).set('b', 2);
  assert.equal(cache.has('a'), true);
  cache.set('c', 3);
  assert.equal(cache.has('a'), false, 'has() must not refresh a key, so a was still the least recently used');
  assert.deepEqual(cache.stats(), { hits: 0, misses: 0, evictions: 1, expirations: 0 }, 'has() counts neither hits nor misses');
});

test('entries expire after ttlMs, by the injected clock, and each set can override the ttl', T, () => {
  const clock = fakeClock();
  const evicted = [];
  const cache = new LruCache({ maxEntries: 10, ttlMs: 100, now: clock.now, onEvict: (key, value, reason) => evicted.push([key, value, reason]) });
  cache.set('long', 'l', { ttlMs: 1000 }).set('short', 's'); // long's own ttl must not become the default
  clock.advance(99);
  assert.equal(cache.get('short'), 's', 'still fresh at 99 ms: read the time from the `now` option, not Date.now()');
  clock.advance(1);
  assert.equal(cache.get('short'), undefined, 'set at t with a ttl of 100, an entry is gone once now() >= t + 100: expired at exactly 100 ms');
  assert.equal(cache.has('short'), false);
  assert.equal(cache.size, 1, 'an expired entry is removed when it is found');
  assert.equal(cache.get('long'), 'l', 'the per-entry ttlMs of 1000 overrides the default');
  assert.deepEqual(evicted, [['short', 's', 'expired']], 'onEvict gets the key, the value and the reason');
  assert.deepEqual(cache.stats(), { hits: 2, misses: 1, evictions: 0, expirations: 1 }, 'an expiry is not an eviction');
});

test('has() also removes and reports an expired entry, and setting a key again restarts its ttl', T, () => {
  const clock = fakeClock();
  const evicted = [];
  const cache = new LruCache({ maxEntries: 10, ttlMs: 100, now: clock.now, onEvict: (key, value, reason) => evicted.push([key, value, reason]) });
  cache.set('peek', 1).set('again', 'old');
  clock.advance(90);
  cache.set('again', 'new'); // its 100 ms start again now
  clock.advance(10);
  assert.equal(cache.has('peek'), false, 'has() must check expiry too');
  assert.deepEqual(evicted, [['peek', 1, 'expired']], 'has() finds that peek expired, so it removes it and reports it, as get() would');
  assert.deepEqual(cache.stats(), { hits: 0, misses: 0, evictions: 0, expirations: 1 }, 'has() counts neither hits nor misses');
  clock.advance(50);
  assert.equal(cache.get('again'), 'new', 'set again at 90 ms, it lives until 190 ms: setting a key restarts its ttl');

  const small = new LruCache({ maxEntries: 2, ttlMs: 100, now: clock.now });
  small.set('old', 0);
  clock.advance(100);
  small.get('old'); // expired, so it leaves now
  small.set('a', 1).set('b', 2).set('c', 3);
  assert.deepEqual([small.size, small.has('a'), small.has('b')], [2, false, true], 'an expired entry leaves the order of use too, or the cache evicts it again instead of a');
});

test('delete removes a key without calling onEvict', T, () => {
  const evicted = [];
  const cache = new LruCache({ maxEntries: 2, onEvict: (key) => evicted.push(key) });
  cache.set('a', 1);
  assert.equal(cache.delete('a'), true);
  assert.equal(cache.delete('a'), false);
  assert.equal(cache.size, 0);
  assert.deepEqual(evicted, [], 'onEvict is for evictions and expiry, not for deletes');
  cache.set('b', 2).set('c', 3).set('d', 4);
  assert.deepEqual([cache.size, evicted], [2, ['b']], 'a deleted key leaves the order of use too, or the cache evicts it instead of b');
});

test('the constructor rejects a bad maxEntries', T, () => {
  for (const maxEntries of [0, -1, 1.5, '3', undefined, NaN, Infinity]) {
    assert.throws(() => new LruCache({ maxEntries }), RangeError, `maxEntries ${String(maxEntries)} should throw a RangeError`);
  }
});

test('get and set take constant time: a cache 1,000 times larger is not much slower per operation', T, () => {
  const timeOps = (maxEntries) => {
    const cache = new LruCache({ maxEntries });
    const fill = performance.now();
    for (let i = 0; i < maxEntries; i++) {
      cache.set(i, i); // fill it, so every later set evicts
      if (i % 1000 === 999 && performance.now() - fill > 3000) return Infinity;
    }
    const start = performance.now();
    for (let i = 0; i < 50_000; i++) {
      cache.set(maxEntries + i, i);
      cache.get(maxEntries + i - 1);
      if (i % 1000 === 999 && performance.now() - start > 3000) return Infinity; // give up early on a slow cache
    }
    return performance.now() - start;
  };
  timeOps(100); // warm up the JIT
  const small = Math.min(timeOps(100), timeOps(100));
  const large = Math.min(timeOps(100_000), timeOps(100_000));
  assert.ok(large < small * 5 + 60,
    `50,000 sets and 50,000 gets took ${large === Infinity ? 'over 3 s' : `${large.toFixed(0)} ms`} with 100,000 entries, and ${small.toFixed(0)} ms with 100: some operation grows with the cache. Finding or removing the oldest entry must not walk past the others`);
});
