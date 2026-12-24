import pg from 'pg';
import { loadConfig } from './config.mjs';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';
import { startServer } from './start-server.mjs';

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const pool = new pg.Pool({ connectionString: config.databaseUrl });
// An idle client can lose its connection, for example when Neon scales to zero. Without a
// listener, that error crashes the process; with one, the pool just opens a new connection.
pool.on('error', (err) => console.error('idle database client failed:', err.message));
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process

startServer({
  app: createApp({ store: createPgStore(pool) }),
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  onShutdown: () => pool.end(),
});
