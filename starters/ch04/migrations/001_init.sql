CREATE TABLE notes (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  title      text        NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  body       text        NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tags (
  id   serial PRIMARY KEY,
  name text   NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 30)
);

-- A note has many tags and a tag has many notes: a join table links them.
CREATE TABLE note_tags (
  note_id uuid NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
  tag_id  int  NOT NULL REFERENCES tags (id)  ON DELETE CASCADE,
  PRIMARY KEY (note_id, tag_id)
);

CREATE INDEX notes_created_at_idx ON notes (created_at DESC);
