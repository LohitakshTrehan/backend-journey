-- Chapter 33: shows, their seats, and the tickets sold for them.

-- A show and its counter: sold is how many tickets the counter has handed out (Steps 1 and 2).
CREATE TABLE IF NOT EXISTS shows (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  capacity int NOT NULL CHECK (capacity > 0),
  sold int NOT NULL DEFAULT 0
);

-- One row per seat, numbered 1 to the show's capacity. A seat is free, held while its buyer pays
-- (Step 4), or sold.
CREATE TABLE IF NOT EXISTS seats (
  show_id bigint NOT NULL REFERENCES shows (id),
  seat_no int NOT NULL,
  status text NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'held', 'sold')),
  hold_id bigint,
  held_by bigint,
  held_until timestamptz,
  PRIMARY KEY (show_id, seat_no)
);

-- The sweeper's index: only held seats, by when their holds end.
CREATE INDEX IF NOT EXISTS seats_held_until ON seats (held_until) WHERE status = 'held';

CREATE SEQUENCE IF NOT EXISTS hold_ids;

-- Every ticket sold. Nothing here stops two tickets for one seat: Step 3 adds that.
CREATE TABLE IF NOT EXISTS tickets (
  id bigserial PRIMARY KEY,
  show_id bigint NOT NULL REFERENCES shows (id),
  seat_no int NOT NULL,
  buyer_id bigint NOT NULL,
  hold_id bigint UNIQUE,
  sold_at timestamptz NOT NULL DEFAULT now()
);
