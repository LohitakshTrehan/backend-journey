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
  // TODO, in one transaction on a client from pool.connect():
  // 1. Insert the event's version into note_versions, ON CONFLICT DO NOTHING. The event id is the
  //    idempotency key: if no row was inserted, this event was applied before. Call
  //    await hook('versioned') here, then ROLLBACK and return 'duplicate' if nothing was inserted.
  // 2. Lock the note's row in notes_current: insert it first if it's missing (ON CONFLICT DO
  //    NOTHING), then SELECT ... FOR UPDATE. Call await hook('read') after the SELECT.
  // 3. If its last_event_id is greater than this event's id, a newer event got here first:
  //    COMMIT (the version stays in the history) and return 'stale'.
  // 4. Otherwise, work out the tags before (none if the note was deleted) and after (none for
  //    'note.deleted'). In tag_counts, add 1 to the owner's count for each tag added. For each tag
  //    removed, lock the owner's count (SELECT ... FOR UPDATE), because an event for another note may
  //    be changing it, then delete the row if the count is 1, and subtract 1 if it's more. Update
  //    notes_current, COMMIT, and return 'applied'. Change the counts in one sorted order of tag,
  //    additions and removals together, so two events for different notes of one owner can't
  //    deadlock. Compare ids as BigInt: event.id is a string, and last_event_id a bigint.
  // On any error, ROLLBACK, ignoring an error from the ROLLBACK itself, and throw the first error.
  // Always release the client: with the error, client.release(err), when anything failed, so the
  // pool closes that connection instead of lending it out again.
  throw new Error('TODO: applyEvent');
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
