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
    const client = await pool.connect();
    let failed;
    try {
      await client.query('BEGIN');
      const { rows: [{ locked }] } = await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [RELAY_LOCK]);
      if (!locked) {
        await client.query('ROLLBACK');
        return 0;
      }
      const { rows } = await client.query('SELECT * FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT $1', [batchSize]);
      if (rows.length > 0) {
        await bus.publish(rows.map(toEvent));
        await client.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1)', [rows.map((r) => r.id)]);
      }
      await client.query('COMMIT');
      return rows.length;
    } catch (err) {
      failed = err;
      await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
      throw err;
    } finally {
      client.release(failed); // with the error, the pool closes the connection instead of lending it out again
    }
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
