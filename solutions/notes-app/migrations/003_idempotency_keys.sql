-- Chapter 10: a client that retries a POST with the same Idempotency-Key gets the first response
-- again instead of running the request twice. Keys belong to one user and live for a day.
CREATE TABLE idempotency_keys (
  owner_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key          text        NOT NULL CHECK (length(key) BETWEEN 1 AND 255),
  request_hash bytea       NOT NULL,  -- SHA-256 of method, path and body: one key, one request
  status       int,                   -- NULL while the first request is still running
  location     text,
  body         json,                  -- json keeps the text as sent; jsonb would reorder its keys
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, key)
);
