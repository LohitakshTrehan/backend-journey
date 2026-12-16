import pg from 'pg';

// The database you created once with `createdb notes_test`. Tests never write to it. Each test
// file asks for its own database, named after itself, so test files can run in parallel.
const BASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test';

// Drops and recreates an empty database, such as notes_test_ch04, and returns its URL.
export async function freshDatabase(name) {
  const url = new URL(BASE_URL);
  const database = `${decodeURIComponent(url.pathname.slice(1))}_${name}`;
  const admin = new pg.Client({ connectionString: BASE_URL });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(database)} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(database)}`);
  } finally {
    await admin.end();
  }
  url.pathname = `/${encodeURIComponent(database)}`;
  return url.toString();
}
