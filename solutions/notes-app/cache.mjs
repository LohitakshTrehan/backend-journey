import { ownerOf } from './store-memory.mjs';

// Cache-aside in front of any notes store. It has the same methods as the store it wraps,
// so createApp can't tell the difference, plus stats() for the hit rate.
export function createCachedStore(store, { redis, prefix = 'notes:', ttlSeconds = 300, timeoutMs = 50, log = () => {} } = {}) {
  const key = (id) => `${prefix}note:${String(id).toLowerCase()}`; // one key per note, whatever case its id arrives in
  const counts = { hits: 0, misses: 0, errors: 0 };
  const loading = new Map(); // cache key -> the one store read that concurrent misses share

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

  // The cache is an optimization: when Redis fails, count it, log it and carry on without it.
  async function safely(call, fallback = null) {
    try {
      return await withTimeout(call());
    } catch (err) {
      counts.errors++;
      log(`cache error: ${err.message}`);
      return fallback;
    }
  }

  // Notes are cached whole, whoever owns them, so the owner check runs on every read, hit or miss.
  const visibleTo = (note, ownerId) => (note && (ownerId === undefined || note.ownerId === ownerId) ? note : null);

  async function load(id) {
    const note = await store.get(id, { allOwners: true }); // deliberate: the cache serves every owner
    if (note) {
      const jitter = Math.floor(Math.random() * Math.max(1, Math.round(ttlSeconds / 10)));
      await safely(() => redis.set(key(id), JSON.stringify(note), { expiration: { type: 'EX', value: ttlSeconds + jitter } }));
    }
    return note;
  }

  return {
    ...store, // list, create and anything else pass straight through
    async get(id, scope) {
      const ownerId = ownerOf(scope);
      const k = key(id);
      const cached = await safely(async () => JSON.parse(await redis.get(k))); // null when nothing is cached: JSON.parse(null) is null
      if (cached) {
        counts.hits++;
        return visibleTo(cached, ownerId);
      }
      counts.misses++;
      if (!loading.has(k)) loading.set(k, load(id).finally(() => loading.delete(k)));
      return visibleTo(await loading.get(k), ownerId);
    },
    async update(id, changes, scope) {
      const note = await store.update(id, changes, scope);
      if (note) await safely(() => redis.del(key(id)));
      return note;
    },
    async remove(id, scope) {
      const removed = await store.remove(id, scope);
      if (removed) await safely(() => redis.del(key(id)));
      return removed;
    },
    stats() {
      const total = counts.hits + counts.misses;
      return { ...counts, hitRate: total ? counts.hits / total : 0 };
    },
  };
}
