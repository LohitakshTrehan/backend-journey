// The history service's store (Chapter 26): it applies note events to its own database, and answers
// the history service's routes. The service never reads the notes app's database.
import { readFile } from 'node:fs/promises';

// Creates the tables, if they're missing. Two copies of the service starting at once would both
// try, and CREATE TABLE IF NOT EXISTS isn't safe against itself, so each takes the same lock first.
export async function migrateHistory(pool) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(`BEGIN; SELECT pg_advisory_xact_lock(26027); ${schema}; COMMIT;`);
}

const KNOWN = new Set(['note.created', 'note.updated', 'note.deleted']);

// Applies one event in one transaction, and returns what happened: 'applied', 'duplicate' (this
// event was applied before), 'stale' (a newer event for this note was applied first: the version is
// kept, the current state isn't changed) or 'ignored' (a type this version doesn't know).
// `hook(stage)` is for tests: it's called after the event's version row is in, and after the note's
// current state is read.
export async function applyEvent(pool, event, { hook = async () => {} } = {}) {
  if (!KNOWN.has(event.type)) return 'ignored';
  const eventId = BigInt(event.id);
  const tags = event.note?.tags ?? [];
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    // The event id is the idempotency key: a second copy of the event inserts nothing.
    const inserted = await client.query(
      `INSERT INTO note_versions (note_id, event_id, type, title, body, tags, at) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT DO NOTHING`,
      [event.noteId, eventId, event.type, event.note?.title ?? null, event.note?.body ?? null, tags, event.at]);
    await hook('versioned');
    if (inserted.rowCount === 0) {
      await client.query('ROLLBACK');
      return 'duplicate';
    }
    // Lock the note's current row, creating it first if this is its first event, so two events
    // for one note apply one after the other (the same trick as Chapter 20's Put).
    await client.query('INSERT INTO notes_current (note_id, owner_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [event.noteId, event.ownerId]);
    const { rows: [current] } = await client.query('SELECT tags, deleted, last_event_id FROM notes_current WHERE note_id = $1 FOR UPDATE', [event.noteId]);
    await hook('read');
    if (BigInt(current.last_event_id) > eventId) {
      await client.query('COMMIT');
      return 'stale';
    }
    const before = current.deleted ? [] : current.tags;
    const after = event.type === 'note.deleted' ? [] : [...new Set(tags)];
    // Every tag count this event changes, in one sorted order: two events for different notes of one
    // owner then lock shared tags in the same order, and can't deadlock each other.
    const changes = [...after.filter((t) => !before.includes(t)).map((tag) => [tag, 1]),
      ...before.filter((t) => !after.includes(t)).map((tag) => [tag, -1])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [tag, change] of changes) {
      if (change === 1) {
        await client.query(
          'INSERT INTO tag_counts (owner_id, tag, count) VALUES ($1, $2, 1) ON CONFLICT (owner_id, tag) DO UPDATE SET count = tag_counts.count + 1',
          [event.ownerId, tag]);
      } else {
        // Read the count and lock it, so it can't change before the DELETE or the UPDATE runs.
        const { rows: [{ count }] } = await client.query('SELECT count FROM tag_counts WHERE owner_id = $1 AND tag = $2 FOR UPDATE', [event.ownerId, tag]);
        if (count === 1) await client.query('DELETE FROM tag_counts WHERE owner_id = $1 AND tag = $2', [event.ownerId, tag]);
        else await client.query('UPDATE tag_counts SET count = count - 1 WHERE owner_id = $1 AND tag = $2', [event.ownerId, tag]);
      }
    }
    await client.query('UPDATE notes_current SET tags = $2, deleted = $3, last_event_id = $4 WHERE note_id = $1',
      [event.noteId, after, event.type === 'note.deleted', eventId]);
    await client.query('COMMIT');
    return 'applied';
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
}

// A note's versions, oldest first, or null when the note isn't ownerId's (or was never seen).
export async function historyOf(pool, noteId, ownerId) {
  const owner = await pool.query('SELECT 1 FROM notes_current WHERE note_id = $1 AND owner_id = $2', [noteId, ownerId]);
  if (owner.rowCount === 0) return null;
  const { rows } = await pool.query('SELECT event_id, type, title, body, tags, at FROM note_versions WHERE note_id = $1 ORDER BY event_id', [noteId]);
  return rows.map((r) => ({ eventId: r.event_id, type: r.type, title: r.title, body: r.body, tags: r.tags, at: r.at.toISOString() }));
}

// The owner's tags, most used first.
export async function tagCounts(pool, ownerId) {
  const { rows } = await pool.query('SELECT tag, count FROM tag_counts WHERE owner_id = $1 ORDER BY count DESC, tag', [ownerId]);
  return rows;
}
