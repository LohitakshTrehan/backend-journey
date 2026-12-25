// Chapter 26, week 2: the bus on Kafka. These tests need a broker, from compose.kafka.yaml:
//   docker compose -f compose.kafka.yaml up -d
//   KAFKA_BROKERS=localhost:9092 node --test test/ch26-kafka.test.mjs
// Without KAFKA_BROKERS they're skipped, so npm test keeps working without Docker.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { Kafka, logLevel } from 'kafkajs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createKafkaBus } from '../bus-kafka.mjs';
import { applyEvent, historyOf, migrateHistory } from '../history/store.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

const BROKERS = process.env.KAFKA_BROKERS?.split(',');
const skip = BROKERS ? false : 'set KAFKA_BROKERS=localhost:9092 to run the Kafka tests (Chapter 26, Step 5)';
const ADA = TEST_USER;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = randomUUID().slice(0, 8); // each run uses its own topics and groups
const topics = [];
const open = []; // buses and subscriptions to close in after(), even when a test fails partway
let pool, historyPool;

before(async () => {
  if (skip) return;
  const url = await freshDatabase('ch26_kafka');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [ADA.id, ADA.email]);
  historyPool = new pg.Pool({ connectionString: await freshDatabase('ch26_kafka_history') });
  await migrateHistory(historyPool);
});
after(async () => {
  if (skip) return;
  setTimeout(() => {
    console.error('Ten seconds after the last test, something still holds this process open: a send that publish() did not wait for, or a timer that stop() left running.');
    process.exit(1);
  }, 10_000).unref();
  for (const close of open.reverse()) await close().catch(() => {});
  await pool.end();
  await historyPool.end();
  const admin = new Kafka({ clientId: 'ch26-test', brokers: BROKERS, logLevel: logLevel.NOTHING }).admin();
  await admin.connect();
  await admin.deleteTopics({ topics }).catch(() => {});
  await admin.disconnect();
});

async function newBus(options) {
  const topic = `ch26-${run}-${topics.length}`;
  topics.push(topic);
  const bus = createKafkaBus({ brokers: BROKERS, topic, log: () => {}, ...options });
  open.push(() => bus.close());
  await bus.setup();
  return bus;
}
// Runs fn with a KafkaJS admin client, to ask Kafka itself what it holds.
async function askKafka(fn) {
  const admin = new Kafka({ clientId: 'ch26-test', brokers: BROKERS, logLevel: logLevel.NOTHING }).admin();
  await admin.connect();
  try {
    return await fn(admin);
  } finally {
    await admin.disconnect();
  }
}
async function subscribe(bus, options) {
  const sub = await bus.subscribe(options);
  open.push(() => sub.stop());
  return sub;
}
async function until(check, what, ms = 20_000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}
const ev = (id, noteId) => ({ v: 1, id: String(id), type: 'note.updated', noteId, ownerId: ADA.id, at: new Date().toISOString(), note: null });

test('events keyed by note keep their order within each note', { skip, timeout: 60_000 }, async () => {
  const bus = await newBus();
  const notes = ['n-a', 'n-b', 'n-c', 'n-d'];
  const sent = Array.from({ length: 40 }, (_, i) => ev(i + 1, notes[i % notes.length]));
  await bus.publish(sent);
  const used = await askKafka(async (admin) => (await admin.fetchTopicOffsets(topics.at(-1))).filter((p) => p.high !== '0').length);
  assert.ok(used > 1, "one owner's four notes share out the partitions: the key is the note's id, not the owner's");
  const got = [];
  const sub = await subscribe(bus, { group: `g-${run}-order`, handler: async (e) => { got.push(e); } });
  try {
    await until(() => got.length >= sent.length, 'all 40 events');
  } finally {
    await sub.stop();
    await bus.close();
  }
  assert.equal(got.length, 40, 'each event once');
  for (const n of notes) {
    const ids = got.filter((e) => e.noteId === n).map((e) => Number(e.id));
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b), `note ${n}'s events arrive in the order they were sent`);
  }

  // What a relay finds after an outage: more events than Kafka takes in one batch, all of one note. The
  // body is Japanese, at 3 bytes a character: Kafka's limit counts bytes.
  const long = (length) => ({ ...ev(1, 'n-a'), note: { body: 'あ'.repeat(length) } });
  const full = await newBus();
  try {
    await full.publish(Array.from({ length: 100 }, () => long(5_000)));
    const stored = await askKafka(async (admin) => (await admin.fetchTopicOffsets(topics.at(-1))).reduce((n, p) => n + Number(p.high), 0));
    assert.equal(stored, 100, 'publish() returns once Kafka has every event');
    await assert.rejects(full.publish([long(1_000_000)]), /larger than the max message size/,
      'when Kafka refuses events, publish() must fail, or the relay marks them as published: await each send, and let its error through');
  } finally {
    await full.close();
  }
});

test('a handler that fails commits nothing, and its event comes back after a restart', { skip, timeout: 90_000 }, async () => {
  const bus = await newBus();
  await bus.publish([ev(1, 'x'), ev(2, 'x'), ev(3, 'x')]);
  const group = `g-${run}-retry`;
  const got = [];
  let sub = await subscribe(bus, { group, handler: async (e) => { if (e.id === '2') throw new Error('database is down'); got.push(e.id); } });
  try {
    await until(() => got.length >= 1, 'event 1');
    await sleep(1000); // time enough for 3, if the partition hadn't stopped at 2
  } finally {
    await sub.stop();
  }
  assert.deepEqual(got, ['1'], 'event 3 waits behind event 2, on the same partition');
  sub = await subscribe(bus, { group, handler: async (e) => { got.push(e.id); } });
  try {
    await until(() => got.length >= 3, 'events 2 and 3 again');
  } finally {
    await sub.stop();
    await bus.close();
  }
  assert.deepEqual(got, ['1', '2', '3'], 'after a restart, 2 and 3 come back, in order, and 1 does not');
  const [{ partitions }] = await askKafka((admin) => admin.fetchOffsets({ groupId: group, topics: [topics.at(-1)] }));
  assert.deepEqual(partitions.map((p) => p.offset).filter((offset) => offset !== '-1'), ['3'],
    'after offsets 0, 1 and 2, the committed offset is 3, the next one to read (adding 1 to a string gives 21)');

  // Without a restart, the consumer goes back to the event that failed after retryMs, and again if it fails again.
  const patient = await newBus({ retryMs: 1500 });
  await patient.publish([ev(1, 'x'), ev(2, 'x'), ev(3, 'x')]);
  const [tried, done] = [[], []];
  sub = await subscribe(patient, {
    group: `${group}-patient`,
    handler: async (e) => {
      tried.push(e.id);
      if (e.id === '2' && tried.length < 4) throw new Error('database is down');
      done.push(e.id);
    },
  });
  try {
    await until(() => done.length >= 3, 'event 2 tried again after retryMs, with no restart: does stuck hold its offset, stuck.set(partition, message.offset)?');
  } finally {
    await sub.stop();
    await patient.close();
  }
  assert.deepEqual(tried, ['1', '2', '2', '2', '3'], 'event 2 until it works, then 3 behind it');
});

test('end to end on Kafka: outbox, relay, topic, history service', { skip, timeout: 90_000 }, async () => {
  const bus = await newBus();
  const store = createPgStore(pool, { outbox: true });
  const relay = createPollingRelay({ pool, bus, log: () => {} });
  const note = await store.create({ title: 'Draft', body: '', tags: ['kafka'], ownerId: ADA.id });
  await store.update(note.id, { title: 'Final' }, { ownerId: ADA.id });
  assert.equal(await relay.runOnce(), 2);
  const sub = await subscribe(bus, { group: `g-${run}-history`, handler: (e) => applyEvent(historyPool, e) });
  try {
    await until(async () => (await historyOf(historyPool, note.id, ADA.id))?.length === 2, 'both versions in the history');
  } finally {
    await sub.stop();
    await bus.close();
  }
  assert.deepEqual((await historyOf(historyPool, note.id, ADA.id)).map((v) => v.title), ['Draft', 'Final']);
});
