import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';

// A throwaway database: this test wipes it. Create it once with `createdb notes_test`.
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test';
let pool, server, base;

before(async () => {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await admin.end();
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

test('POST /notes stores tags lowercased, sorted and without duplicates', async () => {
  const { status, json } = await send('POST', '/notes', { title: 't', tags: ['Work', 'ideas', 'work'] });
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

test('invalid tags are rejected with 400', async () => {
  for (const tags of ['work', [''], ['x'.repeat(31)], Array.from({ length: 11 }, (_, i) => `t${i}`), [7]]) {
    assert.equal((await send('POST', '/notes', { title: 't', tags })).status, 400, JSON.stringify(tags).slice(0, 30));
  }
});

test('creating a note with tags is all-or-nothing', async () => {
  const store = createPgStore(pool);
  await assert.rejects(store.create({ title: 'half', body: '', tags: ['ok', 'x'.repeat(40)], ownerId: TEST_USER.id }));
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM notes');
  assert.equal(rows[0].n, 0, 'the failed tag must roll back the note too');
});

test('the database enforces its own rules, whatever the app checks', async () => {
  await assert.rejects(
    pool.query('INSERT INTO notes (title) VALUES ($1)', ['x'.repeat(201)]),
    (err) => err.code === '23514', // check_violation
  );
});
