// Starts the Node app on a free port, against DATABASE_URL, for parity_test.go. It prints
// "listening <port>" once it's ready. This is your own app from Chapters 3 to 13.
import pg from 'pg';
import { createApp } from '../../app.mjs';
import { createPgStore } from '../../store-pg.mjs';
import { createAuth } from '../../auth.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', (err) => console.error(err.message));
const app = createApp({ store: createPgStore(pool), auth: createAuth({ pool, secureCookies: false }), log: () => {} });
const server = app.listen(0, '127.0.0.1', () => console.log(`listening ${server.address().port}`));
process.on('SIGTERM', () => server.close(() => pool.end()));
