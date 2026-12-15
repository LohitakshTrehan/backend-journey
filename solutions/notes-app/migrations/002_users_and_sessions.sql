CREATE TABLE users (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text        NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text,                 -- NULL for accounts that only use Sign in with Google
  google_sub    text        UNIQUE,   -- Google's permanent id for the account
  role          text        NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per signed-in browser. Only a hash of the cookie value is stored,
-- so a leaked copy of this table can't be used to sign in.
CREATE TABLE sessions (
  token_hash bytea       PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

-- Existing notes get no owner, so only admins can read them.
ALTER TABLE notes ADD COLUMN owner_id uuid REFERENCES users (id) ON DELETE CASCADE;
CREATE INDEX notes_owner_created_idx ON notes (owner_id, created_at DESC);
