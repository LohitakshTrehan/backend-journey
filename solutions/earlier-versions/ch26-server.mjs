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

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const otel = startTelemetry({ serviceName: 'notes-app', otlpEndpoint: config.otlpEndpoint });
const logger = createLogger();
const pool = new pg.Pool({ connectionString: config.databaseUrl });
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
  cache = createCachedStore(store, { redis, log: (message) => logger.warn(message) });
  store = traceCalls(cache, { tracer: otel.tracer, prefix: 'cache' });
}
const queue = redis ? createQueue({ redis, log: (message) => logger.info(message) }) : null; // the web server only adds jobs; worker.mjs runs them
registerAppMetrics({ meter: otel.meter, cache, queue });

let grpcServer = null;
if (config.grpcPort) {
  grpcServer = createGrpcServer({ store, authenticate: auth.userForToken, log: (message) => logger.error(message) });
  logger.info(`gRPC listening on port ${await startGrpcServer(grpcServer, { port: config.grpcPort, host: '0.0.0.0' })}`);
}

startServer({
  app: createApp({
    store, auth, allowedOrigins: [config.publicUrl], queue, idempotency: createIdempotency({ pool }),
    log: (message) => logger.warn(message), telemetry: { tracer: otel.tracer, meter: otel.meter, logger },
  }),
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
