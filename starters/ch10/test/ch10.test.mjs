import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import net from 'node:net';
import pg from 'pg';
import grpc from '@grpc/grpc-js';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createIdempotency } from '../idempotency.mjs';
import { encodeCursor } from '../cursor.mjs';
import { migrate } from '../migrate.mjs';
import { Notes } from '../grpc-server.mjs';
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
const TIMEOUT = { timeout: 20_000 }; // a request that never gets an answer fails its own test, with a message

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
    assert.ok(!text || res.headers.get('content-type').startsWith('application/json'), `${method} ${path} answered ${res.status} with something other than JSON:\n${text}`);
    return { status: res.status, headers: res.headers, text, json: text ? JSON.parse(text) : null };
  };
  return { user, send };
}
// Every query waits 20 ms first, as on a busy database, so requests overlap for sure.
const slowPool = { connect: () => pool.connect(), query: async (...args) => { await new Promise((r) => setTimeout(r, 20)); return pool.query(...args); } };
const createNotes = async (send, titles, extra = {}) => {
  const ids = [];
  for (const title of titles) ids.push((await send('POST', '/notes', { title, ...extra })).json.id);
  return ids;
};
const countNotes = async (ownerId, title) =>
  (await pool.query('SELECT count(*)::int AS n FROM notes WHERE owner_id = $1 AND title = $2', [ownerId, title])).rows[0].n;

test('GET /notes?limit= pages through every note once, newest first; without it, nothing changes', TIMEOUT, async (t) => {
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
    assert.ok(sizes.length <= 3, 'a fourth page: is the cursor used?');
  } while (cursor);
  assert.deepEqual(sizes, [3, 3, 1]);
  assert.deepEqual(seen, ids.toReversed());
  const unpaged = await send('GET', '/notes');
  assert.deepEqual(Object.keys(unpaged.json), ['notes'], 'without limit or cursor, the response keeps its old shape');
  assert.equal(unpaged.json.notes.length, 7);
});

test('notes created between page requests are neither skipped nor repeated', TIMEOUT, async (t) => {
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

test('limit and cursor are checked: bad values get 400, 0 means 20, big limits shrink to 100', TIMEOUT, async (t) => {
  const { user, send } = await startAs(t);
  // All in one millisecond, 35 to a microsecond, so page 1 of 100 ends between two notes of the same microsecond.
  await pool.query("INSERT INTO notes (title, owner_id, created_at) SELECT 'bulk ' || i, $1, '2026-01-01T00:00:00Z'::timestamptz + (500 + i % 3) * interval '1 microsecond' FROM generate_series(1, 105) AS i", [user.id]);
  for (const bad of ['-1', 'abc', '1.5']) {
    const res = await send('GET', `/notes?limit=${bad}`);
    assert.equal(res.status, 400, `limit=${bad}`);
    assert.equal(res.json.error.code, 'invalid_request');
  }
  assert.equal((await send('GET', '/notes?limit=0')).json.notes.length, 20, 'limit=0 means the default, as AIP-158 says');
  const big = (await send('GET', '/notes?limit=1000')).json;
  assert.equal(big.notes.length, 100);
  assert.ok(big.nextCursor);
  assert.match(big.nextCursor, /^[\w-]+$/, 'a cursor is base64url, so it fits in a URL as it is');
  const rest = (await send('GET', `/notes?cursor=${encodeURIComponent(big.nextCursor)}`)).json;
  assert.equal(rest.notes.length, 5);
  const one = (await send('GET', '/notes?limit=1')).json;
  assert.equal((await send('GET', `/notes?cursor=${encodeURIComponent(one.nextCursor)}`)).json.notes.length, 20, 'with a cursor, limit defaults to 20');
  assert.equal((await store.listPage({ ownerId: user.id })).notes.length, 20, 'and in listPage too');
  assert.equal(new Set([...big.notes, ...rest.notes].map((n) => n.id)).size, 105, 'notes made in the same microsecond are neither skipped nor repeated');
  const garbage = await send('GET', '/notes?limit=5&cursor=not-a-cursor');
  assert.equal(garbage.status, 400);
  assert.equal(garbage.json.error.code, 'invalid_cursor');
  await createNotes(send, ['w1', 'w2'], { tags: ['work'] });
  await createNotes(send, ['h1'], { tags: ['home', 'work'] });
  await createNotes(send, ['other'], { tags: ['home'] });
  const work = (await send('GET', '/notes?tag=Work&limit=2')).json;
  const more = (await send('GET', `/notes?tag=work&limit=2&cursor=${encodeURIComponent(work.nextCursor)}`)).json;
  assert.deepEqual([...work.notes, ...more.notes].map((n) => [n.title, n.tags]), [['h1', ['home', 'work']], ['w2', ['work']], ['w1', ['work']]], 'pages keep the tag filter, whatever its case, and each note keeps all its tags');
  assert.equal(more.nextCursor, null);
  const id = work.notes[0].id;
  const refused = {
    'a cursor for another tag': `tag=home&cursor=${work.nextCursor}`,
    "a tag's cursor without the tag": `cursor=${work.nextCursor}`,
    'a cursor without a tag, sent with one': `tag=work&cursor=${big.nextCursor}`,
    'JSON that is not an object': `cursor=${Buffer.from('null').toString('base64url')}`,
    'a position that is not digits': `cursor=${encodeCursor({ position: 'yesterday', id })}`,
    'a position too big for Postgres': `cursor=${encodeCursor({ position: '9'.repeat(30), id })}`,
    'an id that is not a UUID': `cursor=${encodeCursor({ position: '1', id: 'x' })}`,
  };
  for (const [why, query] of Object.entries(refused)) {
    const res = await send('GET', `/notes?limit=5&${query}`);
    assert.deepEqual([res.status, res.json.error?.code], [400, 'invalid_cursor'], why);
  }
});

test("pages never include another owner's notes, even with someone else's cursor", TIMEOUT, async (t) => {
  const ada = await startAs(t);
  const bob = await startAs(t);
  const adaIds = await createNotes(ada.send, ['a1', 'a2', 'a3']);
  const bobIds = await createNotes(bob.send, ['b1', 'b2', 'b3']);
  const adaPage = (await ada.send('GET', '/notes?limit=2')).json;
  assert.deepEqual(adaPage.notes.map((n) => n.id), adaIds.slice(1).toReversed());
  const bobWithAdasCursor = (await bob.send('GET', `/notes?limit=10&cursor=${encodeURIComponent(adaPage.nextCursor)}`)).json;
  assert.ok(bobWithAdasCursor.notes.every((n) => bobIds.includes(n.id)), "a cursor is a position, not a permission: Bob still sees only his notes");
  const adaWithBobsCursor = (await ada.send('GET', `/notes?limit=10&cursor=${encodeURIComponent((await bob.send('GET', '/notes?limit=2')).json.nextCursor)}`)).json;
  assert.deepEqual(adaWithBobsCursor.notes.map((n) => n.id), adaIds.toReversed(), "and Ada, with Bob's, sees only hers");
  const admin = await startAs(t, { user: { ...newUser(), role: 'admin' } });
  assert.deepEqual((await admin.send('GET', '/notes?limit=10')).json, { notes: [], nextCursor: null }, "an admin's list holds their own notes, paged or not");
  await assert.rejects(store.listPage({ limit: 1 }), /ownerId/, 'listPage refuses a call that does not say whose notes');
});

test('a retried POST with the same Idempotency-Key gets the first response again, and makes one note', TIMEOUT, async (t) => {
  let delay = 0; // once the note exists, every idempotency query is slow, until the first response arrives
  const { user, send } = await startAs(t, {
    appStore: { ...store, create: async (fields) => { const note = await store.create(fields); delay = 100; return note; } },
    idempotencyPool: { connect: () => pool.connect(), query: async (...args) => { await new Promise((r) => setTimeout(r, delay)); return pool.query(...args); } },
  });
  const key = { 'Idempotency-Key': 'pay-once-1' };
  const first = await send('POST', '/notes', { title: 'pay once' }, key);
  delay = 0;
  const retry = await send('POST', '/notes', { title: 'pay once' }, key);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 201);
  assert.equal(retry.text, first.text, 'the replay is the first response, byte for byte');
  assert.equal(retry.headers.get('location'), `/notes/${first.json.id}`);
  assert.equal(retry.headers.get('idempotent-replayed'), 'true');
  assert.equal(first.headers.get('idempotent-replayed'), null);
  assert.equal(await countNotes(user.id, 'pay once'), 1);
  // A 4xx is an answer too: it's saved and replayed with its own status.
  const refused = [];
  for (let i = 0; i < 2; i++) refused.push(await send('POST', '/notes', { title: '' }, { 'Idempotency-Key': 'k'.repeat(255) }));
  assert.deepEqual(refused.map((r) => [r.status, r.headers.get('idempotent-replayed')]), [[400, null], [400, 'true']]);
  for (const bad of ['', 'k'.repeat(256)]) {
    const res = await send('POST', '/notes', { title: 'bad key' }, { 'Idempotency-Key': bad });
    assert.deepEqual([res.status, res.json.error?.code], [400, 'invalid_request'], `a key of ${bad.length} characters`);
  }
  assert.equal(await countNotes(user.id, 'bad key'), 0);
});

test('the same key with a different body gets 422, and each user has their own keys', TIMEOUT, async (t) => {
  const ada = await startAs(t);
  const bob = await startAs(t);
  const key = { 'Idempotency-Key': 'shared-key' };
  assert.equal((await ada.send('POST', '/notes', { title: 'first' }, key)).status, 201);
  for (const [path, body] of [['/notes', { title: 'second' }], ['/notes', { title: 'first', body: 'and more' }], ['/notes?v=2', { title: 'first' }]]) {
    const reused = await ada.send('POST', path, body, key);
    assert.equal(reused.status, 422, `POST ${path} ${JSON.stringify(body)}`);
    assert.equal(reused.json.error.code, 'idempotency_key_reused');
  }
  const bobs = await bob.send('POST', '/notes', { title: 'second' }, key);
  assert.equal(bobs.status, 201, "Bob's key is his own, even if Ada used the same string");
  assert.equal(bobs.headers.get('idempotent-replayed'), null);
  assert.equal(await countNotes(bob.user.id, 'second'), 1);
  const replays = [await ada.send('POST', '/notes', { title: 'first' }, key), await bob.send('POST', '/notes', { title: 'second' }, key)];
  assert.deepEqual(replays.map((r) => [r.status, r.json.title]), [[201, 'first'], [201, 'second']], 'each gets their own saved response');
});

test('five concurrent requests with one key create exactly one note', TIMEOUT, async (t) => {
  const { user, send } = await startAs(t, { idempotencyPool: slowPool });
  const results = await Promise.all(Array.from({ length: 5 }, () => send('POST', '/notes', { title: 'double click' }, { 'Idempotency-Key': 'click-1' })));
  const fresh = results.filter((r) => r.status === 201 && !r.headers.get('idempotent-replayed'));
  assert.equal(fresh.length, 1, 'exactly one request runs');
  for (const r of results) assert.ok([201, 409].includes(r.status), `every other request is a replay or a 409, got ${r.status}`);
  assert.equal(await countNotes(user.id, 'double click'), 1);
  // A first request held halfway: its retry gets a 409, and the saved answer once it's done.
  let started, finish;
  const [running, gate] = [new Promise((r) => (started = r)), new Promise((r) => (finish = r))];
  const held = await startAs(t, { appStore: { ...store, create: async (fields) => { started(); await gate; return store.create(fields); } } });
  const retry = () => held.send('POST', '/notes', { title: 'slow' }, { 'Idempotency-Key': 'slow-1' });
  const first = retry();
  await running;
  const early = await retry();
  finish();
  assert.deepEqual([early.status, early.json.error?.code], [409, 'request_in_progress']);
  assert.equal((await first).status, 201);
  assert.equal((await retry()).headers.get('idempotent-replayed'), 'true');
  // The first try can fail, and release its key, between a retry's claim and its look at the saved row. That's a 409 too, not a crash.
  const gone = { connect: () => pool.connect(), query: async (sql, values) => (/^\s*select/i.test(sql) ? { rows: [], rowCount: 0 } : pool.query(sql, values)) };
  const { send: retryAsRowGoes } = await startAs(t, { user: held.user, idempotencyPool: gone });
  assert.ok([201, 409].includes((await retryAsRowGoes('POST', '/notes', { title: 'slow' }, { 'Idempotency-Key': 'slow-1' })).status));
});

test('a request that fails with a 500 releases its key, so a retry can succeed', TIMEOUT, async (t) => {
  let failNext = true;
  const flakyStore = { ...store, create: async (fields) => { if (failNext) { failNext = false; throw new Error('connection reset'); } return store.create(fields); } };
  const { user, send } = await startAs(t, { appStore: flakyStore });
  const key = { 'Idempotency-Key': 'retry-me' };
  const other = await startAs(t);
  await other.send('POST', '/notes', { title: 'eventually' }, key);
  assert.equal((await send('POST', '/notes', { title: 'eventually' }, key)).status, 500);
  const retry = await send('POST', '/notes', { title: 'eventually' }, key);
  assert.equal(retry.status, 201);
  assert.equal(retry.headers.get('idempotent-replayed'), null, 'the retry really ran');
  const saved = await pool.query('SELECT status FROM idempotency_keys WHERE owner_id = $1 AND key = $2', [user.id, 'retry-me']);
  assert.equal(saved.rows[0]?.status, 201, 'the successful retry saved its response under the key');
  assert.equal(await countNotes(user.id, 'eventually'), 1);
  assert.equal((await other.send('POST', '/notes', { title: 'eventually' }, key)).headers.get('idempotent-replayed'), 'true', "another user's key isn't released");
  // Postgres goes away once the key is claimed: the note fails, and so does releasing the key. The client still gets its 500, as JSON.
  const lostConnection = () => Promise.reject(new Error('Connection terminated unexpectedly'));
  let down = false;
  const lost = await startAs(t, { idempotencyPool: { connect: () => (down ? lostConnection() : pool.connect()), query: (...args) => (down ? lostConnection() : pool.query(...args)) }, appStore: { ...store, create: () => { down = true; return lostConnection(); } } });
  const failed = await lost.send('POST', '/notes', { title: 'lost' }, key);
  assert.deepEqual([failed.status, failed.json.error?.code], [500, 'internal']);
  // Or only the save fails, after the note was created. The client gets an answer, and a retry doesn't make a second note.
  let blips = 0;
  const unsaved = await startAs(t, { idempotencyPool: { connect: () => pool.connect(), query: (...args) => (blips-- > 0 ? lostConnection() : pool.query(...args)) }, appStore: { ...store, create: async (fields) => { const note = await store.create(fields); blips = 1; return note; } } });
  assert.ok([201, 500].includes((await unsaved.send('POST', '/notes', { title: 'unsaved' }, key)).status));
  assert.equal((await unsaved.send('POST', '/notes', { title: 'unsaved' }, key)).status, 409);
  assert.equal(await countNotes(unsaved.user.id, 'unsaved'), 1);
});

// Starts the real server.mjs on this file's database, and signs up or in as Ada. stop() is a deploy: SIGTERM, then wait.
async function startServerMjs(t, { grpcPort = false } = {}) {
  const free = async () => { const s = net.createServer().listen(0); await once(s, 'listening'); const { port } = s.address(); s.close(); await once(s, 'close'); return String(port); };
  const [PORT, GRPC_PORT] = [await free(), await free()];
  const { REDIS_URL, GRPC_PORT: _, ...env } = process.env;
  const child = spawn(process.execPath, ['server.mjs'], { env: { ...env, DATABASE_URL, PORT, SECURE_COOKIES: 'false', ...(grpcPort && { GRPC_PORT }) }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (output += d));
  const base = `http://localhost:${PORT}`;
  while (!(await fetch(`${base}/health`).catch(() => null))) {
    assert.equal(child.exitCode, null, `server.mjs exited:\n${output}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  const send = (path, body, headers) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const ada = { email: 'restart@example.com', password: 'correct horse battery staple' };
  let signedIn = await send('/auth/login', ada);
  if (signedIn.status !== 200) signedIn = await send('/auth/signup', ada);
  const Cookie = signedIn.headers.get('set-cookie').split(';')[0];
  const post = async (title, key) => { const res = await send('/notes', { title }, { Cookie, 'Idempotency-Key': key }); return { status: res.status, replayed: res.headers.get('idempotent-replayed'), text: await res.text() }; };
  const stop = async () => { child.kill('SIGTERM'); const [code] = child.exitCode === null ? await once(child, 'exit') : [child.exitCode]; assert.equal(code, 0, `SIGTERM ends it cleanly:\n${output}`); };
  const listOverGrpc = () => new Promise((resolve, reject) => {
    const client = new Notes(`127.0.0.1:${GRPC_PORT}`, grpc.credentials.createInsecure());
    const metadata = new grpc.Metadata();
    metadata.set('authorization', `Bearer ${Cookie.slice('sid='.length)}`);
    client.ListNotes({}, metadata, (err, reply) => { client.close(); err ? reject(err) : resolve(reply.notes.map((n) => n.title)); });
  });
  return { post, stop, listOverGrpc };
}

test('keys live in Postgres: after a restart, a retry still gets the first response', TIMEOUT, async (t) => {
  const before = await startServerMjs(t, { grpcPort: true });
  const first = await before.post('survives', 'restart-1');
  assert.equal(first.status, 201, first.text);
  assert.deepEqual(await before.listOverGrpc(), ['survives'], 'the same process answers gRPC on GRPC_PORT');
  await before.stop();
  const after = await startServerMjs(t);
  assert.deepEqual(await after.post('survives', 'restart-1'), { ...first, replayed: 'true' });
  // Keys last 24 hours: 23 hours later it's still a retry, and after 25 it's a new request.
  const age = (hours) => pool.query("UPDATE idempotency_keys SET created_at = now() - make_interval(hours => $1) WHERE key = 'restart-1'", [hours]);
  await age(23);
  assert.equal((await after.post('survives', 'restart-1')).replayed, 'true');
  await age(25);
  const again = await after.post('survives', 'restart-1');
  assert.deepEqual([again.status, again.replayed], [201, null], 'a key older than ttlHours is forgotten');
  assert.notEqual(again.text, first.text);
  await after.stop();
});
