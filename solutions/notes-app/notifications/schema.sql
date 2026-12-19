-- The notifications service's own database (Chapter 32). Nothing else reads or writes it.

-- The tags each user watches, and the channels to tell them on.
CREATE TABLE IF NOT EXISTS watches (
  user_id  uuid   NOT NULL,
  tag      text   NOT NULL,
  channels text[] NOT NULL,
  PRIMARY KEY (user_id, tag)
);

-- How to reach each user, which channels they allow, and their quiet hours: minutes after midnight
-- in their own time zone, such as 1320 to 420 for 22:00 to 07:00. No quiet hours when they're null.
CREATE TABLE IF NOT EXISTS preferences (
  user_id     uuid   PRIMARY KEY,
  email       text,
  phone       text,
  push_token  text,
  channels    text[] NOT NULL DEFAULT '{email,sms,push}',
  quiet_start int    CHECK (quiet_start BETWEEN 0 AND 1439),
  quiet_end   int    CHECK (quiet_end BETWEEN 0 AND 1439),
  time_zone   text   NOT NULL DEFAULT 'UTC'
);

-- The last title and tags seen for each note. A delete event carries no note, so its tags come
-- from here.
CREATE TABLE IF NOT EXISTS known_notes (
  note_id       uuid   PRIMARY KEY,
  title         text   NOT NULL DEFAULT '',
  tags          text[] NOT NULL DEFAULT '{}',
  last_event_id bigint NOT NULL
);

-- One row per notification to send: an event, a user, a channel. The primary key is the
-- deduplication: an event delivered twice, or one that matches two watched tags, makes one row.
-- A row whose status is 'dead' is in the dead-letter queue; 'cancelled' means the user turned its
-- channel off, or removed its address, before it was sent. Each redrive, and each change of
-- address, adds one to generation, which is part of the idempotency key, so the provider sees a
-- new message.
CREATE TABLE IF NOT EXISTS deliveries (
  event_id        bigint      NOT NULL,
  user_id         uuid        NOT NULL,
  channel         text        NOT NULL CHECK (channel IN ('email', 'sms', 'push')),
  recipient       text        NOT NULL,
  title           text        NOT NULL,
  body            text        NOT NULL,
  status          text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'dead', 'cancelled')),
  attempts        int         NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL,
  leased_until    timestamptz,
  last_error      text,
  provider_id     text,
  sent_at         timestamptz,
  generation      int         NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, user_id, channel)
);

-- The dispatcher's question, every half second: which pending deliveries are due?
CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries (next_attempt_at) WHERE status = 'pending';
