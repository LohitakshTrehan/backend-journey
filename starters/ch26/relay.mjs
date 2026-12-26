// The polling relay (Chapter 26): it reads unpublished outbox rows, publishes them to the bus in id
// order, and marks them published. Run it as its own process next to the app:
//   DATABASE_URL=... REDIS_URL=... node relay.mjs
// or, in week 2, with KAFKA_BROKERS=localhost:9092 to publish to Kafka instead.
import { realpathSync } from 'node:fs';
import { toEvent } from './outbox.mjs';
import { servicePool } from './pools.mjs';

const RELAY_LOCK = 26_026; // an advisory lock id: one relay publishes at a time, so events keep their order
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createPollingRelay({ pool, bus, batchSize = 100, intervalMs = 100, log = console.log }) {
  // Publishes one batch and returns how many events it published: 0 when there was nothing to do,
  // or when another relay holds the lock. The batch is published before the rows are marked, in
  // one transaction: a crash in between publishes the batch again (at-least-once), never loses it.
  async function runOnce() {
    // TODO, all in one transaction on a client from pool.connect():
    // 1. BEGIN, then SELECT pg_try_advisory_xact_lock(RELAY_LOCK). If it returns false, another
    //    relay is at work: ROLLBACK and return 0. (The lock ends with the transaction.)
    // 2. Read up to batchSize rows WHERE published_at IS NULL, ORDER BY id.
    // 3. Publish them with bus.publish(rows.map(toEvent)), then set published_at = now() on them
    //    (WHERE id = ANY($1) takes an array), and COMMIT. Return how many you published.
    // On any error, ROLLBACK, ignoring an error from the ROLLBACK itself, and throw the first error.
    // Always release the client: with the error, client.release(err), when anything failed, so the
    // pool closes that connection instead of lending it out again.
    throw new Error('TODO: runOnce');
  }

  let running = false;
  let loop = null;
  // Polls until stop(): straight away while there's a backlog, every intervalMs when there isn't.
  function start() {
    running = true;
    loop = (async () => {
      while (running) {
        let published = 0;
        try {
          published = await runOnce();
        } catch (err) {
          log(`relay: ${err.message}`);
        }
        if (published < batchSize) await sleep(intervalMs);
      }
    })();
  }
  async function stop() {
    running = false;
    await loop;
  }
  return { runOnce, start, stop };
}

// Run directly: picks Kafka when KAFKA_BROKERS is set, Redis otherwise. With --cdc, it streams
// the outbox from the write-ahead log instead of polling (relay-cdc.mjs).
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) { // also through a symbolic link
  const { busFromEnv } = await import('./buses.mjs');
  const bus = await busFromEnv(process.env);
  // Ends the process within 10 s of a signal, even when Redis or Kafka hangs. An event whose publish
  // was cut short isn't marked or acknowledged, so the next start sends it.
  const endInTime = () => setTimeout(() => { console.error('shutdown timed out'); process.exit(1); }, 10_000).unref();
  if (process.argv.includes('--cdc')) {
    const { createCdcRelay } = await import('./relay-cdc.mjs');
    const relay = createCdcRelay({ connectionString: process.env.DATABASE_URL, bus });
    await relay.setup();
    await relay.start();
    // A relay that stopped on a failed publish exits, so a supervisor (Chapter 13) starts it again.
    const watch = setInterval(() => {
      if (relay.failure()) {
        console.error(`cdc relay failed: ${relay.failure().message}`);
        process.exit(1);
      }
    }, 1000);
    const shutdown = async () => { endInTime(); clearInterval(watch); await relay.stop(); await bus.close(); };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } else {
    const pool = servicePool(process.env.DATABASE_URL, { name: 'notes' });
    const relay = createPollingRelay({ pool, bus });
    relay.start();
    const shutdown = async () => { endInTime(); await relay.stop(); await pool.end(); await bus.close(); };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  }
}
