import pg from 'pg';
import { loadConfig } from './config.mjs';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';
import { createAuth } from './auth.mjs';
import { googleSignIn } from './google.mjs';
import { startServer } from './start-server.mjs';
import { createClient } from 'redis';
import { createCachedStore } from './cache.mjs';
import { createQueue } from './queue.mjs';
import { createIdempotency } from './idempotency.mjs';
import { createGrpcServer, startGrpcServer } from './grpc-server.mjs';
import { startTelemetry } from './otel.mjs';
import { createLogger, traceCalls, registerAppMetrics } from './telemetry.mjs';
import { createLimiter, loginKey, rateLimit } from './rate-limit.mjs';
import { createConcurrencyLimit, concurrencyLimit } from './concurrency-limit.mjs';
import { createS3 } from './attachments/s3.mjs';
import { attachmentsRouter } from './attachments/routes.mjs';
import { guardRedis } from './guard-redis.mjs';
import { createCircuitBreaker } from './resilience.mjs';
import { postgresTimeouts } from './guard-postgres.mjs';
import { modelFromEnv } from './models/index.mjs';
import { askRouter } from './ai/ask.mjs';
import { ragFromEnv } from './rag/env.mjs';
import { agentFromEnv } from './agent/env.mjs';
import { shipFromEnv } from './ship/env.mjs';

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const otel = startTelemetry({ serviceName: 'notes-app', otlpEndpoint: config.otlpEndpoint });
const logger = createLogger();
// Chapter 38: with DB_TIMEOUT_MS, a connection or a query that Postgres doesn't answer in time fails.
const pool = new pg.Pool({ connectionString: config.databaseUrl, ...postgresTimeouts(Number(process.env.DB_TIMEOUT_MS ?? 0)) });
pool.on('error', (err) => logger.error('idle database client failed', { error: err })); // or it crashes the process
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
const auth = createAuth({ pool, secureCookies: config.secureCookies });
if (config.google) auth.router.use(googleSignIn({ auth, pool, secureCookies: config.secureCookies, ...config.google }));

let store = traceCalls(createPgStore(pool, { outbox: process.env.OUTBOX === 'true' }), { tracer: otel.tracer, prefix: 'postgres' });
let redis = null;
let cache = null;
if (config.redisUrl) {
  redis = createClient({ url: config.redisUrl, disableOfflineQueue: true }); // fail fast while disconnected
  redis.on('error', (err) => logger.warn(`redis: ${err.message || err.code}`)); // without a listener, one Redis error crashes the process
  redis.connect().catch((err) => logger.warn(`redis: ${err.message || err.code}`)); // don't wait: the app runs without its cache until Redis answers
  // Chapter 38: with REDIS_GUARD=true, a circuit breaker stops the cache from calling a slow or broken Redis.
  const breaker = createCircuitBreaker({ minimumCalls: 20, onStateChange: (from, to) => logger.warn(`cache breaker: ${from} -> ${to}`) });
  const cacheRedis = process.env.REDIS_GUARD === 'true' ? guardRedis(redis, { breaker }) : redis;
  const log = (message) => {
    if (!message.endsWith('circuit breaker is open')) logger.warn(message); // log the breaker's changes, not each refusal
  };
  cache = createCachedStore(store, { redis: cacheRedis, log });
  store = traceCalls(cache, { tracer: otel.tracer, prefix: 'cache' });
}
const queue = redis ? createQueue({ redis, log: (message) => logger.info(message) }) : null; // the web server only adds jobs; worker.mjs runs them
registerAppMetrics({ meter: otel.meter, cache, queue });

let grpcServer = null;
if (config.grpcPort) {
  grpcServer = createGrpcServer({ store, authenticate: auth.userForToken, log: (message) => logger.error(message) });
  logger.info(`gRPC listening on port ${await startGrpcServer(grpcServer, { port: config.grpcPort, host: '0.0.0.0' })}`);
}

// Chapter 27: rate limits, shared by every copy of the app through Redis. Off unless RATE_LIMITS=true.
let limits = null;
if (redis && process.env.RATE_LIMITS === 'true') {
  const log = (message) => logger.warn(message);
  limits = {
    // 5 sign-in attempts per email and address in 15 minutes, keyed by loginKey: the email as sign-in
    // reads it, cut to 254 characters, and the address, an IPv6 one by its /64 block.
    login: rateLimit({
      limiter: createLimiter({ redis, name: 'login', algorithm: 'sliding-window', limit: 5, windowMs: 15 * 60_000 }),
      key: loginKey, log,
    }),
    // Each signed-in user: bursts of up to 20 requests, 10 a second after that.
    requests: rateLimit({ limiter: createLimiter({ redis, name: 'api', algorithm: 'token-bucket', limit: 20, refillPerSecond: 10 }), key: (req) => req.user.id, log }),
  };
}
// Chapter 28: at most CONCURRENCY_LIMIT requests at once in this copy, a quarter of them kept for critical
// requests; the rest wait up to 100 ms by priority, or are shed with 503. Off when unset or 0.
const inFlight = Number(process.env.CONCURRENCY_LIMIT ?? 0);
const concurrency = inFlight > 0 ? concurrencyLimit({ limiter: createConcurrencyLimit({ limit: inFlight, reserved: Math.floor(inFlight / 4), maxWaitMs: 100 }) }) : null;
// Chapter 36: attachments, when an object store is configured, with URLs signed for the edge.
let attachments = null;
if (process.env.S3_ENDPOINT) {
  const s3 = createS3();
  s3.ensureBucketInBackground({ log: (message) => logger.warn(message) }); // don't wait: the app runs without its store
  attachments = attachmentsRouter({ pool, s3, edge: { secret: process.env.EDGE_SECRET ?? 'dev-edge-secret', base: process.env.EDGE_URL ?? 'http://localhost:8095' } });
}
// Chapter 41: questions about a note, answered by the model MODEL_PROVIDER names, within a daily budget.
const ai = process.env.AI === 'true'
  ? askRouter({ pool, store, model: modelFromEnv(), dailyMicros: Number(process.env.AI_DAILY_BUDGET_MICROS ?? 50_000), log: (message) => logger.warn(message) })
  : null;
// Chapter 43: questions of all your notes (RAG=true), answered from what the search and vectors services find.
const rag = process.env.AI === 'true' && process.env.RAG === 'true'
  ? ragFromEnv({ pool, store, model: modelFromEnv(), dailyMicros: Number(process.env.AI_DAILY_BUDGET_MICROS ?? 50_000), log: (message) => logger.warn(message) })
  : null;
// Chapter 46: an agent that uses the notes tools (AGENT=true); every change it wants waits for your approval.
const agent = process.env.AI === 'true' && process.env.AGENT === 'true'
  ? await agentFromEnv({ pool, store, dailyMicros: Number(process.env.AI_DAILY_BUDGET_MICROS ?? 50_000), log: (message) => logger.warn(message) })
  : null;
// Chapter 47: "Ask your notes" (SHIP=true), behind its feature flag, with guardrails, fallbacks and a span per model call.
const ship = process.env.AI === 'true' && process.env.SHIP === 'true'
  ? shipFromEnv({ pool, store, tracer: otel.tracer, meter: otel.meter, dailyMicros: Number(process.env.AI_DAILY_BUDGET_MICROS ?? 50_000), log: (message) => logger.warn(message) })
  : null;
const aiRouters = [ai, rag, agent, ship].filter(Boolean);
const app = createApp({
  store, auth, allowedOrigins: [config.publicUrl], queue, idempotency: createIdempotency({ pool }),
  log: (message) => logger.warn(message), telemetry: { tracer: otel.tracer, meter: otel.meter, logger }, rateLimit: limits, concurrency, attachments, ai: aiRouters.length ? aiRouters : null,
});
// Chapter 27: behind nginx (Chapter 13), TRUST_PROXY=1 makes req.ip the address nginx saw, from X-Forwarded-For.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

startServer({
  app,
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  log: (message) => logger.info(message),
  onShutdown: async () => {
    await new Promise((resolve) => (grpcServer ? grpcServer.tryShutdown(resolve) : resolve()));
    await pool.end();
    await redis?.close();
    await otel.shutdown(); // send the last spans and metrics
  },
});
