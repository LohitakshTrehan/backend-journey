// Compares the polling relay with the CDC relay (Chapter 26, Step 7): how long an event takes from
// its commit to the history service, and how often each relay asks Postgres for work while idle.
//   DATABASE_URL=postgres://localhost/notes HISTORY_DATABASE_URL=postgres://localhost/notes_history node compare.mjs
// It uses a Redis stream, or Kafka when KAFKA_BROKERS is set, and needs wal_level = logical.
// It writes 100 notes for a user named compare@example.com, and deletes them afterwards.
import pg from 'pg';
import { createPgStore } from './store-pg.mjs';
import { createPollingRelay } from './relay.mjs';
import { createCdcRelay } from './relay-cdc.mjs';
import { busFromEnv } from './buses.mjs';
import { applyEvent, migrateHistory } from './history/store.mjs';

const N = 100;
const GAP_MS = 20;
const IDLE_MS = 5000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const historyPool = new pg.Pool({ connectionString: process.env.HISTORY_DATABASE_URL });
await migrateHistory(historyPool);
const { rows: [user] } = await pool.query(
  "INSERT INTO users (email) VALUES ('compare@example.com') ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id");
const store = createPgStore(pool, { outbox: true });
const bus = await busFromEnv(process.env, { name: `compare-${Date.now()}` }); // its own stream or topic, deleted at the end
const applied = new Map(); // note id -> when the history service applied its event
const subscription = await bus.subscribe({
  group: 'compare',
  handler: async (event) => {
    await applyEvent(historyPool, event);
    if (event.type === 'note.created') applied.set(event.noteId, performance.now());
  },
});

async function measure(name, relay, queriesWhileIdle) {
  applied.clear();
  const committed = new Map();
  for (let i = 0; i < N; i++) {
    const note = await store.create({ title: `compare ${i}`, body: '', tags: ['compare'], ownerId: user.id });
    committed.set(note.id, performance.now());
    await sleep(GAP_MS);
  }
  const end = Date.now() + 30_000;
  while (applied.size < N && Date.now() < end) await sleep(10);
  if (applied.size < N) throw new Error(`${name}: only ${applied.size} of ${N} events arrived within 30 seconds`);
  const delays = [...committed].map(([id, t]) => applied.get(id) - t).sort((a, b) => a - b);
  const idle = await queriesWhileIdle();
  await relay.stop();
  return { relay: name, p50: `${pct(delays, 50).toFixed(1)} ms`, p99: `${pct(delays, 99).toFixed(1)} ms`, [`transactions in ${IDLE_MS / 1000} s idle`]: idle };
}

// The polling relay, with a pool that counts each transaction the relay starts.
let polls = 0;
const counting = { connect: () => { polls += 1; return pool.connect(); } };
const polling = createPollingRelay({ pool: counting, bus, intervalMs: 100, log: () => {} });
await pool.query('UPDATE outbox SET published_at = now() WHERE published_at IS NULL'); // start from a clean outbox
polling.start();
const results = [await measure('polling, every 100 ms', polling, async () => { const before = polls; await sleep(IDLE_MS); return polls - before; })];

const cdc = createCdcRelay({ connectionString: process.env.DATABASE_URL, bus, slot: 'compare_relay', log: () => {} });
await cdc.setup();
await cdc.start();
results.push(await measure('CDC', cdc, async () => { await sleep(IDLE_MS); return 0; }));
await cdc.dropSlot();

console.table(results);
await subscription.stop();
await bus.destroy();
await bus.close();
await pool.query("DELETE FROM notes WHERE owner_id = $1", [user.id]);
await pool.end();
await historyPool.end();
