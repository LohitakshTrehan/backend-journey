// Compares the polling relay with the CDC relay (Chapter 26, Step 7): how long an event takes from
// its commit to the history service, and how many transactions each relay makes while idle.
//   DATABASE_URL=postgres://localhost/notes node compare.mjs
// It makes two databases of its own on DATABASE_URL's server, notes_compare and notes_compare_history,
// and drops them at the end, so your outbox, your history and any relay you have running are left
// alone. It uses a Redis stream, or Kafka when KAFKA_BROKERS is set, and needs wal_level = logical.
// Stopped with Ctrl-C, it still drops its databases, its slot and its stream or topic.
import pg from 'pg';
import { migrate } from './migrate.mjs';
import { servicePool } from './pools.mjs';
import { createPgStore } from './store-pg.mjs';
import { createPollingRelay } from './relay.mjs';
import { createCdcRelay } from './relay-cdc.mjs';
import { busFromEnv } from './buses.mjs';
import { applyEvent, migrateHistory } from './history/store.mjs';

const N = 100;
const GAP_MS = 20;
const IDLE_MS = 10_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (sorted) => sorted[Math.floor(sorted.length / 2)];
const urlFor = (name) => {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  return url.toString();
};

const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
let pool, historyPool, store, user, bus, subscription, polling, cdc;
const applied = new Map(); // note id -> when the history service applied its event

// Stops both relays and drops everything this script made. It runs once, at the end or on a signal.
const quietly = async (step) => { try { await step(); } catch {} };
let cleaning = null;
const cleanUp = () => (cleaning ??= (async () => {
  await quietly(() => polling?.stop());
  await quietly(() => cdc?.stop());
  await quietly(() => cdc?.dropSlot()); // a slot holds log until it's dropped (DROP DATABASE drops it too, unless it's in use)
  await quietly(() => subscription?.stop());
  await quietly(() => bus?.destroy());
  await quietly(() => bus?.close());
  await quietly(() => pool?.end());
  await quietly(() => historyPool?.end());
  for (const name of ['notes_compare', 'notes_compare_history']) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
})());
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => {
    console.error(`${signal}: dropping the compare databases, slot and stream`);
    cleanUp().finally(() => process.exit(code));
  });
}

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

try {
  for (const name of ['notes_compare', 'notes_compare_history']) {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  }
  await migrate(urlFor('notes_compare'), { log: () => {} });
  // servicePool, because the DROP DATABASE at the end can cut a connection that's still closing.
  pool = servicePool(urlFor('notes_compare'), { name: 'compare', log: () => {} });
  historyPool = servicePool(urlFor('notes_compare_history'), { name: 'compare history', log: () => {} });
  await migrateHistory(historyPool);
  ({ rows: [user] } = await pool.query("INSERT INTO users (email) VALUES ('compare@example.com') RETURNING id"));
  store = createPgStore(pool, { outbox: true });
  bus = await busFromEnv(process.env, { name: `compare-${Date.now()}` }); // its own stream or topic, deleted at the end
  subscription = await bus.subscribe({
    group: 'compare',
    handler: async (event) => {
      await applyEvent(historyPool, event);
      if (event.type === 'note.created') applied.set(event.noteId, performance.now());
    },
  });

  // The polling relay, with a pool that counts each transaction the relay starts.
  let polls = 0;
  const counting = { connect: () => { polls += 1; return pool.connect(); } };
  polling = createPollingRelay({ pool: counting, bus, intervalMs: 100, log: () => {} });
  polling.start();
  const results = [await measure('polling, every 100 ms', polling, async () => { const before = polls; await sleep(IDLE_MS); return polls - before; })];

  // The CDC relay asks for nothing: Postgres pushes each commit to it. Its only transactions are its
  // heartbeats, one every 10 seconds, which show that events could still come through.
  cdc = createCdcRelay({ connectionString: urlFor('notes_compare'), bus, slot: 'notes_compare', log: () => {} });
  await cdc.setup();
  await cdc.start();
  results.push(await measure('CDC', cdc, async () => { const before = cdc.heartbeats(); await sleep(IDLE_MS); return cdc.heartbeats() - before; }));
  console.table(results);
} finally {
  await cleanUp();
}
