// Reads notes with and without the cache, and prints the hit rate and latency percentiles.
// Usage, from notes-app/:
//   DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 node bench/cache-bench.mjs
// Optional: NOTES (default 1000), READS (20000), CONCURRENCY (50).
import pg from 'pg';
import { createClient } from 'redis';
import { randomUUID } from 'node:crypto';
import { createPgStore } from '../store-pg.mjs';
import { createCachedStore } from '../cache.mjs';
import { percentile } from './percentile.mjs';

const NOTES = Number(process.env.NOTES ?? 1000);
const READS = Number(process.env.READS ?? 20000);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 50);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL }); // 10 connections, pg's default
const redis = createClient({ url: process.env.REDIS_URL ?? 'redis://localhost:6379' });
await redis.connect();
const prefix = `bench:${randomUUID()}:`;

// A throwaway user owns the bench's notes. Deleting the user at the end deletes them too.
const { rows: [user] } = await pool.query('INSERT INTO users (email) VALUES ($1) RETURNING id', [`bench-${randomUUID()}@example.com`]);
const scope = { ownerId: user.id };
try {
  const pgStore = createPgStore(pool);
  const ids = [];
  for (let i = 0; i < NOTES; i++) {
    ids.push((await pgStore.create({ title: `note ${i}`, body: 'x'.repeat(500), tags: ['bench', `t${i % 10}`], ownerId: user.id })).id);
  }

  // Skewed traffic, as real traffic usually is: the k-th most popular note is read in proportion to 1/k.
  const cumulative = [];
  ids.reduce((sum, _, k) => (cumulative[k] = sum + 1 / (k + 1)), 0);
  const total = cumulative.at(-1);
  const pick = () => {
    const r = Math.random() * total;
    let lo = 0, hi = ids.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < r) lo = mid + 1; else hi = mid;
    }
    return ids[lo];
  };
  const sequence = Array.from({ length: READS }, pick);

  // Runs the same reads through a store, CONCURRENCY at a time, timing each one.
  async function run(store) {
    const latencies = [];
    let next = 0;
    const started = performance.now();
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (next < sequence.length) {
        const id = sequence[next++];
        const t0 = performance.now();
        if (!(await store.get(id, scope))) throw new Error(`note ${id} went missing`);
        latencies.push(performance.now() - t0);
      }
    }));
    const seconds = (performance.now() - started) / 1000;
    const ms = (p) => percentile(latencies, p).toFixed(2);
    return { 'reads/s': Math.round(READS / seconds), 'p50 ms': ms(50), 'p95 ms': ms(95), 'p99 ms': ms(99), 'max ms': ms(100) };
  }

  console.log(`${NOTES} notes, ${READS} reads, ${CONCURRENCY} at a time`);
  const withoutCache = await run(pgStore);
  const cached = createCachedStore(pgStore, { redis, prefix });
  const withCache = await run(cached);
  const { hits, misses, errors, hitRate } = cached.stats();
  console.table({ 'Postgres only': withoutCache, 'Redis cache-aside': withCache });
  console.log(`cache: ${hits} hits, ${misses} misses, ${errors} errors, hit rate ${(hitRate * 100).toFixed(1)}%`);
} finally {
  await pool.query('DELETE FROM users WHERE id = $1', [user.id]);
  for await (const keys of redis.scanIterator({ MATCH: `${prefix}*` })) if (keys.length) await redis.del(keys);
  await Promise.all([pool.end(), redis.close()]);
}
