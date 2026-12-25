// The transactional outbox (Chapter 26). The store calls recordEvent inside its own transaction,
// so an event row exists if and only if the write committed. A relay turns each row into an event.

export const EVENT_VERSION = 1; // bump only for a change old consumers can't read (Chapter 18)

// Adds one outbox row for a note write, on the transaction's client. `note` is the note after the
// write, as the store returns it: { id, title, body, tags, ownerId, createdAt, updatedAt }. For a
// delete, pass { id, ownerId }: the row's payload is null.
export async function recordEvent(client, type, note) {
  // TODO: insert one row into outbox, on `client` (never on the pool: the row must join the
  // store's transaction): note_id, owner_id, type, and the payload (null for 'note.deleted').
  // Await the query and let its error through: a note whose event can't be stored must not be saved.
  throw new Error('TODO: recordEvent');
}

// The event a consumer receives, built from an outbox row. The polling relay reads rows with pg;
// the CDC relay gets them from the write-ahead log, where every column arrives as text or JSON.
// The id is a string: a bigserial can outgrow the integers JSON numbers hold exactly (Chapter 29).
export function toEvent(row) {
  return {
    v: EVENT_VERSION,
    id: String(row.id),
    type: row.type,
    noteId: row.note_id,
    ownerId: row.owner_id,
    at: new Date(row.created_at).toISOString(),
    note: row.payload ?? null,
  };
}
