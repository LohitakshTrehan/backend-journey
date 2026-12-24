// The background worker: a second process that runs queued jobs. Start it with `npm run worker`.
import pg from 'pg';
import { createClient } from 'redis';
import { loadConfig } from './config.mjs';
import { createPgStore } from './store-pg.mjs';
import { createQueue } from './queue.mjs';
import { createJobHandlers } from './jobs.mjs';
import { startTelemetry } from './otel.mjs';
import { createLogger, traceCalls } from './telemetry.mjs';

const config = loadConfig();
if (!config.redisUrl) throw new Error('The worker needs REDIS_URL');
const otel = startTelemetry({ serviceName: 'notes-worker', otlpEndpoint: config.otlpEndpoint });
const logger = createLogger();
const pool = new pg.Pool({ connectionString: config.databaseUrl });
pool.on('error', (err) => logger.error('idle database client failed', { error: err })); // or it crashes the process
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
// The worker's own Redis connection: XREADGROUP with BLOCK holds a connection while it waits.
const redis = createClient({ url: config.redisUrl, disableOfflineQueue: true }); // fail fast while Redis is down
redis.on('error', (err) => logger.warn(`redis: ${err.message || err.code}`));
await redis.connect();

const queue = createQueue({ redis, log: (message) => logger.warn(message) });
await queue.setup();
// Each job becomes a span named job.<type>, with its store calls inside it.
const handlers = traceCalls(createJobHandlers({ store: traceCalls(createPgStore(pool, { outbox: process.env.OUTBOX === 'true' }), { tracer: otel.tracer, prefix: 'postgres' }) }), { tracer: otel.tracer, prefix: 'job' });

// SIGTERM, as on every deploy: stop taking new jobs, but finish the one in hand (Chapter 5).
const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info(`${signal} received: finishing the job in hand`);
    stop.abort();
  });
}
logger.info(`worker ${process.pid} waiting for jobs`);
await queue.work(handlers, { signal: stop.signal });
await Promise.all([pool.end(), redis.close()]);
await otel.shutdown(); // send the last spans
logger.info('worker stopped');
