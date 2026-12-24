import { realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

// Applies each migrations/*.sql file not yet recorded in schema_migrations, in name order.
// Each file runs in its own transaction, so a failing migration leaves nothing half-done.
export async function migrate(databaseUrl, { log = console.log } = {}) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(4242)'); // one migrator at a time
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.name));
    const dir = new URL('./migrations/', import.meta.url);
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (applied.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(await readFile(new URL(file, dir), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        log(`applied ${file}`);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
        throw err;
      }
    }
  } finally {
    await client.end();
  }
}

// Run directly: DATABASE_URL=postgres://... node migrate.mjs
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  if (!process.env.DATABASE_URL) {
    console.error('Set DATABASE_URL, for example postgres://localhost/notes_dev');
    process.exit(1);
  }
  await migrate(process.env.DATABASE_URL);
}
