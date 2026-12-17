// The change-data-capture relay (Chapter 26, week 2). Instead of asking the outbox table for new
// rows, it reads Postgres's write-ahead log through a logical replication slot, as Debezium does:
// Postgres pushes each committed insert to it, in commit order, moments after the commit.
// It needs wal_level = logical (Step 6 of the lab).
import pg from 'pg';
import { LogicalReplicationService, PgoutputPlugin } from 'pg-logical-replication';
import { toEvent } from './outbox.mjs';

export function createCdcRelay({ connectionString, bus, slot = 'notes_outbox', publication = 'notes_outbox', log = console.log }) {
  // Creates the publication (which tables the slot sends) and the slot (which remembers how far
  // this relay has read) if they're missing. The slot only sees changes made after it exists.
  async function setup() {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      const { rows: [{ level }] } = await client.query("SELECT current_setting('wal_level') AS level");
      if (level !== 'logical') throw new Error(`wal_level is ${level}: set it to logical and restart Postgres`);
      const pub = await client.query('SELECT 1 FROM pg_publication WHERE pubname = $1', [publication]);
      if (pub.rowCount === 0) await client.query(`CREATE PUBLICATION ${client.escapeIdentifier(publication)} FOR TABLE outbox WITH (publish = 'insert')`);
      const s = await client.query('SELECT 1 FROM pg_replication_slots WHERE slot_name = $1', [slot]);
      if (s.rowCount === 0) await client.query("SELECT pg_create_logical_replication_slot($1, 'pgoutput')", [slot]);
    } finally {
      await client.end();
    }
  }

  let service = null;
  let failed = null; // the error that stopped the relay, if one did

  // Streams the outbox from the slot until stop(). For each committed transaction, it publishes the
  // outbox rows the transaction inserted, then acknowledges the transaction's end, which tells
  // Postgres it may free the log up to there. If publishing fails, it acknowledges nothing and
  // stops: on the next start, Postgres sends that transaction again (at-least-once).
  async function start() {
    failed = null;
    service = new LogicalReplicationService({ connectionString }, { acknowledge: { auto: false, timeoutSeconds: 10 }, flowControl: { enabled: true } });
    const plugin = new PgoutputPlugin({ protoVersion: 1, publicationNames: [publication] });
    let batch = []; // the current transaction's events
    service.on('data', async (lsn, message) => {
      if (failed) return;
      // TODO: message.tag is 'begin', 'relation', 'insert', 'commit' or another kind.
      // - 'begin': start an empty batch.
      // - 'insert' where message.relation.name is 'outbox': add toEvent(message.new) to the batch.
      // - 'commit': publish the batch (if it isn't empty), then acknowledge the transaction with
      //   await service.acknowledge(message.commitEndLsn). If either throws, acknowledge nothing:
      //   set `failed` to the error, log it, and call service.stop(), so Postgres sends this
      //   transaction again on the next start. Ignore every other tag.
      throw new Error('TODO: the CDC relay');
    });

    service.on('error', (err) => log(`cdc relay: ${err.message}`));
    const started = new Promise((resolve) => service.once('start', resolve));
    service.subscribe(plugin, slot).catch((err) => { failed ??= err; });
    await started;
  }

  async function stop() {
    if (service) await service.stop();
    service = null;
  }

  // How many bytes of log Postgres is keeping for this slot: they can't be freed until the relay
  // acknowledges them. A stopped relay makes this grow without bound.
  async function retainedBytes() {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      const { rows } = await client.query(
        'SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)::bigint AS bytes FROM pg_replication_slots WHERE slot_name = $1', [slot]);
      return rows.length ? Number(rows[0].bytes) : null;
    } finally {
      await client.end();
    }
  }

  // Drops the slot, so Postgres stops keeping log for it. Do this when you retire a relay.
  async function dropSlot() {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      await client.query('SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE slot_name = $1', [slot]);
    } finally {
      await client.end();
    }
  }

  return { setup, start, stop, retainedBytes, dropSlot, failure: () => failed };
}
