import pg from 'pg';
import { loadConfig } from './config.mjs';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';
import { startServer } from './start-server.mjs';

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const pool = new pg.Pool({ connectionString: config.databaseUrl });

startServer({
  app: createApp({ store: createPgStore(pool) }),
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  onShutdown: () => pool.end(),
});
