-- Chapter 47: feature flags, every answer the shipped feature gave, and what users thought of them.

CREATE TABLE feature_flags (
  name       text         PRIMARY KEY,
  enabled    boolean      NOT NULL DEFAULT true,   -- false is the kill switch: off for everyone
  percent    numeric(5,2) NOT NULL DEFAULT 0 CHECK (percent >= 0 AND percent <= 100),
  allow      uuid[]       NOT NULL DEFAULT '{}',   -- users who see it whatever the percentage
  updated_at timestamptz  NOT NULL DEFAULT now()
);

-- One row per answer, so feedback can name it, and an eval can replay it.
CREATE TABLE ai_answers (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  question   text        NOT NULL,
  answer     text,                  -- null when nothing was shown: no evidence, or no model answered
  outcome    text        NOT NULL CHECK (outcome IN ('answered', 'refused', 'no_evidence', 'search_only', 'failed', 'cancelled', 'pending')),
  sources    jsonb       NOT NULL DEFAULT '[]',  -- as shown; for a 'pending' on-device answer, with their text
  model      text,
  grounded   boolean,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_answers_user ON ai_answers (user_id, created_at);

-- A thumbs up or down, one per user per answer; a second one replaces the first.
CREATE TABLE ai_feedback (
  answer_id  uuid        NOT NULL REFERENCES ai_answers (id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  rating     text        NOT NULL CHECK (rating IN ('up', 'down')),
  reason     text        CHECK (reason IN ('wrong', 'off_topic', 'refused')),
  comment    text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (answer_id, user_id)
);
