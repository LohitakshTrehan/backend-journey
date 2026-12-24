// A least-recently-used cache with optional expiry: the classic machine-coding question.
// Build it so every test in lru-cache.test.mjs passes. The last test checks that get and set take
// constant time, whatever the size: with 100,000 entries, each operation must cost about what it
// costs with 100.
export class LruCache {
  // maxEntries: a whole number, 1 or more; anything else throws a RangeError.
  // ttlMs: how long an entry lives, unless set() gives its own. An entry set at time t is gone once
  //   now() >= t + ttlMs. Infinity means forever.
  // now: the clock, in milliseconds. Tests pass a fake one, so always read the time through it.
  // onEvict(key, value, reason): called when an entry leaves because the cache is full
  //   (reason 'capacity') or because it expired (reason 'expired'). Not for delete() or a replaced value.
  constructor({ maxEntries, ttlMs = Infinity, now = () => performance.now(), onEvict = () => {} } = {}) {
    throw new Error('not implemented');
  }

  // How many entries the cache holds. An expired entry counts, here and in delete(), until get() or
  // has() finds it.
  get size() {
    throw new Error('not implemented');
  }

  // The value for key, or undefined. A hit makes key the most recently used entry. An expired entry
  // counts as a miss: remove it then and there, and report it to onEvict.
  get(key) {
    throw new Error('not implemented');
  }

  // Whether key is there and not expired. A peek: it is not a use, and counts as neither hit nor miss.
  // Like get(), it removes an expired entry and reports it to onEvict.
  has(key) {
    throw new Error('not implemented');
  }

  // Stores value under key, as the most recently used entry, and returns this. Setting an existing
  // key replaces its value and restarts its ttl. When the cache then holds more than maxEntries, the
  // least recently used entry leaves. The option ttlMs overrides the cache's default for this entry.
  set(key, value, { ttlMs } = {}) {
    throw new Error('not implemented');
  }

  // Removes key. Returns true if it was there.
  delete(key) {
    throw new Error('not implemented');
  }

  // A copy of { hits, misses, evictions, expirations }, counted since the cache was made. evictions
  // counts entries that left because the cache was full; expirations counts the expired ones.
  stats() {
    throw new Error('not implemented');
  }
}
