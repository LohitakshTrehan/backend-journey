-- The search service's own database (Chapter 35). Nothing else reads or writes it.

-- btree_gin lets one GIN index cover owner_id = ... and tsv @@ ... together.
CREATE EXTENSION IF NOT EXISTS btree_gin;

-- The index comes in generations: each is a table, search_docs_<n>. The live one answers searches.
-- A reindex builds the next one beside it, then swaps. Every event is written to the live generation
-- and to the one being built, so the new one misses nothing.
CREATE TABLE IF NOT EXISTS search_generations (
  generation int         PRIMARY KEY,
  status     text        NOT NULL CHECK (status IN ('building', 'live', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  live_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS search_one_live ON search_generations (status) WHERE status = 'live';
CREATE UNIQUE INDEX IF NOT EXISTS search_one_building ON search_generations (status) WHERE status = 'building';

-- How far the consumer has got: the newest event it applied, when that event happened in the notes
-- app, and when it was applied here. The difference is the index's lag for that event.
CREATE TABLE IF NOT EXISTS search_progress (
  id            int         PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_event_id bigint      NOT NULL DEFAULT 0,
  last_event_at timestamptz,
  applied_at    timestamptz
);
INSERT INTO search_progress (id) VALUES (1) ON CONFLICT DO NOTHING;

-- The tsquery that matches exactly one lexeme, for counting the documents that have it. A lexeme can
-- hold characters tsquery syntax treats specially (a URL's & or a backslash), so it's quoted.
CREATE OR REPLACE FUNCTION lexeme_query(lexeme text) RETURNS tsquery
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  RETURN ('''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || '''')::tsquery;
