// Compares the polling relay with the CDC relay (Chapter 26, Step 7): how long an event takes from
// its commit to the history service, and how often each relay asks Postgres for work while idle.
//   DATABASE_URL=postgres://localhost/notes node compare.mjs
// It makes two databases of its own on DATABASE_URL's server, notes_compare and notes_compare_history,
// and drops them at the end, so your outbox, your history and any relay you have running are left
// alone. It uses a Redis stream, or Kafka when KAFKA_BROKERS is set, and needs wal_level = logical.
import pg from 'pg';
import { migrate } from './migrate.mjs';
import { createPgStore } from './store-pg.mjs';
import { createPollingRelay } from './relay.mjs';
import { createCdcRelay } from './relay-cdc.mjs';
import { busFromEnv } from './buses.mjs';
import { applyEvent, migrateHistory } from './history/store.mjs';

const N = 100;
const GAP_MS = 20;
const IDLE_MS = 5000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (sorted) => sorted[Math.floor(sorted.length / 2)];
const urlFor = (name) => {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  return url.toString();
};

const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
for (const name of ['notes_compare', 'notes_compare_history']) {
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name}`);
}
await migrate(urlFor('notes_compare'), { log: () => {} });
const pool = new pg.Pool({ connectionString: urlFor('notes_compare') });
const historyPool = new pg.Pool({ connectionString: urlFor('notes_compare_history') });
await migrateHistory(historyPool);
const { rows: [user] } = await pool.query("INSERT INTO users (email) VALUES ('compare@example.com') RETURNING id");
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

async function measure(name, relay, whileIdle) {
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
  const idle = await whileIdle();
  await relay.stop();
  return { relay: name, median: `${median(delays).toFixed(1)} ms`, max: `${delays.at(-1).toFixed(1)} ms`, [`transactions in ${IDLE_MS / 1000} s idle`]: idle };
}

let cdc = null;
try {
  // The polling relay, with a pool that counts each transaction the relay starts.
  let polls = 0;
  const counting = { connect: () => { polls += 1; return pool.connect(); } };
  const polling = createPollingRelay({ pool: counting, bus, intervalMs: 100, log: () => {} });
  polling.start();
  const results = [await measure('polling, every 100 ms', polling, async () => { const before = polls; await sleep(IDLE_MS); return polls - before; })];

  // The CDC relay asks for nothing: Postgres pushes each commit to it.
  cdc = createCdcRelay({ connectionString: urlFor('notes_compare'), bus, slot: 'notes_compare', log: () => {} });
  await cdc.setup();
  await cdc.start();
  results.push(await measure('CDC', cdc, async () => { await sleep(IDLE_MS); return 'none: Postgres pushes'; }));
  console.table(results);
} finally {
  await cdc?.stop().catch(() => {});
  await cdc?.dropSlot().catch(() => {}); // a database with a slot can't be dropped
  await subscription.stop();
  await bus.destroy();
  await bus.close();
  await pool.end();
  await historyPool.end();
  for (const name of ['notes_compare', 'notes_compare_history']) await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.end();
}
