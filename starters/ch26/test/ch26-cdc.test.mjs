// Chapter 26, week 2: the change-data-capture relay. These tests need Postgres with
// wal_level = logical (Step 6), so they run only with CDC_TESTS=1:
//   CDC_TESTS=1 node --test test/ch26-cdc.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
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
function newRelay(bus, options = {}) {
  const relay = createCdcRelay({ connectionString: url, bus, slot, heartbeatMs: 100, log: () => {}, ...options });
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
// The process id of the connection reading the slot.
const slotPid = async () => (await pool.query('SELECT active_pid FROM pg_replication_slots WHERE slot_name = $1', [slot])).rows[0]?.active_pid;

// A stand-in for the network between a relay and Postgres. hold() keeps what Postgres sends, and
// release() delivers it in two reads: everything before the last transaction's commit, then, once the
// relay has had time to handle that, the commit and whatever came after it at once, in one read, as a
// busy network often does.
async function heldNetwork(target) {
  const { host, port } = new pg.Client({ connectionString: target }); // where Postgres listens
  let held = null; // while holding: each relay connection's undelivered bytes
  const sockets = new Set();
  const server = net.createServer((relaySide) => {
    const pgSide = host.startsWith('/') ? net.connect(`${host}/.s.PGSQL.${port}`) : net.connect(port, host);
    for (const socket of [relaySide, pgSide]) {
      sockets.add(socket);
      socket.on('error', () => {}).on('close', () => { relaySide.destroy(); pgSide.destroy(); });
    }
    relaySide.on('data', (bytes) => pgSide.write(bytes));
    pgSide.on('data', (bytes) => {
      if (held) held.set(relaySide, Buffer.concat([held.get(relaySide) ?? Buffer.alloc(0), bytes]));
      else relaySide.write(bytes);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    // A connection string to Postgres through this network, with startup options such as '-c name=value'.
    url(options) {
      const through = new URL(target);
      through.hostname = '127.0.0.1';
      through.port = String(server.address().port);
      through.searchParams.delete('host');
      through.searchParams.set('options', options);
      return through.toString();
    },
    hold() { held = new Map(); },
    heard: (check) => [...(held?.values() ?? [])].some(check),
    async release() {
      for (const [socket, chunk] of held) {
        const at = lastCommitAt(chunk);
        if (at > 0) {
          socket.write(chunk.subarray(0, at));
          held.set(socket, chunk.subarray(at)); // still holding: what arrives meanwhile goes after it
        }
      }
      await sleep(200);
      const bytes = held;
      held = null;
      for (const [socket, chunk] of bytes) socket.write(chunk);
    },
    close() {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
// Where the last commit starts in bytes from Postgres, or -1: the offset of the last CopyData message
// ('d', then its length) whose XLogData ('w', then three 8-byte fields) holds a pgoutput commit ('C').
// It walks the messages one by one, so it finds nothing if the bytes don't start at a message.
function lastCommitAt(bytes) {
  let last = -1;
  for (let i = 0; i + 5 <= bytes.length; i += 1 + bytes.readInt32BE(i + 1)) {
    if (bytes.readInt32BE(i + 1) < 4) return -1;
    if (bytes[i] === 0x64 && bytes[i + 5] === 0x77 && bytes[i + 30] === 0x43) last = i;
  }
  return last;
}
// Whether bytes from Postgres hold a keepalive that asks for a reply: a CopyData message ('d', length
// 22) holding 'k', the server's position (8 bytes), its clock (8 bytes), and 1 for "reply now".
function asksForReply(bytes) {
  for (let i = bytes.indexOf(0x64); i >= 0 && i + 22 < bytes.length; i = bytes.indexOf(0x64, i + 1)) {
    if (bytes.readInt32BE(i + 1) === 22 && bytes[i + 5] === 0x6b && bytes[i + 22] === 1) return true;
  }
  return false;
}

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

    // One transaction can add several rows.
    bus.events.length = 0;
    const { rows: three } = await pool.query(`INSERT INTO outbox (note_id, owner_id, type, payload)
      SELECT gen_random_uuid(), $1, 'note.created', '{}' FROM generate_series(1, 3) RETURNING id`, [ADA.id]);
    await until(() => bus.events.length >= 3, 'all three rows of one transaction (add each insert to the batch)');
    assert.deepEqual(bus.events.map((e) => e.id), three.map((r) => String(r.id)), "a transaction's rows, in the order they were inserted");

    // One relay reads a slot at a time. A second one must fail to start, not wait in silence.
    const second = newRelay(memoryBus());
    await assert.rejects(Promise.race([second.start(), sleep(5000)]), /is active/, 'start() fails while another relay holds the slot');
    await second.stop();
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
  const lines = [];
  let relay = newRelay(bus, { log: (line) => lines.push(line) });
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
  assert.ok(lines.includes("cdc relay: the last heartbeat hasn't come back"), 'while the publish was stuck, no heartbeat came back, and the relay said so');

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
    assert.equal(bus.events.length, 2, 'once acknowledged, they are not sent a third time');
    // Postgres ends the relay's connection, as a restart does: the relay must say that it stopped.
    await pool.query('SELECT pg_terminate_backend(active_pid) FROM pg_replication_slots WHERE slot_name = $1', [slot]);
    await until(() => relay.failure() !== null, 'failure() to give the lost connection, so that relay.mjs can exit', 5_000);
  } finally {
    await relay.stop();
  }
});

test('an idle relay still moves its slot while only other tables are written, and its heartbeats come back', { skip, timeout: 30_000 }, async () => {
  const bus = memoryBus();
  let relay = newRelay(bus, { heartbeatMs: 0 }); // no heartbeats: only Postgres's keepalives say how far the log has got
  await relay.start();
  try {
    const start = await currentLsn();
    await until(() => confirmedPast(start), 'the slot to reach the end of the log, as it does when every commit is published and acknowledged', 5_000);
    bus.events.length = 0; // anything a failed earlier test left unacknowledged
    // Notes written without the outbox: log the slot must let go of, with nothing in it to publish.
    const plain = createPgStore(pool);
    for (let i = 0; i < 20; i++) await plain.create({ title: `quiet ${i}`, body: 'x'.repeat(1000), ownerId: ADA.id });
    const written = await currentLsn();
    await until(() => confirmedPast(written), 'the slot to move past writes to other tables, within 5 seconds: Postgres waits for that before it shuts down', 5_000);
    assert.deepEqual(bus.events, [], 'nothing to publish');
    await relay.stop();

    relay = newRelay(bus);
    await relay.start();
    await until(() => relay.heartbeats() >= 3, 'three heartbeats to come back through the slot', 5_000);
    assert.deepEqual(bus.events, [], 'a heartbeat publishes nothing');
  } finally {
    await relay.stop();
  }
});

// Postgres asks a reader for a reply once it hasn't heard from it for half of wal_sender_timeout (60 s
// by default), and drops a reader that stays silent for all of it. This test lowers it to 2 s. The relay
// reads nothing while it publishes (flow control), so a keepalive meets a write still waiting to be
// published only when both arrive in one read, which heldNetwork arranges.
const KEEPALIVE_TIMEOUT_MS = 2_000;

test('the relay answers keepalives in time, and only with a position it has published', { skip, timeout: 30_000 }, async () => {
  const bus = memoryBus();
  const store = createPgStore(pool, { outbox: true });
  const network = await heldNetwork(url);
  // No heartbeats, so only the relay's answers to Postgres's keepalives keep it connected while idle.
  const options = { connectionString: network.url(`-c wal_sender_timeout=${KEEPALIVE_TIMEOUT_MS}`), heartbeatMs: 0 };
  let relay = newRelay(bus, options);
  try {
    await relay.start();
    // Once the relay acknowledges a write, Postgres has just heard from it, so it asks again a second later.
    await store.create({ title: 'Before', body: '', ownerId: ADA.id });
    const first = await currentLsn();
    await until(() => confirmedPast(first), 'the relay to acknowledge the first write');
    bus.events.length = 0; // the first write, and anything a failed earlier test left
    // The network holds what Postgres sends: a write, then the question.
    network.hold();
    await store.create({ title: 'Held', body: '', ownerId: ADA.id });
    await until(() => network.heard(asksForReply), 'Postgres to ask the relay for a reply (is wal_sender_timeout lowered on its connection?)', KEEPALIVE_TIMEOUT_MS);
    // The write's commit and the question arrive in one read: the relay answers before it publishes
    // the write, and the publish fails.
    bus.failNext = 500;
    await network.release();
    await until(() => relay.failure() !== null, 'the relay to stop on the failed publish');
    await relay.stop();

    // Started again, the relay gets the failed write, then stays connected with nothing to acknowledge.
    relay = newRelay(bus, options);
    await relay.start();
    await until(() => bus.events.length >= 1, "the held write, sent again (if Postgres doesn't send it, the relay answered a keepalive with a position past a write it hadn't published)");
    assert.deepEqual(bus.events.map((e) => e.note.title), ['Held'], 'the failed write, sent again: nothing was lost');
    const pid = await slotPid();
    await sleep(KEEPALIVE_TIMEOUT_MS * 1.5);
    assert.equal(relay.failure()?.message ?? null, null,
      'Postgres dropped the idle relay: it must answer a keepalive that asks for a reply within wal_sender_timeout');
    assert.equal(await slotPid(), pid, 'the same connection still reads the slot');
  } finally {
    await relay.stop();
    await network.close();
  }
});
