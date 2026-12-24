import { ownerOf } from './store-memory.mjs';

// Cache-aside in front of any notes store. It has the same methods as the store it wraps,
// so createApp can't tell the difference, plus stats() for the hit rate.
export function createCachedStore(store, { redis, prefix = 'notes:', ttlSeconds = 300, timeoutMs = 50, log = () => {} } = {}) {
  const key = (id) => `${prefix}note:${String(id).toLowerCase()}`; // one key per note, whatever case its id arrives in

  // Gives up on a Redis call after timeoutMs, so a slow cache can't slow the app down.
  async function withTimeout(promise) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`cache call timed out after ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  // TODO: get(id, scope)
  //   - Check the scope first with ownerOf(scope), so a call without one still throws.
  //   - Look in Redis under key(id). On a hit, parse the JSON. A value that isn't valid JSON counts as
  //     an error, like a failed call: read the store instead.
  //   - On a miss, read the store with { allOwners: true }, so one cached copy serves every
  //     owner, and SET it with a TTL of ttlSeconds plus a random extra of up to 10%.
  //     Don't cache a missing note: it may be created a moment later.
  //   - Hit or miss, return the note only if the scope may see it; otherwise null.
  //   - Concurrent misses for the same note must share ONE store read (keep a Map of promises,
  //     keyed by key(id)). Each of them still counts as a miss.
  // TODO: update and remove: change the store first, then delete key(id) if anything changed.
  // TODO: use only redis.get, redis.set and redis.del. Every Redis call goes through withTimeout.
  //   If it fails or times out, count an error, call log(), and carry on as if the cache weren't there.
  // TODO: stats() -> { hits, misses, errors, hitRate }, where hitRate = hits / (hits + misses), or 0.
  return {
    ...store, // list, create and anything else pass straight through
    stats: () => ({ hits: 0, misses: 0, errors: 0, hitRate: 0 }),
  };
}
