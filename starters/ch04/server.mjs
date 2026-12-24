import pg from 'pg';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
// Postgres can end a connection at any time, for example when it restarts. Without these, that crashes the app.
pool.on('error', (err) => console.error('idle database client failed:', err.message));
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
const port = Number(process.env.PORT ?? 3000);
createApp({ store: createPgStore(pool) }).listen(port, (err) => {
  if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
  console.log(`notes API on http://localhost:${port}`);
});
