import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { toEvent } from '../outbox.mjs';
import { createPollingRelay } from '../relay.mjs';
import { servicePool } from '../pools.mjs';
import { createRedisBus } from '../bus-redis.mjs';
import { busFromEnv } from '../buses.mjs';
import { applyEvent, historyOf, migrateHistory, tagCounts } from '../history/store.mjs';
import { createHistoryApp } from '../history/app.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';
import { testRedis } from './redis.mjs';

const ADA = TEST_USER;
const BOB = Object.freeze({ id: '00000000-0000-4000-8000-000000000002', email: 'bob@example.com' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Fails with a message after ms, so a call that waits forever doesn't hang the whole file.
const within = (ms, promise, what) => Promise.race([promise, sleep(ms).then(() => { throw new Error(`${what}: no answer within ${ms} ms`); })]);
let pool, historyPool, redis, prefix, cleanup;

before(async () => {
  ({ redis, prefix, cleanup } = await testRedis());
  const url = await freshDatabase('ch26');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  for (const user of [ADA, BOB]) await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  historyPool = new pg.Pool({ connectionString: await freshDatabase('ch26_history') });
  await migrateHistory(historyPool);
});
after(async () => {
  await cleanup();
  await pool.end();
  await historyPool.end();
});

// Each test starts with an empty outbox and an empty history.
async function reset() {
  await pool.query('TRUNCATE outbox, notes CASCADE');
  await historyPool.query('TRUNCATE note_versions, notes_current, tag_counts');
}
const outboxRows = async () => (await pool.query('SELECT * FROM outbox ORDER BY id')).rows;

// Runs fn on a connection of its own, outside the pool the relays use.
async function onOwnConnection(fn) {
  const probe = new pg.Client({ connectionString: pool.options.connectionString });
  await probe.connect();
  try {
    return await fn(probe);
  } finally {
    await probe.end();
  }
}
// Whether another connection could take the relay's lock now.
const relayLockFree = () => onOwnConnection(async (probe) => {
  await probe.query('BEGIN');
  const { rows: [{ locked }] } = await probe.query('SELECT pg_try_advisory_xact_lock(26026) AS locked');
  await probe.query('ROLLBACK');
  return locked;
});
// How many connections to this database sit inside a transaction, doing nothing.
const idleInTransaction = () => onOwnConnection(async (probe) => (await probe.query(
  "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND state LIKE 'idle in transaction%' AND pid <> pg_backend_pid()")).rows[0].n);

// A bus that keeps what it's given. failNext makes the next publish throw.
function memoryBus() {
  const events = [];
  return {
    events,
    failNext: false,
    async publish(batch) {
      if (this.failNext) { this.failNext = false; throw new Error('bus is down'); }
      events.push(...batch);
    },
  };
}

// Runs fn, and returns, for each client given back to pool meanwhile, whether it came back with an
// error: true for client.release(err), which makes the pool close that connection, false for release().
async function releasedWithError(pool, fn) {
  const released = [];
  const record = (err) => released.push(Boolean(err));
  pool.on('release', record);
  try {
    await fn();
  } finally {
    pool.off('release', record);
  }
  return released;
}

// A pool like the one given, except that its clients' ROLLBACK fails without reaching Postgres, as when
// the connection drops (Chapter 4's test has the same).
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

// Lines up two concurrent calls at one stage of applyEvent: each waits there for the other, for up
// to waitMs. Code that locks correctly never lets the second one reach the stage while the first
// is there, so the first goes on alone once waitMs has passed.
function pairUp(stage, waitMs = 300) {
  let arrived = 0;
  let release;
  const both = new Promise((r) => { release = r; });
  return async (s) => {
    if (s !== stage) return;
    arrived += 1;
    if (arrived === 2) release();
    await Promise.race([both, sleep(waitMs)]);
  };
}

const event = (id, type, noteId, tags, extra = {}) => ({
  v: 1, id: String(id), type, noteId, ownerId: ADA.id, at: new Date(Date.UTC(2027, 6, 1, 0, 0, id)).toISOString(),
  note: type === 'note.deleted' ? null : { id: noteId, title: `v${id}`, body: '', tags, ownerId: ADA.id },
  ...extra,
});

test('with the outbox on, each write adds one outbox row, with the note as it was written; without it, none', async () => {
  await reset();
  const store = createPgStore(pool, { outbox: true });
  const note = await store.create({ title: 'Plan', body: 'b', tags: ['work', 'ideas'], ownerId: ADA.id });
  const updated = await store.update(note.id, { tags: ['work'] }, { ownerId: ADA.id });
  assert.equal(await store.remove(note.id, { ownerId: ADA.id }), true);
  const rows = await outboxRows();
  assert.deepEqual(rows.map((r) => r.type), ['note.created', 'note.updated', 'note.deleted']);
  assert.ok(rows.every((r) => r.note_id === note.id && r.owner_id === ADA.id));
  assert.deepEqual(rows[0].payload, note, 'note.created carries the note the store returned');
  assert.deepEqual(rows[1].payload, updated, 'note.updated carries the note after the update');
  assert.equal(rows[2].payload, null, 'note.deleted carries no note');
  assert.ok(BigInt(rows[0].id) < BigInt(rows[1].id) && BigInt(rows[1].id) < BigInt(rows[2].id), 'ids grow in write order');

  // Without the option, the store writes no outbox rows, as before Chapter 26.
  const plain = createPgStore(pool);
  const quiet = await plain.create({ body: '', title: 'Quiet', tags: ['a'], ownerId: ADA.id });
  await plain.update(quiet.id, { title: 'Still quiet' }, { ownerId: ADA.id });
  await plain.remove(quiet.id, { ownerId: ADA.id });
  assert.equal((await outboxRows()).length, 3, 'still only the three rows from the store with the outbox on');

  // A delete for any owner, as an admin's would be: the event names the note's owner, from the row.
  const bobs = await store.create({ title: 'Bob\'s', body: '', ownerId: BOB.id });
  assert.equal(await store.remove(bobs.id, { allOwners: true }), true);
  const last = (await outboxRows()).at(-1);
  assert.deepEqual([last.type, last.note_id, last.owner_id], ['note.deleted', bobs.id, BOB.id],
    "a delete with { allOwners: true } records the owner the row had (RETURNING owner_id), not the caller's scope");
});

test('a write that fails or finds nothing adds no outbox row', async () => {
  await reset();
  const store = createPgStore(pool, { outbox: true });
  const note = await store.create({ body: '', title: 'Once', ownerId: ADA.id });
  await assert.rejects(store.create({ body: '', id: note.id, title: 'Twice', ownerId: ADA.id }), { code: 'already_exists' });
  assert.equal(await store.update(randomUUID(), { title: 'x' }, { ownerId: ADA.id }), null);
  assert.equal(await store.update(note.id, { title: 'x' }, { ownerId: BOB.id }), null, "Bob can't update Ada's note");
  assert.equal(await store.remove(randomUUID(), { ownerId: ADA.id }), false);
  assert.equal(await store.remove(note.id, { ownerId: BOB.id }), false);
  assert.deepEqual((await outboxRows()).map((r) => r.type), ['note.created'], 'only the one write that happened');

  // Writes refused at COMMIT, by a deferred trigger: each outbox row must go with its write, so it
  // can't be written on a connection of its own.
  const doomed = await store.create({ body: '', title: 'Refused at commit', ownerId: ADA.id }); // before the trigger exists
  await pool.query(`CREATE FUNCTION refuse_at_commit() RETURNS trigger LANGUAGE plpgsql AS
    'BEGIN IF (CASE WHEN TG_OP = ''DELETE'' THEN OLD.title ELSE NEW.title END) = ''Refused at commit'' THEN
       RAISE EXCEPTION ''refused at commit''; END IF; RETURN NULL; END'`);
  await pool.query(`CREATE CONSTRAINT TRIGGER refuse_at_commit AFTER INSERT OR UPDATE OR DELETE ON notes
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_at_commit()`);
  try {
    await assert.rejects(store.create({ body: '', title: 'Refused at commit', ownerId: ADA.id }), /refused at commit/);
    await assert.rejects(store.update(note.id, { title: 'Refused at commit' }, { ownerId: ADA.id }), /refused at commit/);
    await assert.rejects(store.remove(doomed.id, { ownerId: ADA.id }), /refused at commit/);
  } finally {
    await pool.query('DROP TRIGGER refuse_at_commit ON notes');
    await pool.query('DROP FUNCTION refuse_at_commit');
  }
  assert.deepEqual((await outboxRows()).map((r) => r.type), ['note.created', 'note.created'],
    'the refused create, update and delete left no outbox rows');
});

test('the relay publishes unpublished rows in id order, in batches, and each once', async () => {
  await reset();
  const store = createPgStore(pool, { outbox: true });
  const a = await store.create({ body: '', title: 'A', tags: ['x'], ownerId: ADA.id });
  await store.create({ body: '', title: 'B', ownerId: BOB.id });
  await store.update(a.id, { title: 'A2' }, { ownerId: ADA.id });
  const rows = await outboxRows();
  const bus = memoryBus();
  const relay = createPollingRelay({ pool, bus, batchSize: 2, log: () => {} });
  assert.equal(await relay.runOnce(), 2, 'a full batch of 2');
  assert.equal(await relay.runOnce(), 1, 'then the last one');
  assert.equal(await relay.runOnce(), 0, 'then nothing');
  assert.deepEqual(bus.events, rows.map(toEvent), 'every row once, in id order, as toEvent builds it');
  assert.equal(bus.events[0].id, String(rows[0].id));
  assert.equal(bus.events[0].v, 1);
  assert.ok((await outboxRows()).every((r) => r.published_at !== null), 'every row is marked published');

  // Rows stored in the opposite order to their ids: the relay must sort by id, not take them as stored.
  for (const id of [9_000_003, 9_000_002, 9_000_001]) {
    await pool.query("INSERT INTO outbox (id, note_id, owner_id, type, payload) VALUES ($1, gen_random_uuid(), $2, 'note.created', '{}')", [id, ADA.id]);
  }
  bus.events.length = 0;
  assert.equal(await relay.runOnce(), 2);
  assert.equal(await relay.runOnce(), 1);
  assert.deepEqual(bus.events.map((e) => e.id), ['9000001', '9000002', '9000003'], 'in id order');

  // A transaction that took a lower id commits while the relay is publishing: the relay must mark
  // only the rows it published, or that row is marked without ever being sent.
  let entered;
  const inPublish = new Promise((r) => { entered = r; });
  let release;
  const gate = new Promise((r) => { release = r; });
  const gatedBus = { events: [], async publish(batch) { entered(); await gate; this.events.push(...batch); } };
  const late = await pool.connect();
  try {
    await late.query('BEGIN');
    await late.query("INSERT INTO outbox (id, note_id, owner_id, type, payload) VALUES (9000010, gen_random_uuid(), $1, 'note.created', '{}')", [ADA.id]);
    await pool.query("INSERT INTO outbox (id, note_id, owner_id, type, payload) VALUES (9000011, gen_random_uuid(), $1, 'note.created', '{}')", [ADA.id]);
    const run = createPollingRelay({ pool, bus: gatedBus, log: () => {} }).runOnce();
    try {
      await within(2_000, inPublish, 'the relay to start publishing');
      await late.query('COMMIT'); // row 9000010 commits now, after the relay read the outbox
    } finally {
      release();
    }
    assert.equal(await run, 1);
  } finally {
    await late.query('ROLLBACK').catch(() => {});
    late.release();
  }
  assert.deepEqual(gatedBus.events.map((e) => e.id), ['9000011']);
  bus.events.length = 0;
  assert.equal(await relay.runOnce(), 1, 'the row that committed late is still unpublished: mark only the ids you published');
  assert.deepEqual(bus.events.map((e) => e.id), ['9000010']);
  assert.equal(await relayLockFree(), true, 'each run lets go of the relay lock when its transaction ends');
});

test('a failed publish marks nothing, and the next run publishes the same events', async () => {
  await reset();
  const store = createPgStore(pool, { outbox: true });
  await store.create({ body: '', title: 'One', ownerId: ADA.id });
  await store.create({ body: '', title: 'Two', ownerId: ADA.id });
  const bus = memoryBus();
  const relay = createPollingRelay({ pool, bus, log: () => {} });
  bus.failNext = true;
  const failed = await releasedWithError(pool, () => assert.rejects(relay.runOnce(), /bus is down/));
  assert.ok((await outboxRows()).every((r) => r.published_at === null), 'nothing marked after the failure');
  assert.equal(await relayLockFree(), true, 'the failed run rolled back, and let go of the relay lock');
  assert.deepEqual(failed, [true], 'the failed run gives its client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
  const worked = await releasedWithError(pool, async () => assert.equal(await relay.runOnce(), 2));
  assert.deepEqual(worked, [false], 'a run that worked gives its client back with no error, client.release(), so the pool can lend it out again');
  assert.deepEqual(bus.events.map((e) => e.note.title), ['One', 'Two']);

  // When the ROLLBACK fails too, as when the connection drops, the run still throws the publish's error.
  await store.create({ body: '', title: 'Three', ownerId: ADA.id });
  bus.failNext = true;
  const lost = createPollingRelay({ pool: rollbackFails(pool), bus, log: () => {} });
  const lostReleased = await releasedWithError(pool, () => assert.rejects(lost.runOnce(), /bus is down/, "when ROLLBACK fails too, throw the error that made you roll back, not ROLLBACK's"));
  assert.deepEqual(lostReleased, [true], 'when ROLLBACK fails too, still give the client back with the error: closing the connection ends its transaction');
  for (let i = 0; i < 100 && !(await relayLockFree()); i++) await sleep(20);
  assert.equal(await relayLockFree(), true, 'once the pool closed the connection, its transaction ended, and the relay lock with it');
  assert.equal((await outboxRows()).filter((r) => r.published_at === null).length, 1, 'the failed run marked nothing');
  assert.equal(await relay.runOnce(), 1, 'the next run publishes the event that failed');

  // Postgres ends the relay's connection while it waits for the bus, then again while it lies idle in the
  // pool. With servicePool, neither crashes the process: the first run fails, and the next one works.
  await store.create({ body: '', title: 'Four', ownerId: ADA.id });
  const lines = [];
  const own = servicePool(pool.options.connectionString, { name: 'relay', log: (line) => lines.push(line), application_name: 'ch26_dropped' });
  const drop = async () => {
    const before = lines.length;
    await onOwnConnection((probe) => probe.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'ch26_dropped'"));
    for (let i = 0; i < 100 && lines.length === before; i++) await sleep(20);
  };
  try {
    const dropped = createPollingRelay({ pool: own, bus: { publish: drop }, log: () => {} });
    await assert.rejects(dropped.runOnce(), 'the connection went away before the rows were marked');
    assert.equal((await outboxRows()).filter((r) => r.published_at === null).length, 1);
    const again = createPollingRelay({ pool: own, bus, log: () => {} });
    assert.equal(await again.runOnce(), 1, 'on a new connection, the next run publishes it');
    await drop();
    assert.equal(await again.runOnce(), 0, 'an idle connection lost: the pool opens another');
    assert.deepEqual(lines, Array(2).fill('relay database connection lost: terminating connection due to administrator command'), 'each lost connection logged once');
  } finally {
    await own.end();
  }
});

test('one relay publishes at a time, so two relays never send the same rows', { timeout: 10_000 }, async () => {
  await reset();
  const store = createPgStore(pool, { outbox: true });
  await store.create({ body: '', title: 'First', ownerId: ADA.id });
  await store.create({ body: '', title: 'Second', ownerId: ADA.id });
  let entered;
  const inPublish = new Promise((r) => { entered = r; });
  let release;
  const gate = new Promise((r) => { release = r; });
  const slowBus = { events: [], async publish(batch) { entered(); await gate; this.events.push(...batch); } };
  const fastBus = memoryBus();
  // Batches of one: the first relay holds the first row, and the second row is free to take. Only
  // the lock stops the second relay from publishing it before the first, out of order.
  const first = createPollingRelay({ pool, bus: slowBus, batchSize: 1, log: () => {} });
  const second = createPollingRelay({ pool, bus: fastBus, batchSize: 1, log: () => {} });
  const firstRun = first.runOnce();
  try {
    await inPublish; // the first relay has read its batch, and is publishing it
    assert.equal(await within(2_000, second.runOnce(), 'the second relay'), 0, 'the second relay publishes nothing while the first is at work: it tries the lock, never waits for it, and takes no other row');
  } finally {
    release(); // even when the check fails, so the first relay gives its connection back
  }
  assert.equal(await firstRun, 1);
  assert.equal(await idleInTransaction(), 0, 'a relay that finds the lock taken ends its transaction before it gives its connection back');
  assert.equal(await second.runOnce(), 1, 'then the second row');
  assert.equal(await second.runOnce(), 0, 'and nothing afterward: both rows are marked');
  assert.deepEqual(slowBus.events.map((e) => e.note.title), ['First']);
  assert.deepEqual(fastBus.events.map((e) => e.note.title), ['Second']);
});

test('applyEvent keeps every version, and tag counts for the live notes', async () => {
  await reset();
  const n1 = randomUUID();
  const n2 = randomUUID();
  assert.equal(await applyEvent(historyPool, event(1, 'note.created', n1, ['work', 'ideas'])), 'applied');
  assert.equal(await applyEvent(historyPool, event(2, 'note.created', n2, ['work'])), 'applied');
  assert.equal(await applyEvent(historyPool, event(3, 'note.updated', n1, ['work', 'home'])), 'applied');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'work', count: 2 }, { tag: 'home', count: 1 }]);
  assert.equal(await applyEvent(historyPool, event(4, 'note.deleted', n1)), 'applied');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'work', count: 1 }]);
  const versions = await historyOf(historyPool, n1, ADA.id);
  assert.deepEqual(versions.map((v) => [v.eventId, v.type, v.title]), [['1', 'note.created', 'v1'], ['3', 'note.updated', 'v3'], ['4', 'note.deleted', null]]);
  assert.deepEqual(versions[1].tags, ['work', 'home']);
  assert.equal(await historyOf(historyPool, n1, BOB.id), null, "Bob can't read the history of Ada's note");
});

test('applyEvent applies each event once, however often it arrives', async () => {
  await reset();
  const n = randomUUID();
  const e = event(10, 'note.created', n, ['a', 'b']);
  const worked = await releasedWithError(historyPool, async () => assert.equal(await applyEvent(historyPool, e), 'applied'));
  assert.deepEqual(worked, [false], 'an event that applied gives its client back with no error, client.release(), so the pool can lend it out again');
  assert.equal(await applyEvent(historyPool, e), 'duplicate');
  assert.equal(await applyEvent(historyPool, { ...e }), 'duplicate');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'a', count: 1 }, { tag: 'b', count: 1 }]);
  assert.equal((await historyOf(historyPool, n, ADA.id)).length, 1);

  // A failure partway through rolls the whole event back, the version included, so a retry applies it.
  const m = randomUUID();
  const fails = async (stage) => { if (stage === 'read') throw new Error('crashed after the version'); };
  const failed = await releasedWithError(historyPool, () => assert.rejects(applyEvent(historyPool, event(20, 'note.created', m, ['c']), { hook: fails }), /crashed/));
  assert.deepEqual(failed, [true], 'a failed event gives its client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
  const lostReleased = await releasedWithError(historyPool, () => assert.rejects(applyEvent(rollbackFails(historyPool), event(20, 'note.created', m, ['c']), { hook: fails }), /crashed/,
    "when ROLLBACK fails too, as when the connection drops, throw the error that made you roll back, not ROLLBACK's"));
  assert.deepEqual(lostReleased, [true], 'when ROLLBACK fails too, still give the client back with the error');
  assert.equal(await applyEvent(historyPool, event(20, 'note.created', m, ['c'])), 'applied', 'the retry is not taken for a duplicate');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'a', count: 1 }, { tag: 'b', count: 1 }, { tag: 'c', count: 1 }]);
});

test('an older event that arrives late joins the history, but leaves the newer state alone', async () => {
  await reset();
  const n = randomUUID();
  // Ids that gain a digit: 11 is newer than 9 and 10, which a comparison of strings gets wrong.
  assert.equal(await applyEvent(historyPool, event(9, 'note.created', n, ['a'])), 'applied');
  assert.equal(await applyEvent(historyPool, event(11, 'note.updated', n, ['c'])), 'applied');
  assert.equal(await applyEvent(historyPool, event(10, 'note.updated', n, ['b'])), 'stale', 'event 10 arrives after event 11');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'c', count: 1 }]);
  assert.deepEqual((await historyOf(historyPool, n, ADA.id)).map((v) => v.eventId), ['9', '10', '11'], 'the history is in event order');
  assert.equal(await applyEvent(historyPool, event(12, 'note.deleted', n)), 'applied');
  assert.equal(await applyEvent(historyPool, event(10, 'note.updated', n, ['b'])), 'duplicate');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [], 'a deleted note counts no tags');

  // Ids past 2^53, where a JavaScript number can't tell 9007199254740993 from 9007199254740992.
  const m = randomUUID();
  const big = (id, tags) => ({ ...event(1, 'note.updated', m, tags), id });
  assert.equal(await applyEvent(historyPool, big('9007199254740993', ['newer'])), 'applied');
  assert.equal(await applyEvent(historyPool, big('9007199254740992', ['older'])), 'stale', 'ids compared as BigInt, not as numbers');
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'newer', count: 1 }]);
});

test('two copies of one event applied at the same moment apply once', { timeout: 10_000 }, async () => {
  await reset();
  const n = randomUUID();
  const e = event(5, 'note.created', n, ['x']);
  const hook = pairUp('versioned');
  const results = await Promise.all([applyEvent(historyPool, e, { hook }), applyEvent(historyPool, e, { hook })]);
  assert.deepEqual(results.sort(), ['applied', 'duplicate']);
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'x', count: 1 }]);
});

test('two events for one note applied at the same moment leave the right tag counts', { timeout: 10_000 }, async () => {
  await reset();
  // A note the history hasn't seen yet: its row must exist, locked, before either event reads it.
  const fresh = randomUUID();
  const together = pairUp('read');
  const both = await Promise.all([
    applyEvent(historyPool, event(1, 'note.created', fresh, ['a']), { hook: together }),
    applyEvent(historyPool, event(2, 'note.updated', fresh, ['a', 'c']), { hook: together }),
  ]);
  assert.ok(both.every((r) => r === 'applied' || r === 'stale'), `got ${both}`);
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'a', count: 1 }, { tag: 'c', count: 1 }],
    'a new note ends with event 2\'s tags, counted once each: insert its row first, then lock it');

  await reset();
  const n = randomUUID();
  await applyEvent(historyPool, event(1, 'note.created', n, ['a']));
  const hook = pairUp('read');
  const results = await Promise.all([
    applyEvent(historyPool, event(2, 'note.updated', n, ['a', 'b']), { hook }),
    applyEvent(historyPool, event(3, 'note.updated', n, ['a', 'c']), { hook }),
  ]);
  assert.ok(results.every((r) => r === 'applied' || r === 'stale'), `got ${results}`);
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'a', count: 1 }, { tag: 'c', count: 1 }],
    "the note ends with event 3's tags, counted once each");

  // Two notes of one owner swap tags at the same moment: each event changes the counts of both tags,
  // and must lock them in the same order as the other, or the two deadlock.
  await reset();
  const [x, y] = [randomUUID(), randomUUID()];
  await applyEvent(historyPool, event(4, 'note.created', x, ['a']));
  await applyEvent(historyPool, event(5, 'note.created', y, ['b']));
  const swap = pairUp('read');
  const swapped = await Promise.all([
    applyEvent(historyPool, event(6, 'note.updated', x, ['b']), { hook: swap }),
    applyEvent(historyPool, event(7, 'note.updated', y, ['a']), { hook: swap }),
  ]);
  assert.deepEqual(swapped, ['applied', 'applied']);
  assert.deepEqual(await tagCounts(historyPool, ADA.id), [{ tag: 'a', count: 1 }, { tag: 'b', count: 1 }]);
});

test('an event with a field this version doesn\'t know still applies; an unknown type is ignored', async () => {
  await reset();
  const n = randomUUID();
  assert.equal(await applyEvent(historyPool, event(1, 'note.created', n, ['a'], { color: 'blue', note: { id: n, title: 'v1', body: '', tags: ['a'], pinned: true } })), 'applied');
  assert.equal(await applyEvent(historyPool, event(2, 'note.archived', n, ['a'])), 'ignored');
  assert.deepEqual((await historyOf(historyPool, n, ADA.id)).map((v) => v.type), ['note.created']);
});

// A way to Redis that the test can cut: cut() ends every connection made through it, as a Redis restart does.
async function cuttableRedis() {
  const url = new URL(process.env.TEST_REDIS_URL ?? 'redis://localhost:6379');
  const target = { host: url.hostname, port: Number(url.port || 6379) };
  const sockets = new Set();
  const proxy = net.createServer((client) => {
    const server = net.connect(target);
    for (const [from, to] of [[client, server], [server, client]]) {
      sockets.add(from);
      from.pipe(to);
      from.on('error', () => {});
      from.on('close', () => { sockets.delete(from); to.destroy(); });
    }
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const cut = () => { for (const s of sockets) s.destroy(); };
  url.hostname = '127.0.0.1';
  url.port = String(proxy.address().port);
  return { url: url.toString(), cut, close: () => { proxy.close(); cut(); } };
}

test('end to end on a Redis stream: outbox, relay, bus, history service', { timeout: 20_000 }, async () => {
  await reset();
  const store = createPgStore(pool, { outbox: true });
  const bus = createRedisBus({ redis, stream: `${prefix}notes.events`, log: () => {} });
  const relay = createPollingRelay({ pool, bus, log: () => {} });
  const note = await store.create({ body: '', title: 'Trip', tags: ['travel'], ownerId: ADA.id });
  await store.update(note.id, { title: 'Trip to Pune', tags: ['travel', 'family'] }, { ownerId: ADA.id });
  const other = await store.create({ body: '', title: 'Bob\'s', tags: ['travel'], ownerId: BOB.id });
  assert.equal(await relay.runOnce(), 3);

  // The first consumer fails on the update, so it stays pending in the stream.
  const seen = [];
  let failed = false;
  let sub = await bus.subscribe({
    group: 'history',
    handler: async (e) => {
      if (e.type === 'note.updated' && !failed) { failed = true; throw new Error('database is down'); }
      seen.push(e.id);
      await applyEvent(historyPool, e);
    },
  });
  while (seen.length < 2) await sleep(20);
  await sub.stop();
  assert.equal((await historyOf(historyPool, note.id, ADA.id)).length, 1, 'the update is still missing');

  // A restarted consumer reads its pending event first.
  sub = await bus.subscribe({ group: 'history', handler: (e) => applyEvent(historyPool, e) });
  while ((await historyOf(historyPool, note.id, ADA.id)).length < 2) await sleep(20);
  await sub.stop();

  const server = createHistoryApp({ pool: historyPool }).listen(0);
  await once(server, 'listening');
  const base = `http://localhost:${server.address().port}`;
  try {
    const res = await fetch(`${base}/notes/${note.id}/history`, { headers: { 'x-user-id': ADA.id } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.versions.map((v) => v.title), ['Trip', 'Trip to Pune']);
    assert.equal((await fetch(`${base}/notes/${note.id}/history`, { headers: { 'x-user-id': BOB.id } })).status, 404);
    assert.equal((await fetch(`${base}/notes/${note.id}/history`)).status, 401);
    const tags = await (await fetch(`${base}/tags`, { headers: { 'x-user-id': ADA.id } })).json();
    assert.deepEqual(tags.tags, [{ tag: 'family', count: 1 }, { tag: 'travel', count: 1 }]);
    assert.ok(await historyOf(historyPool, other.id, BOB.id));
  } finally {
    server.close();
  }

  // Without a restart, an event that failed comes back after retryMs, and again if it fails again.
  const patient = createRedisBus({ redis, stream: `${prefix}retry.events`, retryMs: 200, log: () => {} });
  const tried = [];
  sub = await patient.subscribe({
    group: 'history',
    handler: async (e) => {
      tried.push({ id: e.id, at: Date.now() });
      if (e.id === '2' && tried.length < 5) throw new Error('database is down');
    },
  });
  try {
    await patient.publish([{ id: '1' }, { id: '2' }, { id: '3' }]);
    for (let i = 0; i < 250 && tried.length < 5; i++) await sleep(20);
    await sleep(300); // time enough for one try too many
  } finally {
    await sub.stop();
  }
  assert.deepEqual(tried.map((t) => t.id), ['1', '2', '3', '2', '2'], 'event 2 comes back until it works, and holds nothing else up');
  assert.ok(tried[3].at - tried[1].at >= 190 && tried[4].at - tried[3].at >= 190, 'it waits retryMs before each try');

  // A service outlives its connections to Redis. They go while event 2 is being handled, before its ack.
  const link = await cuttableRedis();
  const lines = [];
  const service = await busFromEnv({ REDIS_URL: link.url }, { name: `${prefix}cut.events`, log: (line) => lines.push(line) });
  const got = [];
  const times = (id) => got.filter((g) => g === id).length;
  const arrives = async (id, n, why) => {
    for (let i = 0; i < 250 && times(id) < n; i++) await sleep(20);
    assert.ok(times(id) >= n, `${why}\n${lines.join('\n')}`);
  };
  sub = await service.subscribe({ group: 'history', handler: async (e) => { got.push(e.id); if (e.id === '2' && times('2') === 1) link.cut(); } });
  try {
    await service.publish([{ id: '1' }, { id: '2' }]);
    await arrives('2', 2, "event 2's ack never reached Redis, so it comes back once the consumer reconnects");
    await redis.del(`${prefix}cut.events`); // the stream and its group go, as when Redis restarts without persistence
    await service.publish([{ id: '3' }]);
    await arrives('3', 1, 'the consumer makes its group again, and reads on');
    link.close(); // now Redis is down, and stays down
    await sleep(100);
    await assert.rejects(within(2000, service.publish([{ id: '4' }]), 'publish'), (err) => !/no answer/.test(err.message), 'while Redis is down, a publish fails at once instead of waiting');
  } finally {
    link.close();
    await within(3000, Promise.all([sub.stop(), service.close()]), 'stopping while Redis is down');
  }
  assert.ok(lines.some((line) => line.startsWith('redis: ')), 'each lost connection is logged');
  assert.ok(lines.some((line) => line.startsWith('reading ')), 'and each read that failed');
});
