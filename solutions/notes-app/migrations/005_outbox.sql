-- Chapter 26: the transactional outbox. A write to notes adds a row here in the same transaction,
-- so the event exists if and only if the write committed. A relay publishes each row later.
CREATE TABLE outbox (
  id           bigserial   PRIMARY KEY,   -- the event's id: increases in insert order
  note_id      uuid        NOT NULL,
  owner_id     uuid        NOT NULL,
  type         text        NOT NULL CHECK (type IN ('note.created', 'note.updated', 'note.deleted')),
  payload      jsonb,                     -- the note after the write; null for a delete
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz               -- set by the polling relay once the bus has the event
);

-- The polling relay asks for unpublished rows in id order; this index holds only those.
CREATE INDEX outbox_unpublished_idx ON outbox (id) WHERE published_at IS NULL;
