-- The vectors service's own database (Chapter 42), on Postgres with the pgvector extension.

CREATE EXTENSION IF NOT EXISTS vector;

-- One row per note: its embedding as of its newest event, or a tombstone if that event deleted it, so
-- an older event delivered late can't bring the note back (Chapter 35's rule).
CREATE TABLE IF NOT EXISTS note_vectors (
  note_id     uuid        PRIMARY KEY,
  owner_id    uuid        NOT NULL,
  version     bigint      NOT NULL,          -- the id of the newest event this row reflects
  deleted     boolean     NOT NULL DEFAULT false,
  model       text,                          -- the embedding model, such as embeddinggemma
  embedding   vector(768),                   -- length 1; null for a tombstone
  embedded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (deleted OR embedding IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS note_vectors_owner ON note_vectors (owner_id);
-- The approximate index: a graph of the vectors, searched by cosine distance. m is how many neighbors
-- each node keeps, ef_construction how widely it searches while building. These are pgvector's defaults.
CREATE INDEX IF NOT EXISTS note_vectors_hnsw ON note_vectors USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
