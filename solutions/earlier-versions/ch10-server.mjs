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

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const pool = new pg.Pool({ connectionString: config.databaseUrl });
pool.on('error', (err) => console.error('idle database client failed:', err.message)); // or it crashes the process
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
const auth = createAuth({ pool, secureCookies: config.secureCookies });
if (config.google) auth.router.use(googleSignIn({ auth, pool, secureCookies: config.secureCookies, ...config.google }));

let store = createPgStore(pool);
let redis = null;
if (config.redisUrl) {
  redis = createClient({ url: config.redisUrl, disableOfflineQueue: true }); // fail fast while disconnected
  redis.on('error', (err) => console.log(`redis: ${err.message || err.code}`)); // without a listener, one Redis error crashes the process
  redis.connect().catch((err) => console.log(`redis: ${err.message || err.code}`)); // don't wait: the app runs without its cache until Redis answers
  store = createCachedStore(store, { redis, log: console.log });
}
const queue = redis ? createQueue({ redis }) : null; // the web server only adds jobs; worker.mjs runs them

let grpcServer = null;
if (config.grpcPort) {
  grpcServer = createGrpcServer({ store, authenticate: auth.userForToken });
  console.log(`gRPC listening on port ${await startGrpcServer(grpcServer, { port: config.grpcPort, host: '0.0.0.0' })}`);
}

startServer({
  app: createApp({ store, auth, allowedOrigins: [config.publicUrl], queue, idempotency: createIdempotency({ pool }) }),
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  onShutdown: async () => {
    await new Promise((resolve) => (grpcServer ? grpcServer.tryShutdown(resolve) : resolve()));
    await pool.end();
    await redis?.close();
  },
});
