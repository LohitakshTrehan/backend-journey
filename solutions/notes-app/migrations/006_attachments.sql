-- Chapter 36: attachments. The bytes live in object storage; this table records each upload, and the
-- worker's thumbnails. A finished upload adds an attachment.uploaded event to the outbox, in the same
-- transaction, so the thumbnail worker hears of every one (Chapter 26).
CREATE TABLE attachments (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id      uuid        NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
  owner_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  filename     text        NOT NULL,
  content_type text        NOT NULL,
  size         bigint      NOT NULL CHECK (size > 0),
  part_size    int         NOT NULL,
  object_key   text        NOT NULL UNIQUE,   -- originals/<id>: never reused, so its bytes never change
  upload_id    text,                          -- the store's multipart upload, while uploading
  -- expired: never finished, so the hourly sweep aborted it. The row stays, so a client that comes
  -- back to it is told it's gone (410), not that it never existed (404).
  status       text        NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'uploaded', 'ready', 'rejected', 'expired')),
  reason       text,                          -- why the worker rejected it, or the sweep expired it
  decodings    int         NOT NULL DEFAULT 0, -- decodings the worker began that never ended: countDecoding in thumbnails.mjs
  created_at   timestamptz NOT NULL DEFAULT now(),
  uploaded_at  timestamptz
);
CREATE INDEX attachments_note_idx ON attachments (note_id, created_at);
-- For finding uploads that were started and never finished.
CREATE INDEX attachments_uploading_idx ON attachments (created_at) WHERE status = 'uploading';

-- Each thumbnail's object is named by the SHA-256 of its bytes, so the same image always gets the same
-- name, and a name, once written, always holds the same bytes.
CREATE TABLE thumbnails (
  attachment_id uuid NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
  width         int  NOT NULL,
  height        int  NOT NULL,
  object_key    text NOT NULL,
  bytes         int  NOT NULL,
  PRIMARY KEY (attachment_id, width)
);

-- The outbox takes a new event type. Every earlier consumer ignores types it doesn't know.
ALTER TABLE outbox DROP CONSTRAINT outbox_type_check;
ALTER TABLE outbox ADD CONSTRAINT outbox_type_check
  CHECK (type IN ('note.created', 'note.updated', 'note.deleted', 'attachment.uploaded'));
