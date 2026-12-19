// Chapter 26, week 2: the change-data-capture relay. These tests need Postgres with
// wal_level = logical (Step 6), so they run only with CDC_TESTS=1:
//   CDC_TESTS=1 node --test test/ch26-cdc.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createCdcRelay } from '../relay-cdc.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

const skip = process.env.CDC_TESTS === '1' ? false : 'set CDC_TESTS=1 to run the CDC tests (Chapter 26, Step 6)';
const ADA = TEST_USER;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let url, pool, slot;
const relays = []; // every relay a test starts, stopped in after() even when the test fails
// A heartbeat every 100 ms, not every 10 s, so the tests see heartbeats arrive between writes.
function newRelay(bus) {
  const relay = createCdcRelay({ connectionString: url, bus, slot, heartbeatMs: 100, log: () => {} });
  relays.push(relay);
  return relay;
}

// A replication slot belongs to the whole Postgres server. Dropping a database drops its slots too,
// but Postgres refuses while a slot is in use. So end any reader an earlier run left on this file's
// slot, and drop the slot, before making the database; and drop it after the run, so it holds no log.
async function dropSlots(database) {
  const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test' });
  await admin.connect();
  try {
    await admin.query('SELECT pg_terminate_backend(active_pid) FROM pg_replication_slots WHERE database = $1 AND active', [database]);
    await sleep(200);
    await admin.query('SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE database = $1', [database]);
  } finally {
    await admin.end();
  }
}

before(async () => {
  if (skip) return;
  const base = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test');
  const database = `${decodeURIComponent(base.pathname.slice(1))}_ch26_cdc`;
  await dropSlots(database);
  url = await freshDatabase('ch26_cdc');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  const { rows: [{ level }] } = await pool.query("SELECT current_setting('wal_level') AS level");
  assert.equal(level, 'logical', 'wal_level must be logical: ALTER SYSTEM SET wal_level = logical, then restart Postgres');
  await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [ADA.id, ADA.email]);
  slot = database.replace(/[^a-z0-9_]/g, '_');
  await createCdcRelay({ connectionString: url, bus: memoryBus(), slot, log: () => {} }).setup(); // so each test can run alone
});
after(async () => {
  if (skip) return;
  for (const relay of relays) await relay.stop().catch(() => {});
  await pool.end();
  await dropSlots(new URL(url).pathname.slice(1));
});

function memoryBus() {
  const events = [];
  return {
    events,
    calls: 0, // how many times publish was called
    failNext: false, // true, or a number of ms to wait before failing, as a bus that times out does
    async publish(batch) {
      this.calls += 1;
      if (this.failNext) {
        const wait = this.failNext === true ? 0 : this.failNext;
        this.failNext = false;
        await sleep(wait);
        throw new Error('bus is down');
      }
      events.push(...batch);
    },
  };
}
async function until(check, what, ms = 10_000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}
const slotActive = async () => (await pool.query('SELECT active FROM pg_replication_slots WHERE slot_name = $1', [slot])).rows[0]?.active;
const confirmedLsn = async () => (await pool.query('SELECT confirmed_flush_lsn::text AS lsn FROM pg_replication_slots WHERE slot_name = $1', [slot])).rows[0]?.lsn;
// Where the log ends now, and whether the slot has confirmed a position at or past lsn.
const currentLsn = async () => (await pool.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
const confirmedPast = async (lsn) => (await pool.query(
  'SELECT confirmed_flush_lsn >= $1::pg_lsn AS past FROM pg_replication_slots WHERE slot_name = $2', [lsn, slot])).rows[0]?.past;

test('the CDC relay publishes each committed write, in commit order, without touching the table', { skip, timeout: 30_000 }, async () => {
  const bus = memoryBus();
  const relay = newRelay(bus);
  await relay.setup();
  await relay.start();
  try {
    const store = createPgStore(pool, { outbox: true });
    const note = await store.create({ title: 'One', body: '', tags: ['cdc'], ownerId: ADA.id });
    await store.update(note.id, { title: 'Two' }, { ownerId: ADA.id });
    await store.remove(note.id, { ownerId: ADA.id });
    await until(() => bus.events.length >= 3, 'three events');
    const rows = (await pool.query('SELECT id, published_at FROM outbox ORDER BY id')).rows;
    assert.deepEqual(bus.events.map((e) => e.type), ['note.created', 'note.updated', 'note.deleted']);
    assert.deepEqual(bus.events.map((e) => e.id), rows.map((r) => String(r.id)), 'event ids are the outbox ids');
    assert.equal(bus.events[0].note.title, 'One');
    assert.deepEqual(bus.events[0].note.tags, ['cdc']);
    assert.equal(bus.events[2].note, null);
    assert.equal(bus.events[0].v, 1);
    assert.ok(!Number.isNaN(Date.parse(bus.events[0].at)), 'at is a timestamp');
    assert.ok(rows.every((r) => r.published_at === null), 'the CDC relay never writes to the outbox');
  } finally {
    await relay.stop();
  }
});

test('a write that rolls back never reaches the bus', { skip, timeout: 30_000 }, async () => {
  const bus = memoryBus();
  const relay = newRelay(bus);
  await relay.start();
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("INSERT INTO outbox (note_id, owner_id, type, payload) VALUES (gen_random_uuid(), $1, 'note.created', '{}')", [ADA.id]);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const store = createPgStore(pool, { outbox: true });
    await store.create({ title: 'Kept', body: '', ownerId: ADA.id });
    await until(() => bus.events.length >= 1, 'the kept write');
    await sleep(200);
    assert.deepEqual(bus.events.map((e) => e.note.title), ['Kept'], 'only the committed write');
  } finally {
    await relay.stop();
  }
});

test('a transaction is acknowledged only once it is published, so a failure sends it again', { skip, timeout: 30_000 }, async () => {
  const bus = memoryBus();
  const store = createPgStore(pool, { outbox: true });
  let relay = newRelay(bus);
  await relay.start();
  // A slow failure: 1.5 s, longer than a status timer that acknowledges what has merely arrived would wait.
  bus.failNext = 1_500;
  let after;
  try {
    await store.create({ title: 'Retried', body: '', ownerId: ADA.id });
    await until(() => bus.calls >= 1, 'the relay to start publishing');
    // A second write commits while the first is still being published. Heartbeats commit in between
    // too. A relay that reads on and acknowledges them past the failed one loses the failed one.
    await store.create({ title: 'After', body: '', ownerId: ADA.id });
    after = await currentLsn();
    assert.equal(relay.failure(), null, 'the second write committed while the first publish was still running');
    await until(() => relay.failure() !== null, 'the relay to stop on the failure');
    await until(async () => !(await slotActive()), 'the failed relay to stop reading, and let go of the slot', 5_000);
  } finally {
    await relay.stop();
  }
  assert.deepEqual(bus.events.map((e) => e.note.title), [], 'nothing published after the failure: the relay stops at the failed transaction');

  // Had anything at or past the failed transaction been acknowledged, Postgres wouldn't send it again.
  relay = newRelay(bus);
  await relay.start();
  try {
    await until(() => bus.events.length >= 2, 'both events, sent again');
    assert.deepEqual(bus.events.map((e) => e.note.title), ['Retried', 'After'], 'both, in commit order: nothing past the failure was acknowledged');
    await until(() => confirmedPast(after), 'the acknowledgement of both');
  } finally {
    await relay.stop();
  }
  relay = newRelay(bus);
  await relay.start();
  try {
    await sleep(500);
  } finally {
    await relay.stop();
  }
  assert.equal(bus.events.length, 2, 'once acknowledged, they are not sent a third time');
});

test('an idle relay still moves its slot, with heartbeats, while only other tables are written', { skip, timeout: 30_000 }, async () => {
  const bus = memoryBus();
  const relay = newRelay(bus);
  await relay.start();
  try {
    const start = await currentLsn();
    await until(() => confirmedPast(start), 'the slot to reach the end of the log, as it does when every commit is acknowledged, heartbeats too', 5_000);
    bus.events.length = 0; // anything a failed earlier test left unacknowledged
    // Notes written without the outbox: log the slot must let go of, with nothing in it to publish.
    const plain = createPgStore(pool);
    for (let i = 0; i < 20; i++) await plain.create({ title: `quiet ${i}`, body: 'x'.repeat(1000), ownerId: ADA.id });
    const written = await currentLsn();
    await until(() => confirmedPast(written), 'the slot to move past writes to other tables, within 5 seconds', 5_000);
    assert.ok(relay.heartbeats() > 0, 'the relay wrote heartbeats');
    assert.deepEqual(bus.events, [], 'a heartbeat publishes nothing');
  } finally {
    await relay.stop();
  }
});
