-- Chapter 30: users, who follows whom, and posts. Postgres is the source of truth; the feeds in
-- Redis are derived from these tables and can be rebuilt from them.

CREATE TABLE IF NOT EXISTS users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id bigint NOT NULL REFERENCES users (id),
  followee_id bigint NOT NULL REFERENCES users (id),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);

-- Everyone who follows a user, in id order: fan-out on write pages through this.
CREATE INDEX IF NOT EXISTS follows_by_followee ON follows (followee_id, follower_id);

CREATE TABLE IF NOT EXISTS posts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id bigint NOT NULL REFERENCES users (id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One author's posts, newest first: fan-out on read takes the newest from each author it follows.
CREATE INDEX IF NOT EXISTS posts_by_author ON posts (author_id, id DESC);
