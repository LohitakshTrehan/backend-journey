import pg from 'pg';
import { loadConfig } from './config.mjs';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';
import { createAuth } from './auth.mjs';
import { googleSignIn } from './google.mjs';
import { startServer } from './start-server.mjs';

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const pool = new pg.Pool({ connectionString: config.databaseUrl });
pool.on('error', (err) => console.error('idle database client failed:', err.message)); // or it crashes the process
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
const auth = createAuth({ pool, secureCookies: config.secureCookies });
if (config.google) auth.router.use(googleSignIn({ auth, pool, secureCookies: config.secureCookies, ...config.google }));

startServer({
  app: createApp({ store: createPgStore(pool), auth, allowedOrigins: [config.publicUrl] }),
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  onShutdown: () => pool.end(),
});
