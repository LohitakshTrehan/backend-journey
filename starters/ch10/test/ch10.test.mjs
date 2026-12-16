import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createIdempotency } from '../idempotency.mjs';
import { migrate } from '../migrate.mjs';
import { fakeAuth } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

// Each test uses its own users, so the tests can't see each other's notes.
let users = 0;
const newUser = () => {
  const n = String(++users).padStart(12, '0');
  return { id: `00000000-0000-4000-8000-${n}`, email: `user${n}@example.com`, role: 'user' };
};
let DATABASE_URL, pool, store;

before(async () => {
  DATABASE_URL = await freshDatabase('ch10');
  await migrate(DATABASE_URL, { log: () => {} });
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  store = createPgStore(pool);
});
after(() => pool.end());

// Signs a fresh user up in the database and starts an app that treats every request as theirs.
async function startAs(t, { user = newUser(), appStore = store, appPool = pool, idempotencyPool = appPool } = {}) {
  await appPool.query('INSERT INTO users (id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, user.email]);
  const server = createApp({ store: appStore, auth: fakeAuth(user), log: () => {}, idempotency: createIdempotency({ pool: idempotencyPool }) }).listen(0);
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`;
  const send = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, json: text ? JSON.parse(text) : null };
  };
  return { user, send };
}
const createNotes = async (send, titles, extra = {}) => {
  const ids = [];
  for (const title of titles) ids.push((await send('POST', '/notes', { title, ...extra })).json.id);
  return ids;
};
const countNotes = async (ownerId, title) =>
  (await pool.query('SELECT count(*)::int AS n FROM notes WHERE owner_id = $1 AND title = $2', [ownerId, title])).rows[0].n;

test('GET /notes?limit= pages through every note once, newest first; without it, nothing changes', async (t) => {
  const { send } = await startAs(t);
  const ids = await createNotes(send, ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7']);
  const seen = [];
  const sizes = [];
  let cursor;
  do {
    const { status, json } = await send('GET', `/notes?limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    assert.equal(status, 200);
    sizes.push(json.notes.length);
    seen.push(...json.notes.map((n) => n.id));
    cursor = json.nextCursor;
  } while (cursor);
  assert.deepEqual(sizes, [3, 3, 1]);
  assert.deepEqual(seen, ids.toReversed());
  const unpaged = await send('GET', '/notes');
  assert.deepEqual(Object.keys(unpaged.json), ['notes'], 'without limit or cursor, the response keeps its old shape');
  assert.equal(unpaged.json.notes.length, 7);
});

test('notes created between page requests are neither skipped nor repeated', async (t) => {
  const { send } = await startAs(t);
  const [a, b, c, d, e, f] = await createNotes(send, ['a', 'b', 'c', 'd', 'e', 'f']);
  const first = (await send('GET', '/notes?limit=2')).json;
  assert.deepEqual(first.notes.map((n) => n.id), [f, e]);
  await createNotes(send, ['g', 'h']); // newer notes arrive while the user scrolls
  const second = (await send('GET', `/notes?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`)).json;
  const third = (await send('GET', `/notes?limit=2&cursor=${encodeURIComponent(second.nextCursor)}`)).json;
  assert.deepEqual([...second.notes, ...third.notes].map((n) => n.id), [d, c, b, a]);
  assert.equal(third.nextCursor, null);
});

test('limit and cursor are checked: bad values get 400, 0 means 20, big limits shrink to 100', async (t) => {
  const { user, send } = await startAs(t);
  await pool.query("INSERT INTO notes (title, owner_id) SELECT 'bulk ' || i, $1 FROM generate_series(1, 105) AS i", [user.id]);
  for (const bad of ['-1', 'abc', '1.5']) {
    const res = await send('GET', `/notes?limit=${bad}`);
    assert.equal(res.status, 400, `limit=${bad}`);
    assert.equal(res.json.error.code, 'invalid_request');
  }
  assert.equal((await send('GET', '/notes?limit=0')).json.notes.length, 20, 'limit=0 means the default, as AIP-158 says');
  const big = (await send('GET', '/notes?limit=1000')).json;
  assert.equal(big.notes.length, 100);
  assert.ok(big.nextCursor);
  assert.equal((await send('GET', `/notes?cursor=${encodeURIComponent(big.nextCursor)}`)).json.notes.length, 5, 'with a cursor, limit defaults to 20');
  const garbage = await send('GET', '/notes?limit=5&cursor=not-a-cursor');
  assert.equal(garbage.status, 400);
  assert.equal(garbage.json.error.code, 'invalid_cursor');
  await createNotes(send, ['w1', 'w2'], { tags: ['work'] });
  const work = (await send('GET', '/notes?tag=work&limit=1')).json;
  assert.equal((await send('GET', `/notes?tag=home&limit=1&cursor=${encodeURIComponent(work.nextCursor)}`)).status, 400, 'a cursor only works with the filter it was made for');
});

test("pages never include another owner's notes, even with someone else's cursor", async (t) => {
  const ada = await startAs(t);
  const bob = await startAs(t);
  const adaIds = await createNotes(ada.send, ['a1', 'a2', 'a3']);
  const bobIds = await createNotes(bob.send, ['b1', 'b2', 'b3']);
  const adaPage = (await ada.send('GET', '/notes?limit=2')).json;
  assert.deepEqual(adaPage.notes.map((n) => n.id), adaIds.slice(1).toReversed());
  const bobWithAdasCursor = (await bob.send('GET', `/notes?limit=10&cursor=${encodeURIComponent(adaPage.nextCursor)}`)).json;
  assert.ok(bobWithAdasCursor.notes.every((n) => bobIds.includes(n.id)), "a cursor is a position, not a permission: Bob still sees only his notes");
});

test('a retried POST with the same Idempotency-Key gets the first response again, and makes one note', async (t) => {
  const { user, send } = await startAs(t);
  const key = { 'Idempotency-Key': 'pay-once-1' };
  const first = await send('POST', '/notes', { title: 'pay once' }, key);
  const retry = await send('POST', '/notes', { title: 'pay once' }, key);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 201);
  assert.equal(retry.text, first.text, 'the replay is the first response, byte for byte');
  assert.equal(retry.headers.get('location'), `/notes/${first.json.id}`);
  assert.equal(retry.headers.get('idempotent-replayed'), 'true');
  assert.equal(first.headers.get('idempotent-replayed'), null);
  assert.equal(await countNotes(user.id, 'pay once'), 1);
});

test('the same key with a different body gets 422, and each user has their own keys', async (t) => {
  const ada = await startAs(t);
  const bob = await startAs(t);
  const key = { 'Idempotency-Key': 'shared-key' };
  assert.equal((await ada.send('POST', '/notes', { title: 'first' }, key)).status, 201);
  const reused = await ada.send('POST', '/notes', { title: 'second' }, key);
  assert.equal(reused.status, 422);
  assert.equal(reused.json.error.code, 'idempotency_key_reused');
  const bobs = await bob.send('POST', '/notes', { title: 'second' }, key);
  assert.equal(bobs.status, 201, "Bob's key is his own, even if Ada used the same string");
  assert.equal(bobs.headers.get('idempotent-replayed'), null);
  assert.equal(await countNotes(bob.user.id, 'second'), 1);
});

test('five concurrent requests with one key create exactly one note', async (t) => {
  // Every idempotency query waits 20 ms first, as on a busy database, so the requests overlap for sure.
  const slowPool = { query: async (...args) => { await new Promise((r) => setTimeout(r, 20)); return pool.query(...args); } };
  const { user, send } = await startAs(t, { idempotencyPool: slowPool });
  const results = await Promise.all(Array.from({ length: 5 }, () => send('POST', '/notes', { title: 'double click' }, { 'Idempotency-Key': 'click-1' })));
  const fresh = results.filter((r) => r.status === 201 && !r.headers.get('idempotent-replayed'));
  assert.equal(fresh.length, 1, 'exactly one request runs');
  for (const r of results) assert.ok([201, 409].includes(r.status), `every other request is a replay or a 409, got ${r.status}`);
  assert.equal(await countNotes(user.id, 'double click'), 1);
});

test('a request that fails with a 500 releases its key, so a retry can succeed', async (t) => {
  let failNext = true;
  const flakyStore = { ...store, create: async (fields) => { if (failNext) { failNext = false; throw new Error('connection reset'); } return store.create(fields); } };
  const { user, send } = await startAs(t, { appStore: flakyStore });
  const key = { 'Idempotency-Key': 'retry-me' };
  assert.equal((await send('POST', '/notes', { title: 'eventually' }, key)).status, 500);
  const retry = await send('POST', '/notes', { title: 'eventually' }, key);
  assert.equal(retry.status, 201);
  assert.equal(retry.headers.get('idempotent-replayed'), null, 'the retry really ran');
  const saved = await pool.query('SELECT status FROM idempotency_keys WHERE owner_id = $1 AND key = $2', [user.id, 'retry-me']);
  assert.equal(saved.rows[0]?.status, 201, 'the successful retry saved its response under the key');
  assert.equal(await countNotes(user.id, 'eventually'), 1);
});

test('keys live in Postgres: after a restart, a retry still gets the first response', async (t) => {
  const before = await startAs(t);
  const first = await before.send('POST', '/notes', { title: 'survives' }, { 'Idempotency-Key': 'restart-1' });
  const freshPool = new pg.Pool({ connectionString: DATABASE_URL }); // a new process would have a new pool
  t.after(() => freshPool.end());
  const afterRestart = await startAs(t, { user: before.user, appStore: createPgStore(freshPool), appPool: freshPool });
  const retry = await afterRestart.send('POST', '/notes', { title: 'survives' }, { 'Idempotency-Key': 'restart-1' });
  assert.equal(retry.headers.get('idempotent-replayed'), 'true');
  assert.equal(retry.json.id, first.json.id);
  assert.equal(await countNotes(before.user.id, 'survives'), 1);
});
