-- The history service's own database (Chapter 26). Nothing else reads or writes it.

-- Every version of every note, in event order. The primary key makes each event land once:
-- a redelivered event finds its row already there.
CREATE TABLE IF NOT EXISTS note_versions (
  note_id  uuid        NOT NULL,
  event_id bigint      NOT NULL,
  type     text        NOT NULL,
  title    text,
  body     text,
  tags     text[]      NOT NULL DEFAULT '{}',
  at       timestamptz NOT NULL,
  PRIMARY KEY (note_id, event_id)
);

-- Each note as of the newest event applied to it, so an older event that arrives late doesn't
-- overwrite a newer state.
CREATE TABLE IF NOT EXISTS notes_current (
  note_id       uuid    PRIMARY KEY,
  owner_id      uuid    NOT NULL,
  tags          text[]  NOT NULL DEFAULT '{}',
  deleted       boolean NOT NULL DEFAULT false,
  last_event_id bigint  NOT NULL DEFAULT 0
);

-- How many of each owner's live notes carry each tag.
CREATE TABLE IF NOT EXISTS tag_counts (
  owner_id uuid NOT NULL,
  tag      text NOT NULL,
  count    int  NOT NULL CHECK (count > 0),
  PRIMARY KEY (owner_id, tag)
);
