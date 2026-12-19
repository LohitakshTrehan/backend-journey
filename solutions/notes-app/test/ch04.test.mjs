import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { freshDatabase } from './db.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';

// This file's own throwaway database, notes_test_ch04. See test/db.mjs.
let DATABASE_URL, pool, server, base;

before(async () => {
  DATABASE_URL = await freshDatabase('ch04');
  await migrate(DATABASE_URL, { log: () => {} });
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [TEST_USER.id, TEST_USER.email]);
  server = createApp({ store: createPgStore(pool), auth: fakeAuth(), log: () => {} }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
beforeEach(() => pool.query('TRUNCATE notes, tags CASCADE'));
after(async () => {
  server.close();
  await pool.end();
});

const send = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
};

test('notes survive a restart: a brand-new pool and store still find them', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'durable', body: 'still here' });
  const freshPool = new pg.Pool({ connectionString: DATABASE_URL });
  const found = await createPgStore(freshPool).get(note.id, { ownerId: TEST_USER.id });
  await freshPool.end();
  assert.equal(found.body, 'still here');
});

test('POST /notes stores tags trimmed, lowercased, sorted and without duplicates', async () => {
  const { status, json } = await send('POST', '/notes', { title: 't', tags: ['Work', ' ideas ', 'work'] });
  assert.equal(status, 201);
  assert.deepEqual(json.tags, ['ideas', 'work']);
  assert.deepEqual((await send('GET', `/notes/${json.id}`)).json.tags, ['ideas', 'work']);
});

test('a note without tags has tags: []', async () => {
  const { json } = await send('POST', '/notes', { title: 'bare' });
  assert.deepEqual(json.tags, []);
});

test('GET /notes?tag= returns only notes with that tag, newest first', async () => {
  const a = (await send('POST', '/notes', { title: 'a', tags: ['work'] })).json;
  await send('POST', '/notes', { title: 'b', tags: ['home'] });
  const c = (await send('POST', '/notes', { title: 'c', tags: ['work', 'urgent'] })).json;
  const { json } = await send('GET', '/notes?tag=work');
  assert.deepEqual(json.notes.map((n) => n.id), [c.id, a.id]);
  assert.deepEqual(json.notes[0].tags, ['urgent', 'work'], 'filtered notes keep all their tags');
  assert.equal((await send('GET', '/notes')).json.notes.length, 3);
});

test('PATCH with tags replaces the whole set; without tags leaves them alone', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'x', tags: ['one', 'two'] });
  assert.deepEqual((await send('PATCH', `/notes/${note.id}`, { title: 'y' })).json.tags, ['one', 'two']);
  assert.deepEqual((await send('PATCH', `/notes/${note.id}`, { tags: ['three'] })).json.tags, ['three']);
});

test('DELETE removes the note and its tag links, but keeps the tag itself', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'gone soon', tags: ['keep'] });
  assert.equal((await send('DELETE', `/notes/${note.id}`)).status, 204);
  const links = await pool.query('SELECT count(*)::int AS n FROM note_tags');
  const tags = await pool.query('SELECT name FROM tags');
  assert.equal(links.rows[0].n, 0);
  assert.deepEqual(tags.rows.map((r) => r.name), ['keep']);
});

test('an id that is not a UUID answers 404, not 500', async () => {
  for (const [method, body] of [['GET'], ['PATCH', { title: 'x' }], ['DELETE']]) {
    assert.equal((await send(method, '/notes/not-a-uuid', body)).status, 404, method);
  }
});

test('invalid tags are rejected with 400, on POST and on PATCH', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'n' });
  for (const tags of ['work', [''], ['   '], ['x'.repeat(31)], Array.from({ length: 11 }, (_, i) => `t${i}`), [7]]) {
    const label = JSON.stringify(tags).slice(0, 30);
    assert.equal((await send('POST', '/notes', { title: 't', tags })).status, 400, `POST ${label}`);
    assert.equal((await send('PATCH', `/notes/${note.id}`, { tags })).status, 400, `PATCH ${label}`);
  }
});

// A pool like the one given, except that its clients' ROLLBACK fails without reaching Postgres, as when
// the connection drops.
const rollbackFails = (pool) => ({
  query: (...args) => pool.query(...args),
  async connect() {
    const client = await pool.connect();
    const query = client.query.bind(client);
    const isRollback = (sql) => String(sql?.text ?? sql).trim().toUpperCase().startsWith('ROLLBACK');
    client.query = (sql, ...rest) => (isRollback(sql) ? Promise.reject(new Error('connection lost')) : query(sql, ...rest));
    return client;
  },
});

test('creating a note with tags is all-or-nothing', async () => {
  // Make every tag link fail, so the failure comes after the note row, whatever order create() uses.
  await pool.query(`CREATE FUNCTION fail_links() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'no tag links today'; END $$`);
  await pool.query('CREATE TRIGGER fail_links BEFORE INSERT ON note_tags FOR EACH ROW EXECUTE FUNCTION fail_links()');
  const one = new pg.Pool({ connectionString: DATABASE_URL, max: 1, connectionTimeoutMillis: 5_000 }); // one connection, to see what becomes of it
  const opened = [];
  one.on('connect', (client) => opened.push(client));
  // What a failed tag link must throw. A query on the pool waits while the transaction holds its one
  // connection, and fails after connectionTimeoutMillis: name that mistake, not the pool's error.
  const linkFailed = (err) => {
    if (/timeout exceeded when trying to connect/.test(err.message)) {
      assert.fail('create borrowed a second connection while its transaction held the first: inside a transaction, query with its client only');
    }
    return /no tag links today/.test(err.message);
  };
  try {
    await assert.rejects(createPgStore(one).create({ title: 'half', body: '', tags: ['ok'], ownerId: TEST_USER.id }), linkFailed);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM notes');
    assert.equal(rows[0].n, 0, 'the failed tag link must roll back the note too');
    assert.equal(one.totalCount, 0, 'after a failed transaction, give the client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
    await createPgStore(one).create({ title: 'fine', body: '', ownerId: TEST_USER.id }); // no tags, so no link to fail
    assert.equal(one.idleCount, 1, 'after a transaction that worked, give the client back with no error, client.release(), so the pool can lend it out again');
    await assert.rejects(createPgStore(rollbackFails(one)).create({ title: 'half', body: '', tags: ['ok'], ownerId: TEST_USER.id }), linkFailed,
      "when ROLLBACK fails too, throw the error that made you roll back, not ROLLBACK's");
    assert.equal(one.totalCount, 0, 'when ROLLBACK fails too, still give the client back with the error');
  } finally {
    one.end().catch(() => {});
    for (const client of opened) client.end().catch(() => {}); // even one a bug never gave back
    await pool.query('DROP FUNCTION fail_links() CASCADE'); // drops the trigger too
  }
});

test('the database enforces its own rules, whatever the app checks', async () => {
  await assert.rejects(
    pool.query('INSERT INTO notes (title) VALUES ($1)', ['x'.repeat(201)]),
    (err) => err.code === '23514', // check_violation
  );
  await assert.rejects(pool.query('INSERT INTO tags (name) VALUES ($1)', ['x'.repeat(31)]), (err) => err.code === '23514');
});
