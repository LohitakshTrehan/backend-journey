import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { TAGS } from '../load/tags.js';
import { freshDatabase } from './db.mjs';

// The data: one user with 2,000 notes, 40 others with 500 each, and about 38,000 tag links.
let pool, me, store, queries = [];

before(async () => {
  const url = await freshDatabase('ch12');
  await migrate(url, { log: () => {} });
  // Postgres's default planner costs, whatever your postgresql.conf says. random_page_cost is what the
  // planner charges for a page read out of order, and seq_page_cost for the next page in order. With
  // random_page_cost=1.1, a common SSD setting, the unfixed query can scan a whole index, and EXPLAIN
  // counts only the rows it kept.
  pool = new pg.Pool({ connectionString: url, options: '-c random_page_cost=4 -c seq_page_cost=1' });
  // Seed through one connection, with a fixed random seed, so every run gets the same data.
  const client = await pool.connect();
  try {
    await client.query('SELECT setseed(0.12)');
    await client.query("INSERT INTO users (email) SELECT 'user-' || i || '@example.com' FROM generate_series(0, 40) AS i");
    await client.query(`
      INSERT INTO notes (title, body, owner_id, created_at, updated_at)
      SELECT title, '', owner_id, t, t FROM (
        SELECT 'Note ' || g AS title, u.id AS owner_id, now() - random() * interval '365 days' AS t
        FROM users u, generate_series(1, CASE WHEN u.email = 'user-0@example.com' THEN 2000 ELSE 500 END) AS g) AS made`);
    await client.query('INSERT INTO tags (name) SELECT unnest($1::text[])', [TAGS]);
    // Tag k goes on a note with probability 0.4 / k: work on 40% of notes, astronomy on 1%.
    // random() is in the inner SELECT so that it runs once per note and tag, not once per tag.
    await client.query(`
      INSERT INTO note_tags (note_id, tag_id)
      SELECT note_id, tag_id FROM (
        SELECT n.id AS note_id, t.id AS tag_id, x.k, random() AS r
        FROM notes n CROSS JOIN unnest($1::text[]) WITH ORDINALITY AS x(name, k) JOIN tags t ON t.name = x.name) AS pairs
      WHERE r < 0.4 / k`, [TAGS]);
    await client.query('VACUUM ANALYZE'); // as autovacuum would, so plans see up-to-date statistics
    ({ rows: [me] } = await client.query("SELECT id FROM users WHERE email = 'user-0@example.com'"));
  } finally {
    client.release();
  }
  // The store talks to a pool that records every query it sends, so a test can EXPLAIN them,
  // including queries sent on a client from connect(), as inTransaction does.
  const record = (target) => (text, values) => (queries.push({ text, values }), target.query(text, values));
  const recorder = {
    query: record(pool),
    connect: async () => {
      const client = await pool.connect();
      return { query: record(client), release: (err) => client.release(err) };
    },
  };
  store = createPgStore(recorder);
});
after(() => pool.end());

// How many rows a plan examined in one table: for each node that reads it, the rows it returned plus
// the rows it threw away, times the number of times it ran. A lookup that finds nothing still counts once.
function rowsExamined(node, table) {
  const here = node['Relation Name'] === table
    ? node['Actual Loops'] * Math.max(1, node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0))
    : 0;
  return here + (node.Plans ?? []).reduce((sum, child) => sum + rowsExamined(child, table), 0);
}

// Runs fn, then EXPLAINs every query it sent, and adds up the rows they examined in note_tags.
async function noteTagsExamined(fn) {
  queries = [];
  const result = await fn();
  const plans = [];
  for (const { text, values } of queries.filter((q) => /^\s*(SELECT|WITH)\b/i.test(q.text))) { // not BEGIN or COMMIT
    const { rows: [{ 'QUERY PLAN': [plan] }] } = await pool.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, values);
    plans.push({ text: text.replace(/\s+/g, ' ').trim().slice(0, 70), rows: rowsExamined(plan.Plan, 'note_tags'), ms: plan['Execution Time'] });
  }
  assert.ok(plans.some((p) => p.rows > 0), 'listPage sent no query that reads note_tags, or none the test could see');
  const report = plans.map((p) => `  ${p.rows} rows, ${p.ms.toFixed(1)} ms: ${p.text}...`).join('\n');
  return { result, rows: plans.reduce((sum, p) => sum + p.rows, 0), report };
}

test('note_tags has an index that starts with tag_id', async () => {
  const { rows } = await pool.query(`
    SELECT i.relname AS name, 'note_id' IN (SELECT attname FROM pg_attribute WHERE attrelid = x.indrelid AND attnum = ANY (x.indkey)) AS covers
    FROM pg_index x
    JOIN pg_class i ON i.oid = x.indexrelid
    JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[0]
    WHERE x.indrelid = 'note_tags'::regclass AND a.attname = 'tag_id'`);
  assert.ok(rows.length > 0, 'no index on note_tags starts with tag_id, so "which notes have this tag?" reads the whole table (add migrations/004_...sql)');
  assert.ok(rows.some((r) => r.covers), 'the index leaves out note_id, so Postgres must visit the table for each of a tag\'s notes: index (tag_id, note_id)');
});

test('a page of a popular tag examines only a few rows of note_tags', async (t) => {
  const { result, rows, report } = await noteTagsExamined(() => store.listPage({ tag: 'work', limit: 20, ownerId: me.id }));
  t.diagnostic(`${rows} rows examined\n${report}`);
  assert.equal(result.notes.length, 20);
  assert.ok(rows <= 400, `a page of 20 examined ${rows} rows of note_tags; it needs a few hundred at most:\n${report}`);
});

test('a page of a rare tag never examines most of note_tags', async (t) => {
  const { rows: [{ total }] } = await pool.query('SELECT count(*)::int AS total FROM note_tags');
  const { result, rows, report } = await noteTagsExamined(() => store.listPage({ tag: 'astronomy', limit: 20, ownerId: me.id }));
  t.diagnostic(`${rows} of ${total} rows examined\n${report}`);
  assert.ok(result.notes.length > 0, 'there are notes tagged astronomy');
  assert.ok(rows < total / 4, `a page examined ${rows} of the ${total} rows in note_tags:\n${report}`);
});

test('tag pages still return the right notes, newest first, and page with cursors', async () => {
  for (const tag of ['work', 'ideas', 'astronomy']) {
    const all = (await store.list({ tag, ownerId: me.id })).map((n) => n.id);
    const paged = [];
    let cursor;
    do {
      const page = await store.listPage({ tag, limit: 50, cursor, ownerId: me.id });
      assert.ok(page.notes.every((n) => n.tags.includes(tag)), `every note on a "${tag}" page has that tag`);
      paged.push(...page.notes.map((n) => n.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    assert.deepEqual(paged, all, `paging through "${tag}" gives the same notes, in the same order, as list()`);
  }
  assert.equal((await store.listPage({ tag: 'astronomy', limit: 100, allOwners: true })).notes.length, 100, '{ allOwners: true } still means every owner');
  for (const tag of ['no-such-tag', '', '%']) { // '' is what GET /notes?tag= sends: a tag nobody has, not "no filter"
    assert.deepEqual(await store.listPage({ tag, ownerId: me.id }), { notes: [], nextCursor: null }, `a page of the unused tag "${tag}" is empty`);
    await assert.rejects(store.listPage({ tag, cursor: 'not-a-cursor', ownerId: me.id }), { code: 'invalid_cursor' }, 'a bad cursor is refused, even with a tag nobody has used');
    await assert.rejects(store.listPage({ tag }), /ownerId/, 'and so is a call that does not say whose notes');
  }
  const { rows: [{ tags }] } = await pool.query('SELECT count(*)::int AS tags FROM tags');
  assert.equal(tags, TAGS.length, 'reading a page must not add a tag');
  const first = await store.create({ title: 'the first of its tag', body: '', tags: ['no-such-tag'], ownerId: me.id });
  assert.deepEqual((await store.listPage({ tag: 'no-such-tag', ownerId: me.id })).notes.map((n) => n.id), [first.id], 'once a note uses the tag, its page shows the note');
});
