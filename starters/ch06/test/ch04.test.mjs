import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { freshDatabase } from './db.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';

// This file's own throwaway database, notes_test_ch04. See test/db.mjs.
let DATABASE_URL, pool, server, base;
const borrowed = new Set(); // clients the store took with pool.connect() and hasn't given back
let unfinished = []; // clients it gave back without an error, with their transaction still open

before(async () => {
  DATABASE_URL = await freshDatabase('ch04');
  await migrate(DATABASE_URL, { log: () => {} });
  // The timeouts turn a client never given back, or a transaction never ended, into an error instead of a hang.
  pool = new pg.Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5_000, lock_timeout: 5_000 });
  pool.on('acquire', (client) => borrowed.add(client));
  pool.on('release', (err, client) => {
    borrowed.delete(client);
    if (!err && client.getTransactionStatus() !== 'I') unfinished.push(client); // 'I' is idle: in no transaction
  });
  await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [TEST_USER.id, TEST_USER.email]);
  server = createApp({ store: createPgStore(pool), auth: fakeAuth(), log: () => {} }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
beforeEach(() => pool.query('TRUNCATE notes, tags CASCADE'));
afterEach(async () => {
  const kept = [...borrowed], open = unfinished;
  unfinished = [];
  for (const client of kept) client.release(true); // closes it
  for (const client of open) await client.query('ROLLBACK').catch(() => {});
  assert.equal(kept.length, 0, 'give every client back with client.release(), whatever happens and whatever you return');
  assert.equal(open.length, 0, 'end the transaction before client.release(): await COMMIT, also when update returns null');
});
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
  const title = `it's "durable"`; // quotes: a value must never become part of the SQL
  const { json: note } = await send('POST', '/notes', { title, body: "'); DROP TABLE notes; --", tags: ["o'clock"] });
  const freshPool = new pg.Pool({ connectionString: DATABASE_URL });
  const found = await createPgStore(freshPool).get(note.id, { ownerId: TEST_USER.id });
  await freshPool.end();
  assert.equal(found.title, title);
  assert.deepEqual(found, note, 'the store returns exactly what the API sent, dates as ISO strings');
  for (const key of ['title', 'body', 'tags', 'createdAt', 'updatedAt']) assert.ok(key in found, `a note has ${key}`);
  await assert.rejects(createPgStore(freshPool).get(note.id, { ownerId: TEST_USER.id }), "a database that can't answer is an error, not a missing note");
});

test('POST /notes stores tags trimmed, lowercased, sorted and without duplicates', async () => {
  const { status, json } = await send('POST', '/notes', { title: 't', tags: ['Work', ' ideas ', 'work'] });
  assert.equal(status, 201);
  assert.deepEqual(json.tags, ['ideas', 'work']);
  assert.deepEqual((await send('GET', `/notes/${json.id}`)).json.tags, ['ideas', 'work']);
  for (let i = 0; i < 10; i += 1) { // two requests at once, with the same two new tags in opposite orders
    const pair = [`a${i}`, `b${i}`];
    const made = await Promise.all([pair, pair.toReversed()].map((tags) => send('POST', '/notes', { title: 't', tags })));
    assert.deepEqual(made.map((res) => res.status), [201, 201], 'two requests at once can use the same new tags');
  }
  await pool.query("UPDATE tags SET name = 'a-job' WHERE name = 'work'"); // the first by name, and the last one written
  assert.deepEqual((await send('GET', `/notes/${json.id}`)).json.tags, ['a-job', 'ideas'], 'the store sorts the tags by name');
  const times = (await send('GET', '/notes')).json.notes.map((n) => n.createdAt);
  assert.equal(times.length, 21, 'the list has every note');
  assert.deepEqual(times, times.toSorted().reverse(), 'newest first');
});

test('a note without tags has tags: []', async () => {
  const { json } = await send('POST', '/notes', { title: 'bare' });
  assert.deepEqual(json.tags, []);
  assert.deepEqual((await send('GET', '/notes')).json.notes, [json], 'a note without tags is still in the list');
});

test('GET /notes?tag= returns only notes with that tag, newest first', async () => {
  const a = (await send('POST', '/notes', { title: 'a', tags: ['work'] })).json;
  const b = (await send('POST', '/notes', { title: 'b', tags: ['home'] })).json;
  const c = (await send('POST', '/notes', { title: 'c', tags: ['work', 'urgent'] })).json;
  await send('PATCH', `/notes/${a.id}`, { title: 'z' }); // newest by when it was created, not changed
  const { json } = await send('GET', '/notes?tag=work');
  assert.deepEqual(json.notes.map((n) => n.id), [c.id, a.id]);
  assert.deepEqual(json.notes[0].tags, ['urgent', 'work'], 'filtered notes keep all their tags');
  assert.deepEqual((await send('GET', '/notes')).json.notes.map((n) => n.id), [c.id, b.id, a.id]);
  assert.equal((await send('GET', '/notes?tag=Work')).json.notes.length, 2, 'the filter is lowercased, as tags are');
  for (const tag of ["x' OR '1'='1", 'wor', '%', 'unused']) {
    assert.deepEqual((await send('GET', `/notes?tag=${encodeURIComponent(tag)}`)).json.notes, [], `no note has the tag ${tag}`);
  }
  assert.equal((await send('GET', '/notes?tag=work&tag=home')).status, 400, 'a repeated tag reaches you as an array');
});

test('PATCH with tags replaces the whole set; without tags leaves them alone', async () => {
  const { json: other } = await send('POST', '/notes', { title: 'other', body: 'mine', tags: ['one'] });
  const { json: note } = await send('POST', '/notes', { title: 'x', body: 'keep me', tags: ['one', 'two'] });
  const patch = async (changes) => {
    await pool.query("UPDATE notes SET created_at = '2027-01-04Z', updated_at = '2027-01-04Z' WHERE id = $1", [note.id]);
    const { json: { createdAt, updatedAt, ...rest } } = await send('PATCH', `/notes/${note.id}`, changes);
    assert.equal(createdAt, '2027-01-04T00:00:00.000Z', 'a PATCH never changes createdAt');
    assert.notEqual(updatedAt, createdAt, 'every PATCH sets updatedAt');
    return [rest.title, rest.body, rest.tags];
  };
  assert.deepEqual(await patch({ title: 'y' }), ['y', 'keep me', ['one', 'two']]);
  assert.deepEqual(await patch({ tags: [' Three', 'three'] }), ['y', 'keep me', ['three']]);
  assert.deepEqual(await patch({ title: 'z', body: 'new' }), ['z', 'new', ['three']]);
  assert.deepEqual(await patch({ body: '' }), ['z', '', ['three']], "body: '' clears the body");
  assert.deepEqual(await patch({ tags: [] }), ['z', '', []], 'tags: [] removes every tag');
  assert.deepEqual((await send('GET', `/notes/${other.id}`)).json, other, 'and no other note changes');
});

test('DELETE removes the note and its tag links, but keeps the tag itself', async () => {
  const { json: other } = await send('POST', '/notes', { title: 'stays' });
  const { json: note } = await send('POST', '/notes', { title: 'gone soon', tags: ['keep'] });
  assert.equal((await send('DELETE', `/notes/${note.id}`)).status, 204);
  assert.deepEqual((await send('GET', '/notes')).json.notes, [other], 'only that note is gone');
  const links = await pool.query('SELECT count(*)::int AS n FROM note_tags');
  const tags = await pool.query('SELECT name FROM tags');
  assert.equal(links.rows[0].n, 0);
  assert.deepEqual(tags.rows.map((r) => r.name), ['keep']);
  const slowPool = { connect: () => pool.connect(), query: async (...args) => { await new Promise((r) => setTimeout(r, 50)); return pool.query(...args); } };
  assert.equal(await createPgStore(slowPool).remove(other.id, { ownerId: TEST_USER.id }), true);
  assert.equal((await pool.query('SELECT 1 FROM notes')).rowCount, 0, 'await the DELETE before you answer');
});

test('an id that is not a UUID answers 404, not 500', async () => {
  await send('POST', '/notes', { title: 'another' });
  for (const id of ['not-a-uuid', `${randomUUID()}0`, 'x'.repeat(36), randomUUID()]) { // the last is one no note has
    for (const [method, body] of [['GET'], ['PATCH', { title: 'x', tags: ['t'] }], ['DELETE']]) {
      assert.equal((await send(method, `/notes/${id}`, body)).status, 404, `${method} ${id}`);
    }
  }
});

test('invalid tags are rejected with 400, on POST and on PATCH', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'n' });
  for (const tags of ['work', null, [''], ['   '], ['x'.repeat(31)], ['İ'.repeat(16)], Array.from({ length: 11 }, (_, i) => `t${i}`), [7]]) {
    const label = JSON.stringify(tags).slice(0, 30);
    for (const [method, path] of [['POST', '/notes'], ['PATCH', `/notes/${note.id}`]]) {
      const { status, json } = await send(method, path, { title: 't', tags });
      assert.deepEqual([status, json.error?.code], [400, 'invalid_request'], `${method} ${label}`);
    }
  }
  for (const [method, path, body] of [['POST', '/notes', { title: 'a\0b' }], ['POST', '/notes', { title: 't', tags: ['a\0b'] }], ['PATCH', `/notes/${note.id}`, { body: '\0' }], ['GET', '/notes?tag=%00']]) {
    assert.equal((await send(method, path, body)).status, 400, "Postgres can't store a NUL character, so the client gets a 400");
  }
  const most = Array.from({ length: 10 }, (_, i) => ` ${String(i).repeat(30)} `);
  assert.equal((await send('POST', '/notes', { title: 't', tags: most })).json.tags?.length, 10, '10 tags of 30 characters after trimming are fine');
});

// A pool like the one given, except that one statement of its clients, such as ROLLBACK, fails without
// reaching Postgres, as when the connection drops.
const failsAt = (statement, pool) => ({
  query: (...args) => pool.query(...args),
  async connect() {
    const client = await pool.connect();
    const query = client.query.bind(client);
    const isIt = (sql) => String(sql?.text ?? sql).trim().toUpperCase().startsWith(statement);
    client.query = (sql, ...rest) => (isIt(sql) ? Promise.reject(new Error('connection lost')) : query(sql, ...rest));
    return client;
  },
});

test('creating a note with tags is all-or-nothing', async () => {
  const { json: whole } = await send('POST', '/notes', { title: 'whole', tags: ['before'] });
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
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM notes WHERE title = 'half'");
    assert.equal(rows[0].n, 0, 'the failed tag link must roll back the note too');
    assert.equal((await pool.query("SELECT 1 FROM tags WHERE name = 'ok'")).rowCount, 0, 'and the new tag');
    assert.equal(one.totalCount, 0, 'after a failed transaction, give the client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
    await createPgStore(one).create({ title: 'fine', body: '', ownerId: TEST_USER.id }); // no tags, so no link to fail
    assert.equal(one.idleCount, 1, 'after a transaction that worked, give the client back with no error, client.release(), so the pool can lend it out again');
    await assert.rejects(createPgStore(failsAt('ROLLBACK', one)).create({ title: 'half', body: '', tags: ['ok'], ownerId: TEST_USER.id }), linkFailed,
      "when ROLLBACK fails too, throw the error that made you roll back, not ROLLBACK's");
    assert.equal(one.totalCount, 0, 'when ROLLBACK fails too, still give the client back with the error');
    await assert.rejects(createPgStore(failsAt('BEGIN', one)).create({ title: 'half', body: '', tags: ['ok'], ownerId: TEST_USER.id }));
    assert.equal(one.totalCount, 0, 'when BEGIN fails, give the client back with the error too');
    await assert.rejects(createPgStore(one).update(whole.id, { title: 'half', tags: ['ok'] }, { ownerId: TEST_USER.id }), linkFailed);
    assert.deepEqual(await createPgStore(one).get(whole.id, { ownerId: TEST_USER.id }), whole, 'a failed update must change nothing: update needs a transaction too');
    await assert.rejects(createPgStore(one).update(whole.id, { title: 'x'.repeat(201), tags: [] }, { ownerId: TEST_USER.id }), (err) => err.code === '23514');
    assert.deepEqual(await createPgStore(one).get(whole.id, { ownerId: TEST_USER.id }), whole, 'a title the database refuses must leave the tags alone too');
    // The same error, but at COMMIT, as a deferred constraint gives.
    await pool.query('DROP TRIGGER fail_links ON note_tags');
    await pool.query(`CREATE CONSTRAINT TRIGGER fail_links AFTER INSERT ON note_tags DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION fail_links()`);
    await assert.rejects(createPgStore(one).create({ title: 'half', body: '', tags: ['ok'], ownerId: TEST_USER.id }), linkFailed, 'await COMMIT, and throw its error');
    assert.equal(one.totalCount, 0, 'when COMMIT fails, give the client back with the error too');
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
