// The background worker: a second process that runs queued jobs. Start it with `npm run worker`.
import pg from 'pg';
import { createClient } from 'redis';
import { loadConfig } from './config.mjs';
import { createPgStore } from './store-pg.mjs';
import { createQueue } from './queue.mjs';
import { createJobHandlers } from './jobs.mjs';

const config = loadConfig();
if (!config.redisUrl) throw new Error('The worker needs REDIS_URL');
const pool = new pg.Pool({ connectionString: config.databaseUrl });
pool.on('error', (err) => console.error('idle database client failed:', err.message)); // or it crashes the process
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
// The worker's own Redis connection: XREADGROUP with BLOCK holds a connection while it waits.
const redis = createClient({ url: config.redisUrl, disableOfflineQueue: true }); // fail fast while Redis is down
redis.on('error', (err) => console.log(`redis: ${err.message || err.code}`));
await redis.connect();

const queue = createQueue({ redis });
await queue.setup();
const handlers = createJobHandlers({ store: createPgStore(pool) });

// SIGTERM, as on every deploy: stop taking new jobs, but finish the one in hand (Chapter 5).
const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received: finishing the job in hand`);
    stop.abort();
  });
}
console.log(`worker ${process.pid} waiting for jobs`);
await queue.work(handlers, { signal: stop.signal });
await Promise.all([pool.end(), redis.close()]);
console.log('worker stopped');
