// The search service's store (Chapter 35): it keeps a full-text index of every note, fed by the
// notes app's events, ranks matches with BM25, and rebuilds the index with no downtime.
import { readFile } from 'node:fs/promises';

const KNOWN = new Set(['note.created', 'note.updated', 'note.deleted']);
const REINDEX_LOCK = 35_035; // an advisory lock id: one reindex at a time
const MIGRATE_LOCK = 35_036; // and another: one copy of the service creates the tables at a time

// BM25's parameters, as in Chapter 35's Go engine, and how much more a word in the title counts
// than one in the body.
export const K1 = 1.2;
export const B = 0.75;
export const TITLE_WEIGHT = 2;

// Characters that never appear in typed text, to mark the matched words in ts_headline's output
// before the text is escaped (see toHighlight).
const MARK_START = '\u0002';
const MARK_END = '\u0003';
export const HEADLINE_OPTIONS = `StartSel=${MARK_START}, StopSel=${MARK_END}, MaxFragments=2, MaxWords=20, MinWords=8, FragmentDelimiter=" … "`;
export const TITLE_OPTIONS = `StartSel=${MARK_START}, StopSel=${MARK_END}, HighlightAll=true`;

// Creates the tables, and the first generation, if they're missing. Two copies of the service starting
// at once would both try. Neither CREATE TABLE IF NOT EXISTS nor CREATE OR REPLACE FUNCTION is safe
// against itself, so each copy takes the same lock first, and the second one waits for the first's COMMIT.
export async function migrateSearch(pool) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATE_LOCK]);
    await client.query(schema);
    // The first generation, live from the start, so events have somewhere to go.
    const { rows } = await client.query('SELECT 1 FROM search_generations LIMIT 1');
    if (rows.length === 0) {
      await createGenerationTable(client, 1);
      await client.query("INSERT INTO search_generations (generation, status, live_at) VALUES (1, 'live', now())");
    }
    await client.query('COMMIT');
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
}

// The table that holds one generation of the index.
export const docsTable = (generation) => `search_docs_${Number(generation)}`;

// Creates a generation's table and its indexes. Each row is a note as of its newest event, or a
// tombstone if that event deleted it: a tombstone keeps the version, so an older event that arrives
// late can't bring the note back.
export async function createGenerationTable(db, generation) {
  const t = docsTable(generation);
  await db.query(`CREATE TABLE IF NOT EXISTS ${t} (
    note_id    uuid        PRIMARY KEY,
    owner_id   uuid        NOT NULL,
    title      text        NOT NULL DEFAULT '',
    body       text        NOT NULL DEFAULT '',
    tags       text[]      NOT NULL DEFAULT '{}',
    tsv        tsvector    NOT NULL DEFAULT '',  -- the title's lexemes weighted A, the body's B
    len        int         NOT NULL DEFAULT 0,   -- the document's length for BM25: title words count TITLE_WEIGHT times
    version    bigint      NOT NULL,             -- the id of the newest event this row reflects
    deleted    boolean     NOT NULL DEFAULT false,
    indexed_at timestamptz NOT NULL DEFAULT now()
  )`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${t}_match ON ${t} USING gin (owner_id, tsv)`);
  // BM25's statistics (how many notes an owner has, and their average length) from the index alone.
  await db.query(`CREATE INDEX IF NOT EXISTS ${t}_owner ON ${t} (owner_id) INCLUDE (len) WHERE NOT deleted`);
}

// The generation that answers searches.
export async function liveGeneration(db) {
  const { rows } = await db.query("SELECT generation FROM search_generations WHERE status = 'live'");
  return rows[0]?.generation ?? null;
}

// Runs read(table) on the live generation's table, and returns what it returns. A search reads the
// pointer first and the table second. If two reindexes finish in between, the table it was sent to is
// gone (Postgres's code 42P01, undefined_table), so it reads the pointer again, once.
export async function onLiveTable(pool, read) {
  try {
    return await read(docsTable(await liveGeneration(pool)));
  } catch (err) {
    if (err.code !== '42P01') throw err;
    return read(docsTable(await liveGeneration(pool)));
  }
}

// Writes a note into one generation, as of the event with id version, unless that generation
// already has the same or a newer version of it. Returns whether it wrote.
export async function upsertNote(db, generation, note, version) {
  const t = docsTable(generation);
  const { rowCount } = await db.query(`
    INSERT INTO ${t} AS d (note_id, owner_id, title, body, tags, tsv, len, version)
    SELECT $1, $2, $3, $4, $5, v.tsv,
           (SELECT coalesce(sum(cardinality(u.weights) + ${TITLE_WEIGHT - 1} * cardinality(array_positions(u.weights, 'A'))), 0) FROM unnest(v.tsv) u),
           $6
    FROM (SELECT setweight(to_tsvector('english', $3), 'A') || setweight(to_tsvector('english', $4), 'B') AS tsv) v
    ON CONFLICT (note_id) DO UPDATE
      SET owner_id = excluded.owner_id, title = excluded.title, body = excluded.body, tags = excluded.tags,
          tsv = excluded.tsv, len = excluded.len, version = excluded.version, deleted = false, indexed_at = now()
      WHERE d.version < excluded.version`,
  [note.id, note.ownerId, note.title ?? '', note.body ?? '', note.tags ?? [], version]);
  return rowCount === 1;
}

// Marks a note deleted in one generation, as of the event with id version, unless that generation
// already has a newer version. The row stays, as a tombstone, and a reindex writes it again from the
// delete's event, so an older event for the note can never bring it back.
export async function tombstone(db, generation, noteId, ownerId, version) {
  const t = docsTable(generation);
  const { rowCount } = await db.query(`
    INSERT INTO ${t} AS d (note_id, owner_id, version, deleted) VALUES ($1, $2, $3, true)
    ON CONFLICT (note_id) DO UPDATE
      SET deleted = true, title = '', body = '', tags = '{}', tsv = '', len = 0, version = excluded.version, indexed_at = now()
      WHERE d.version < excluded.version`,
  [noteId, ownerId, version]);
  return rowCount === 1;
}

// Applies one event, in one transaction, to every generation that takes writes: the live one, and
// the one a reindex is building, if any. Returns 'applied' when it changed a generation, 'unchanged'
// for an event that's a repeat or older than what's there, and 'ignored' for a type it doesn't know.
// It also records the event in search_progress, if it's the newest so far, changed something or not.
export async function applyEvent(pool, event, { now = () => new Date() } = {}) {
  if (!KNOWN.has(event.type)) return 'ignored';
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    // A generation marked building after this read misses this event, and doesn't need it: the
    // event's write committed before we received it, so the reindex's snapshot, which starts after
    // the mark, already has it. FOR KEY SHARE makes a reindex that wants to delete one of these rows, and
    // drop its table, wait until this event has committed. It doesn't hold up the swap, an UPDATE.
    const { rows } = await client.query("SELECT generation FROM search_generations WHERE status IN ('building', 'live') ORDER BY generation FOR KEY SHARE");
    let changed = false;
    for (const { generation } of rows) {
      const wrote = event.type === 'note.deleted'
        ? await tombstone(client, generation, event.noteId, event.ownerId, event.id)
        : await upsertNote(client, generation, event.note, event.id);
      changed ||= wrote;
    }
    await client.query(
      'UPDATE search_progress SET last_event_id = $1, last_event_at = $2, applied_at = $3 WHERE last_event_id < $1',
      [event.id, event.at, now()]);
    await client.query('COMMIT');
    return changed ? 'applied' : 'unchanged';
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
}

// Turns ts_headline's output into safe HTML: everything escaped, then the marks made <mark>.
export function toHighlight(raw) {
  const escaped = raw.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return escaped.replaceAll(MARK_START, '<mark>').replaceAll(MARK_END, '</mark>');
}

// Makes what a user typed safe for websearch_to_tsquery. Postgres refuses a NUL character in any text. And
// it reads each dash before a word as "not": a divider of 32 dashes is too many for its parser, which
// answers with an error. So only a single dash excludes a word here: a run of two or more becomes a
// space. Dashes inside a word stay as they are.
export function cleanQuery(q) {
  return q.replaceAll('\u0000', ' ').replace(/(?<=^|[\s"!&|()])-{2,}/g, ' ');
}

// Searches one owner's notes in the live generation. q is what the user typed, in web-search syntax:
// words must all appear (in any form the english stemmer folds together), "quoted words" must appear
// together, -word must not appear, and "or" between words accepts either. Matches are ranked by BM25
// over the query's words, each counted once, without the excluded ones (querytree drops them from the
// query), with the owner's own notes as the collection, best first, ties by note id. The title and
// snippet come from ts_headline, after removing the two characters it marks matches with from the
// note's own text.
// Returns { total, results: [{ noteId, title, snippet, tags, score }] } for one page.
export async function searchNotes(pool, { ownerId, q, limit = 10, offset = 0 }) {
  const typed = cleanQuery(q);
  return onLiveTable(pool, async (t) => {
    const { rows } = await pool.query(`
      WITH query AS (SELECT websearch_to_tsquery('english', $2) AS q),
      terms AS (SELECT DISTINCT m[1] AS lexeme FROM query, regexp_matches(querytree(query.q), '''([^'']+)''', 'g') m),
      stats AS MATERIALIZED (
        SELECT count(*)::float8 AS n, coalesce(avg(len), 0)::float8 AS avglen
        FROM ${t} WHERE owner_id = $1 AND NOT deleted),
      df AS MATERIALIZED (
        SELECT terms.lexeme,
               (SELECT count(*) FROM ${t} d WHERE d.owner_id = $1 AND NOT d.deleted AND d.tsv @@ lexeme_query(terms.lexeme))::float8 AS df
        FROM terms),
      matched AS (
        SELECT d.note_id, d.len, d.tsv FROM ${t} d, query
        WHERE d.owner_id = $1 AND NOT d.deleted AND d.tsv @@ query.q),
      scored AS (
        SELECT m.note_id,
               sum(ln(1 + (stats.n - df.df + 0.5) / (df.df + 0.5))
                   * tf.tf * (${K1} + 1) / (tf.tf + ${K1} * (1 - ${B} + ${B} * m.len / stats.avglen))) AS score
        FROM matched m
        CROSS JOIN stats
        CROSS JOIN LATERAL (
          SELECT u.lexeme, (cardinality(u.weights) + ${TITLE_WEIGHT - 1} * cardinality(array_positions(u.weights, 'A')))::float8 AS tf
          FROM unnest(m.tsv) u) tf
        JOIN df ON df.lexeme = tf.lexeme
        GROUP BY m.note_id),
      page AS (
        SELECT note_id, score, count(*) OVER () AS total FROM scored
        ORDER BY score DESC, note_id LIMIT $3 OFFSET $4)
      SELECT page.note_id, page.score, page.total, d.tags,
             ts_headline('english', translate(d.title, E'\\x02\\x03', ''), query.q, $5) AS title,
             ts_headline('english', translate(d.body, E'\\x02\\x03', ''), query.q, $6) AS snippet
      FROM page JOIN ${t} d USING (note_id), query
      ORDER BY page.score DESC, page.note_id`,
    [ownerId, typed, limit, offset, TITLE_OPTIONS, HEADLINE_OPTIONS]);
    let total = rows[0] ? Number(rows[0].total) : 0;
    if (rows.length === 0 && offset > 0) total = await countMatches(pool, t, ownerId, typed);
    return {
      total,
      results: rows.map((r) => ({ noteId: r.note_id, title: toHighlight(r.title), snippet: toHighlight(r.snippet), tags: r.tags, score: r.score })),
    };
  });
}

// How many of an owner's notes match, for a page past the last one: the notes searchNotes would rank,
// those that match the query and hold at least one of its scored terms. A query made only of excluded
// words, such as "-white", has no scored terms, so it ranks nothing, on any page.
async function countMatches(pool, t, ownerId, q) {
  const { rows } = await pool.query(`
    WITH query AS (SELECT websearch_to_tsquery('english', $2) AS q),
    terms AS (SELECT DISTINCT m[1] AS lexeme FROM query, regexp_matches(querytree(query.q), '''([^'']+)''', 'g') m)
    SELECT count(*) FROM ${t} d, query
    WHERE d.owner_id = $1 AND NOT d.deleted AND d.tsv @@ query.q
      AND EXISTS (SELECT 1 FROM unnest(d.tsv) u JOIN terms ON terms.lexeme = u.lexeme)`, [ownerId, q]);
  return Number(rows[0].count);
}

// The live generation, the one being built if any, and how far the consumer has got.
export async function searchStatus(pool) {
  const { rows: gens } = await pool.query("SELECT generation, status FROM search_generations WHERE status <> 'retired'");
  const { rows: [p] } = await pool.query('SELECT last_event_id, last_event_at, applied_at FROM search_progress');
  return {
    live: gens.find((g) => g.status === 'live')?.generation ?? null,
    building: gens.find((g) => g.status === 'building')?.generation ?? null,
    lastEventId: p.last_event_id === '0' ? null : p.last_event_id,
    lastEventAt: p.last_event_at?.toISOString() ?? null,
    appliedAt: p.applied_at?.toISOString() ?? null,
    lagMs: p.last_event_at && p.applied_at ? p.applied_at - p.last_event_at : null,
  };
}

// Every note in the notes app's database that has an owner, as of one snapshot, with its version:
// the id of its newest note event in the outbox (0 for a note written before the outbox was on). The
// note and its event are written in one transaction, holding the note's row lock, so in any snapshot a
// note's state is exactly what its newest visible note event says. Only note.* events count: another
// type that names the note, such as Chapter 36's attachment.uploaded, is written without that lock, so
// it can take a newer id while an update to the note is still open. Calls onBatch(notes) for each batch
// of up to batchSize notes, in note id order. Then, in the same snapshot, calls onDeleted(deleted) with
// [{ id, ownerId, version }] for each batch of notes whose newest event is a delete: the index needs
// their tombstones too, or an old event for one of them, delivered again later, would bring it back.
export async function readNotesSnapshot(notesPool, { batchSize = 500, onBatch, onDeleted = async () => {} }) {
  const client = await notesPool.connect();
  let failed;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query(`DECLARE backfill NO SCROLL CURSOR FOR
      SELECT n.id, n.owner_id AS "ownerId", n.title, n.body,
             coalesce(t.tags, '{}') AS tags, coalesce(v.version, 0)::text AS version
      FROM notes n
      LEFT JOIN LATERAL (
        SELECT array_agg(tg.name ORDER BY tg.name) AS tags FROM note_tags nt JOIN tags tg ON tg.id = nt.tag_id WHERE nt.note_id = n.id) t ON true
      LEFT JOIN (SELECT note_id, max(id) AS version FROM outbox WHERE type LIKE 'note.%' GROUP BY note_id) v ON v.note_id = n.id
      WHERE n.owner_id IS NOT NULL
      ORDER BY n.id`);
    for (;;) {
      const { rows } = await client.query(`FETCH ${Number(batchSize)} FROM backfill`);
      if (rows.length === 0) break;
      await onBatch(rows);
    }
    await client.query(`DECLARE deleted NO SCROLL CURSOR FOR
      SELECT id, "ownerId", version FROM (
        SELECT DISTINCT ON (o.note_id) o.note_id AS id, o.owner_id AS "ownerId", o.id::text AS version, o.type
        FROM outbox o
        WHERE o.type LIKE 'note.%' AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = o.note_id)
        ORDER BY o.note_id, o.id DESC) newest
      WHERE type = 'note.deleted'`);
    for (;;) {
      const { rows } = await client.query(`FETCH ${Number(batchSize)} FROM deleted`);
      if (rows.length === 0) break;
      await onDeleted(rows);
    }
    await client.query('COMMIT');
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
}

// Rebuilds the index with no downtime, and returns { generation, notes }:
//   1. Under an advisory lock, taken on a connection of its own and released in a finally, drop the
//      retired generations and any half-built one a crash left: in one transaction, delete the row and
//      drop the table. A row left marked 'building' with no table would make applyEvent fail every event.
//   2. Create the next generation's table, then mark it 'building': from then on, applyEvent writes
//      every event to it as well as to the live one.
//   3. Backfill it from a snapshot of the notes database, taken after step 2 committed, writing each
//      note with its version, so a newer event already applied is never overwritten, and a tombstone,
//      with its version, for each note deleted before the snapshot. Then VACUUM (ANALYZE) the table,
//      so the planner has its statistics and the stats step can read the index alone.
//   4. Swap, in one transaction: the live generation becomes 'retired', the new one 'live'. The
//      retired table stays until the next reindex, for searches that started before the swap. Swap on
//      the lock's own connection: Postgres frees the lock when that connection dies, another reindex may
//      then start, and this one must not swap. If the new generation isn't 'building' any more, throw
//      instead of swapping.
// hook(stage) is for tests: it's called with 'building' after step 2 and 'batch' after each batch.
export async function reindex({ pool, notesPool, batchSize = 500, hook = async () => {} }) {
  const lock = await pool.connect();
  let lockFailed; // closing the lock's connection, rather than reusing it, also ends any lock it still holds
  try {
    const { rows: [{ locked }] } = await lock.query('SELECT pg_try_advisory_lock($1) AS locked', [REINDEX_LOCK]);
    if (!locked) throw Object.assign(new Error('a reindex is already running'), { code: 'reindex_running' });
    try {
      // The row first: the DELETE waits for events being applied to that generation (see applyEvent).
      await lock.query('BEGIN');
      const { rows: old } = await lock.query("DELETE FROM search_generations WHERE status IN ('retired', 'building') RETURNING generation");
      for (const { generation } of old) await lock.query(`DROP TABLE IF EXISTS ${docsTable(generation)}`);
      await lock.query('COMMIT');
      const { rows: [{ next }] } = await pool.query('SELECT coalesce(max(generation), 0) + 1 AS next FROM search_generations');
      await createGenerationTable(pool, next);
      await pool.query("INSERT INTO search_generations (generation, status) VALUES ($1, 'building')", [next]);
      await hook('building');
      let notes = 0;
      await readNotesSnapshot(notesPool, {
        batchSize,
        onBatch: async (batch) => {
          for (const note of batch) await upsertNote(pool, next, note, note.version);
          notes += batch.length;
          await hook('batch');
        },
        onDeleted: async (batch) => {
          for (const d of batch) await tombstone(pool, next, d.id, d.ownerId, d.version);
        },
      });
      // VACUUM marks the pages all-visible, so the statistics query reads only the index, until
      // events change pages again and the next autovacuum marks them.
      await pool.query(`VACUUM (ANALYZE) ${docsTable(next)}`);
      // The swap, on the lock's connection: if it died, so did the lock, and the swap fails here.
      await lock.query('BEGIN');
      await lock.query("UPDATE search_generations SET status = 'retired' WHERE status = 'live'");
      const { rowCount } = await lock.query("UPDATE search_generations SET status = 'live', live_at = now() WHERE generation = $1 AND status = 'building'", [next]);
      if (rowCount !== 1) throw new Error(`generation ${next} isn't being built any more: something else removed it`);
      await lock.query('COMMIT');
      return { generation: next, notes };
    } catch (err) {
      await lock.query('ROLLBACK').catch(() => {}); // ends a transaction left open; a failure mustn't hide err
      throw err;
    } finally {
      // If the unlock fails, the lock may still be held: release(lockFailed) then closes the connection.
      await lock.query('SELECT pg_advisory_unlock($1)', [REINDEX_LOCK]).catch((err) => { lockFailed ??= err; });
    }
  } catch (err) {
    lockFailed = err;
    throw err;
  } finally {
    lock.release(lockFailed);
  }
}
