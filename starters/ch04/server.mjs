import pg from 'pg';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
const port = Number(process.env.PORT ?? 3000);
createApp({ store: createPgStore(pool) }).listen(port, () => console.log(`notes API on http://localhost:${port}`));
