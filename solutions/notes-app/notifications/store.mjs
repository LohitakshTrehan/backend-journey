// The notifications service's store (Chapter 32): watches, preferences and deliveries, in the
// service's own database. It never reads the notes app's database: it knows notes only from events.
import { readFile } from 'node:fs/promises';

// Creates the tables, if they're missing. Two copies of the service starting at once would both
// try, and CREATE TABLE IF NOT EXISTS isn't safe against itself, so each takes the same lock first.
export async function migrateNotifications(pool) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(32032); ${schema}; COMMIT;`);
}

function toDelivery(row) {
  return {
    eventId: row.event_id,
    userId: row.user_id,
    channel: row.channel,
    recipient: row.recipient,
    title: row.title,
    body: row.body,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    providerId: row.provider_id,
    sentAt: row.sent_at,
    generation: row.generation,
  };
}

// The column of preferences that holds each channel's address.
const ADDRESS = { email: 'email', sms: 'phone', push: 'push_token' };

export function createNotificationStore(pool) {
  return {
    async setWatch(userId, tag, channels) {
      await pool.query(
        `INSERT INTO watches (user_id, tag, channels) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, tag) DO UPDATE SET channels = EXCLUDED.channels`,
        [userId, tag, channels],
      );
    },

    async removeWatch(userId, tag) {
      const { rowCount } = await pool.query('DELETE FROM watches WHERE user_id = $1 AND tag = $2', [userId, tag]);
      return rowCount === 1;
    },

    async watchesOf(userId) {
      const { rows } = await pool.query('SELECT tag, channels FROM watches WHERE user_id = $1 ORDER BY tag', [userId]);
      return rows;
    },

    // The user's watches on any of these tags: [{ tag, channels }].
    async watchesFor(userId, tags) {
      const { rows } = await pool.query(
        'SELECT tag, channels FROM watches WHERE user_id = $1 AND tag = ANY($2::text[]) ORDER BY tag',
        [userId, tags],
      );
      return rows;
    },

    async setPreferences(userId, { email = null, phone = null, pushToken = null, channels = ['email', 'sms', 'push'], quiet = null }) {
      await pool.query(
        `INSERT INTO preferences (user_id, email, phone, push_token, channels, quiet_start, quiet_end, time_zone)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, phone = EXCLUDED.phone,
           push_token = EXCLUDED.push_token, channels = EXCLUDED.channels, quiet_start = EXCLUDED.quiet_start,
           quiet_end = EXCLUDED.quiet_end, time_zone = EXCLUDED.time_zone`,
        [userId, email, phone, pushToken, channels, quiet?.start ?? null, quiet?.end ?? null, quiet?.timeZone ?? 'UTC'],
      );
    },

    // { email, phone, pushToken, channels, quiet: { start, end, timeZone } or null }, or null.
    async preferencesOf(userId) {
      const { rows } = await pool.query('SELECT * FROM preferences WHERE user_id = $1', [userId]);
      if (!rows.length) return null;
      const r = rows[0];
      const quiet = r.quiet_start === null || r.quiet_end === null ? null : { start: r.quiet_start, end: r.quiet_end, timeZone: r.time_zone };
      return { email: r.email, phone: r.phone, pushToken: r.push_token, channels: r.channels, quiet };
    },

    // Records what an event says about its note, and returns the note's { title, tags } to match
    // watches against: as the event left it, or for a delete, as it was before. An event older than
    // one already seen changes nothing here, but is still matched on its own tags.
    async rememberNote(event) {
      const eventId = BigInt(event.id);
      if (event.type === 'note.deleted') {
        const { rows } = await pool.query('SELECT title, tags FROM known_notes WHERE note_id = $1', [event.noteId]);
        return rows[0] ?? { title: '', tags: [] };
      }
      if (event.type !== 'note.created' && event.type !== 'note.updated') return { title: '', tags: [] };
      const note = { title: event.note.title, tags: [...new Set(event.note.tags ?? [])] };
      await pool.query(
        `INSERT INTO known_notes (note_id, title, tags, last_event_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (note_id) DO UPDATE SET title = EXCLUDED.title, tags = EXCLUDED.tags, last_event_id = EXCLUDED.last_event_id
         WHERE known_notes.last_event_id < EXCLUDED.last_event_id`,
        [event.noteId, note.title, note.tags, eventId],
      );
      return note;
    },

    // Adds a delivery to send at notBefore or later. Returns false if this event already has one
    // for this user and channel: the primary key makes a repeat insert nothing.
    async addDelivery({ eventId, userId, channel, recipient, title, body, notBefore }) {
      const { rowCount } = await pool.query(
        `INSERT INTO deliveries (event_id, user_id, channel, recipient, title, body, next_attempt_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
        [eventId, userId, channel, recipient, title, body, notBefore],
      );
      return rowCount === 1;
    },

    // Leases up to limit pending deliveries that are due at `now`: each is skipped by every other
    // dispatcher until leaseMs from now. A dispatcher that dies mid-send loses its lease, and
    // another tries again then.
    async claimDue(now, { limit = 50, leaseMs = 30_000 } = {}) {
      const { rows } = await pool.query(
        `UPDATE deliveries SET leased_until = $1::timestamptz + make_interval(secs => $3::float8 / 1000)
         WHERE (event_id, user_id, channel) IN (
           SELECT event_id, user_id, channel FROM deliveries
           WHERE status = 'pending' AND next_attempt_at <= $1 AND (leased_until IS NULL OR leased_until <= $1)
           ORDER BY next_attempt_at LIMIT $2 FOR UPDATE SKIP LOCKED)
         RETURNING *`,
        [now, limit, leaseMs],
      );
      return rows.map(toDelivery);
    },

    // What a dispatcher records about a leased delivery counts only while the row is as it was when it was
    // leased. A dispatcher can freeze past its lease (a paused machine, say) while another sends the same
    // delivery: what it records when it wakes must not turn that one's 'sent' into 'dead', or a redrive
    // would send the message twice. So each UPDATE below names the row's generation and state, and one
    // that comes too late changes nothing. A late success still counts, unless the row is sent already:
    // the message did go out.
    async markSent(d, { attempts, providerId, at }) {
      await pool.query(
        `UPDATE deliveries SET status = 'sent', attempts = $4, provider_id = $5, sent_at = $6, leased_until = NULL, last_error = NULL
         WHERE event_id = $1 AND user_id = $2 AND channel = $3 AND generation = $7 AND status <> 'sent'`,
        [d.eventId, d.userId, d.channel, attempts, providerId, at, d.generation],
      );
    },

    // Cancels a leased delivery for good, with the reason: the user has turned its channel off, or
    // removed its address, since it was made. Not a failure, so not a dead letter: nobody need fix it.
    async cancel(d, reason) {
      await pool.query(
        `UPDATE deliveries SET status = 'cancelled', last_error = $4, leased_until = NULL
         WHERE event_id = $1 AND user_id = $2 AND channel = $3 AND generation = $5 AND status = 'pending'`,
        [d.eventId, d.userId, d.channel, reason, d.generation],
      );
    },

    // Points a leased delivery at the user's new address, as a new generation, and returns it, or null if
    // another dispatcher has dealt with it since. The
    // idempotency key changes with the generation: under the old key, a provider would answer with
    // the message it sent to the old address, and send nothing to the new one.
    async readdress(d, recipient) {
      const { rows } = await pool.query(
        `UPDATE deliveries SET recipient = $4, generation = generation + 1
         WHERE event_id = $1 AND user_id = $2 AND channel = $3 AND generation = $5 AND status = 'pending' RETURNING *`,
        [d.eventId, d.userId, d.channel, recipient, d.generation],
      );
      return rows.length ? toDelivery(rows[0]) : null;
    },

    // Puts a leased delivery back, due at `at`, without spending an attempt: for quiet hours.
    async postpone(d, at) {
      await pool.query(
        `UPDATE deliveries SET next_attempt_at = $4, leased_until = NULL
         WHERE event_id = $1 AND user_id = $2 AND channel = $3 AND generation = $5 AND status = 'pending'`,
        [d.eventId, d.userId, d.channel, at, d.generation],
      );
    },

    async scheduleRetry(d, { attempts, error, at }) {
      await pool.query(
        `UPDATE deliveries SET attempts = $4, last_error = $5, next_attempt_at = $6, leased_until = NULL
         WHERE event_id = $1 AND user_id = $2 AND channel = $3 AND generation = $7 AND status = 'pending' AND attempts = $4 - 1`,
        [d.eventId, d.userId, d.channel, attempts, error, at, d.generation],
      );
    },

    // Moves a delivery to the dead-letter queue: nothing will try it again until someone redrives it.
    async markDead(d, { attempts, error }) {
      await pool.query(
        `UPDATE deliveries SET status = 'dead', attempts = $4, last_error = $5, leased_until = NULL
         WHERE event_id = $1 AND user_id = $2 AND channel = $3 AND generation = $6 AND status = 'pending' AND attempts = $4 - 1`,
        [d.eventId, d.userId, d.channel, attempts, error, d.generation],
      );
    },

    async deliveriesOf(userId, { status } = {}) {
      const { rows } = await pool.query(
        `SELECT * FROM deliveries WHERE user_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY event_id, channel`,
        [userId, status ?? null],
      );
      return rows.map(toDelivery);
    },

    // Puts a dead delivery back in the queue, due at `now`, with its attempts reset. It's sent to the
    // address in the user's preferences now, which may have been fixed since, as a new generation
    // with a new idempotency key: a provider that kept the old key's answer would replay its error.
    // Returns { redriven: true }, or { redriven: false, reason } if there's no such dead letter, or
    // the user has since turned the channel off or removed its address: then the delivery stays dead,
    // with the reason as its last error.
    async redrive(userId, eventId, channel, now) {
      if (!Object.hasOwn(ADDRESS, channel)) return { redriven: false, reason: 'no such dead letter' };
      const client = await pool.connect();
      let failed;
      try {
        await client.query('BEGIN');
        const { rows } = await client.query(
          `SELECT p.user_id AS has_preferences, p.channels, p.${ADDRESS[channel]} AS address
           FROM deliveries d LEFT JOIN preferences p ON p.user_id = d.user_id
           WHERE d.user_id = $1 AND d.event_id = $2 AND d.channel = $3 AND d.status = 'dead'
           FOR UPDATE OF d`,
          [userId, eventId, channel],
        );
        if (!rows.length) {
          await client.query('ROLLBACK');
          return { redriven: false, reason: 'no such dead letter' };
        }
        const [row] = rows;
        let reason = null;
        if (!row.has_preferences || !row.channels.includes(channel)) reason = `not redriven: ${channel} is turned off in the preferences`;
        else if (!row.address) reason = `not redriven: the preferences have no address for ${channel}`;
        if (reason) {
          await client.query(
            'UPDATE deliveries SET last_error = $4 WHERE user_id = $1 AND event_id = $2 AND channel = $3',
            [userId, eventId, channel, reason],
          );
        } else {
          await client.query(
            `UPDATE deliveries SET status = 'pending', attempts = 0, next_attempt_at = $4, last_error = NULL,
               recipient = $5, generation = generation + 1, leased_until = NULL
             WHERE user_id = $1 AND event_id = $2 AND channel = $3`,
            [userId, eventId, channel, now, row.address],
          );
        }
        await client.query('COMMIT');
        return reason ? { redriven: false, reason } : { redriven: true };
      } catch (err) {
        failed = err;
        await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
        throw err;
      } finally {
        client.release(failed); // with the error, the pool closes the connection instead of lending it out again
      }
    },
  };
}
