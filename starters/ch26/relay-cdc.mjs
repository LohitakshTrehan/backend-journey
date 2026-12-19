// The change-data-capture relay (Chapter 26, week 2). Instead of asking the outbox table for new
// rows, it reads Postgres's write-ahead log through a logical replication slot, as Debezium does:
// Postgres pushes each committed insert to it, in commit order, moments after the commit.
// It needs wal_level = logical (Step 6 of the lab).
import pg from 'pg';
import { LogicalReplicationService, PgoutputPlugin } from 'pg-logical-replication';
import { toEvent } from './outbox.mjs';

export function createCdcRelay({ connectionString, bus, slot = 'notes_outbox', publication = 'notes_outbox', heartbeatMs = 10_000, log = console.log }) {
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
  let heartbeat = null; // the heartbeat's timer and connection, while the relay runs
  let heartbeats = 0; // how many heartbeats this relay has written

  // Streams the outbox from the slot until stop(). For each committed transaction, it publishes the
  // outbox rows the transaction inserted, then acknowledges the transaction's end, which tells
  // Postgres it may free the log up to there. If publishing fails, it acknowledges nothing and
  // stops: on the next start, Postgres sends that transaction again (at-least-once).
  async function start() {
    failed = null;
    // The last position acknowledged: the slot's own to begin with, then each published transaction's end.
    let acknowledged = await confirmedLsn();
    // timeoutSeconds: 0 turns off the library's own status timer, which would acknowledge the last
    // position it has *received*, before the bus has those events.
    service = new LogicalReplicationService({ connectionString }, { acknowledge: { auto: false, timeoutSeconds: 0 }, flowControl: { enabled: true } });
    const acknowledge = async (lsn) => {
      await service.acknowledge(lsn);
      acknowledged = lsn;
    };
    // messages: true asks pgoutput for logical messages too, which the heartbeat below writes.
    const plugin = new PgoutputPlugin({ protoVersion: 1, publicationNames: [publication], messages: true });
    let batch = []; // the current transaction's events
    service.on('data', async (lsn, message) => {
      if (failed) return;
      // TODO: message.tag is 'begin', 'relation', 'insert', 'message', 'commit' or another kind.
      // - 'begin': start an empty batch.
      // - 'insert' where message.relation.name is 'outbox': add toEvent(message.new) to the batch.
      // - 'commit': publish the batch (if it isn't empty), then acknowledge the transaction with
      //   await acknowledge(message.commitEndLsn), the helper above, even when there was nothing to
      //   publish: a heartbeat (below) is such a transaction. If either throws, acknowledge nothing:
      //   set `failed` to the error, log it, and call service.stop(), so Postgres sends this
      //   transaction again on the next start. Ignore every other tag.
      throw new Error('TODO: the CDC relay');
    });

    // Postgres asks for an answer now and then, and drops a reader that doesn't answer in time. The
    // answer is a position: the last one published, never one further on.
    service.on('heartbeat', (lsn, time, shouldRespond) => {
      if (shouldRespond && !failed) service.acknowledge(acknowledged).catch(() => {});
    });
    service.on('error', (err) => log(`cdc relay: ${err.message}`));
    const started = new Promise((resolve, reject) => {
      service.once('start', resolve);
      service.subscribe(plugin, slot).catch((err) => {
        failed ??= err;
        reject(err); // the slot is missing, or another reader holds it
      });
    });
    await started;

    // The slot moves only when the relay acknowledges a commit, and pgoutput sends only transactions
    // that insert into the outbox. While the outbox is quiet, the slot would hold every byte of log
    // the server writes, for other tables and other databases too. So every heartbeatMs, the relay
    // writes a logical message through the slot, as Debezium's heartbeat does. It arrives as 'begin',
    // 'message' and 'commit', with nothing to publish, and acknowledging its commit moves the slot.
    if (heartbeatMs > 0) {
      const beat = new pg.Pool({ connectionString, max: 1 });
      beat.on('error', (err) => log(`cdc relay heartbeat: ${err.message}`));
      const timer = setInterval(() => {
        if (failed) return;
        beat.query("SELECT pg_logical_emit_message(true, 'outbox.heartbeat', '')")
          .then(() => { heartbeats += 1; }, (err) => log(`cdc relay heartbeat: ${err.message}`));
      }, heartbeatMs);
      heartbeat = { beat, timer };
    }
  }

  // The position the slot has confirmed: where the next start reads from.
  async function confirmedLsn() {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      const { rows } = await client.query('SELECT confirmed_flush_lsn::text AS lsn FROM pg_replication_slots WHERE slot_name = $1', [slot]);
      if (!rows[0]?.lsn) throw new Error(`no replication slot ${slot}: call setup() first`);
      return rows[0].lsn;
    } finally {
      await client.end();
    }
  }

  async function stop() {
    if (heartbeat) {
      clearInterval(heartbeat.timer);
      await heartbeat.beat.end();
      heartbeat = null;
    }
    if (service) await service.stop();
    service = null;
  }

  // How far behind the slot is, in bytes of log the relay hasn't acknowledged. A stopped relay makes
  // this grow without bound. Postgres keeps log from the slot's restart_lsn, a little further back.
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

  return { setup, start, stop, retainedBytes, dropSlot, failure: () => failed, heartbeats: () => heartbeats };
}
