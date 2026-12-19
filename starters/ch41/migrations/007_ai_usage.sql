-- Chapter 41: each user's daily budget for model calls, and what every call cost.

-- One row per user who has asked anything: the budget, and the row each reservation locks, so two
-- requests from one user can't both spend the last of it.
CREATE TABLE ai_budgets (
  user_id      uuid   PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  daily_micros bigint NOT NULL CHECK (daily_micros >= 0)  -- micro-dollars a day; 50,000 is $0.05
);

-- One row per call: reserved before it starts, at the most it can cost, then settled.
CREATE TABLE ai_usage (
  id              bigserial   PRIMARY KEY,
  user_id         uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  note_id         uuid,                               -- no foreign key: the bill outlives the note
  model           text        NOT NULL,
  status          text        NOT NULL CHECK (status IN ('reserved', 'done', 'cancelled', 'failed')),
  reserved_micros bigint      NOT NULL CHECK (reserved_micros >= 0),
  cost_micros     bigint      NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
  input_tokens    integer     NOT NULL DEFAULT 0,
  output_tokens   integer     NOT NULL DEFAULT 0,
  thinking_tokens integer     NOT NULL DEFAULT 0,
  estimated       boolean     NOT NULL DEFAULT false, -- true when the model never reported its usage
  error           text,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
CREATE INDEX ai_usage_user_started ON ai_usage (user_id, started_at);
