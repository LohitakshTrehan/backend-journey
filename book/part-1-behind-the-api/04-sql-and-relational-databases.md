# 4 · SQL and relational databases

Notes move into Postgres, so they survive restarts and many servers can share them. Adding tags to notes teaches all five core ideas: tables, keys, joins, transactions and indexes.

## Tables, rows and keys

A table is like an array of objects with a fixed shape: every row has the same columns, and each column has a type. Four ideas keep the data correct:

- **Primary key.** One column, or a few, that uniquely identifies each row. Here it's a UUID.
- **Foreign key.** A column that must match a primary key in another table. The database refuses rows that point at nothing.
- **Constraints.** `NOT NULL`, `UNIQUE` and `CHECK` rules that the database enforces whatever code writes the row.
- **Normalization.** Each fact lives in one place. A tag's name is stored once in `tags`, not copied onto every note, so renaming a tag changes one row (Ref: DDIA: chapter 2 page 33-34).

If you've normalized Redux state into entities by id, you already know this shape. Tables are the entities, and foreign keys are the ids that link them.

Five statements do most of the work, and the lab uses each one. `RETURNING` hands back the row a statement wrote, such as its new id. The numbered placeholders are parameters, which "Parameters, never string building" below explains:

```sql
SELECT id, title FROM notes WHERE id = $1;                        -- the rows that match
SELECT id, title FROM notes ORDER BY created_at DESC LIMIT 20;    -- sorted, the first 20
INSERT INTO notes (title, body) VALUES ($1, $2) RETURNING id;     -- a new row
UPDATE notes SET title = $1, updated_at = now() WHERE id = $2;    -- change rows that match
DELETE FROM notes WHERE id = $1;                                  -- remove rows that match
```

If these are new to you, do [SQLBolt](https://sqlbolt.com/)'s lessons 1 to 18 before the lab.

## Relationships and joins

A one-to-many relationship, like a note's comments, is a column on the "many" side (`comments.note_id`). A many-to-many relationship, like notes and tags, needs a join table with one row per link: `note_tags (note_id, tag_id)`.

A `JOIN` combines rows from two tables wherever a condition matches. A `LEFT JOIN` keeps rows from the left table even when nothing matches, so notes without tags still appear:

```sql
SELECT n.title, t.name
FROM notes n
LEFT JOIN note_tags nt ON nt.note_id = n.id
LEFT JOIN tags t ON t.id = nt.tag_id;
```

This returns one row per note-tag pair, so a note with three tags appears three times. `GROUP BY n.id` with `array_agg(t.name)` folds those rows back into one row per note, holding an array of tags. A join is the database's version of a selector that denormalizes state for a view.

## Transactions

A transaction groups statements so that all of them happen or none do. Creating a note with two tags takes five statements: insert the note, then an upsert (insert the tag, or reuse its row if the name exists) and a link for each tag. Without a transaction, a crash after the third leaves a note with half its tags. Wrap the group in `BEGIN` and `COMMIT`, and call `ROLLBACK` on error.

Databases sum up a transaction's promises as ACID (Ref: DDIA: chapter 7 page 223-228). Atomicity is the all-or-nothing above. Consistency means your rules about the data hold, mostly through the constraints you declare. Isolation means transactions running at the same time don't see each other's half-done work. Postgres's default level, Read Committed, lets each statement see only data committed before it began, and makes a write to a row that another open transaction changed wait until that transaction ends (Ref: DDIA: chapter 7 page 234-237). Chapter 21 covers what else can happen when two transactions touch the same rows at once. Durability means that once `COMMIT` returns, the data survives a crash, because Postgres has written it to its log on disk.

Opening a Postgres connection costs a TCP handshake, a sign-in and a new server process, because Postgres runs one process per connection. So apps keep a pool of open connections and lend one out per query: `pool.query` borrows a free connection and returns it when the query ends. A transaction's statements must all run on one connection, so a transaction takes one with `pool.connect()`, runs everything from `BEGIN` to `COMMIT` on it, and gives it back with `client.release()`. If anything fails, it rolls back and gives the connection back with the error, `client.release(err)`, which tells the pool to close it instead of lending it out again. After a failure, the app can't be sure what state the connection is in. The `ROLLBACK` may have failed too, and Chapter 38 meets a statement Postgres ran after the app gave up on it. node-postgres's own `pool.query` does the same after any error. Closing costs a new connection, but only after a failure.

## Indexes

Without an index, finding rows means reading every row, a sequential scan. An index is a sorted structure (a B-tree) that finds a value in a few steps, like binary search over a sorted array. A B-tree keeps its keys sorted in fixed-size pages. Each inner page holds hundreds of keys and points to the pages below, so a lookup reads one page per level, and three or four levels find any key among millions (Ref: DDIA: chapter 3 page 79-83). In this chapter's lab, on 200,000 notes in Postgres 16, finding a note by title took about 17.5 ms without an index and 0.08 ms with one; yours will differ.

Indexes aren't free. Every insert and update must also update each index, and indexes use disk. Index the columns you filter, join or sort on, not every column. `EXPLAIN ANALYZE` shows the plan Postgres chose and how long each step took.

## Parameters, never string building

Never build SQL by joining strings with input. A tag of `x' OR '1'='1` turns `WHERE name = '` + tag + `'` into a query that matches everything. Always pass values as parameters (`$1`, `$2`). The driver sends them separately from the SQL text, so they can never change the query's structure. Chapter 7 returns to injection, including what parameters can't protect.

## ORMs

Object-relational mappers such as Prisma, TypeORM and Sequelize write SQL for you. They speed up simple create, read, update and delete code, but they hide the queries, which makes problems like the N+1 query from Chapter 1 easy to create without noticing. Learn SQL first, then judge an ORM by the SQL it generates.

## Migrations

Schema changes are code. Each change is a numbered SQL file, applied once in order and recorded in a `schema_migrations` table. That way your laptop, CI and production all end up with the same schema.

## Read alongside

**Core, this week:**

- **DDIA** chapter 2, section "Relational Model Versus Document Model", page 28-42, including many-to-one and many-to-many relationships: why tags want a join table.
- **DDIA** chapter 3, section "Data Structures That Power Your Database", page 70-90: hash indexes, page 72-75, then B-trees, page 79-83. Skim the parts on SSTables and LSM-trees; Chapter 16 returns to them.
- **DDIA** chapter 7, section "The Slippery Concept of a Transaction", page 222-233: what ACID really promises.
- **AlgoMaster** SQL Interview: [Introduction to Joins](https://algomaster.io/learn/sql-interview/introduction-to-joins), [LEFT JOIN](https://algomaster.io/learn/sql-interview/left-join), [GROUP BY and HAVING](https://algomaster.io/learn/sql-interview/group-by-and-having), [How Indexes Work](https://algomaster.io/learn/sql-interview/how-indexes-work), [EXPLAIN and Reading Execution Plans](https://algomaster.io/learn/sql-interview/explain-and-execution-plans) and [What is a Transaction?](https://algomaster.io/learn/sql-interview/what-is-a-transaction).
- **Free:** [Use The Index, Luke](https://use-the-index-luke.com/), chapters 1 and 2: the best short explanation of how indexes serve queries.

**Go deeper:**

- **AlgoMaster** SQL Interview: [Composite, Partial, and Covering Indexes](https://algomaster.io/learn/sql-interview/composite-partial-covering-indexes), [Query Optimization and Anti-Patterns](https://algomaster.io/learn/sql-interview/query-optimization-anti-patterns), [Common Table Expressions](https://algomaster.io/learn/sql-interview/common-table-expressions) and [Introduction to Window Functions](https://algomaster.io/learn/sql-interview/introduction-to-window-functions).
- **AlgoMaster** SQL Interview, a preview of Chapter 21: [Isolation Levels](https://algomaster.io/learn/sql-interview/isolation-levels) and [MVCC](https://algomaster.io/learn/sql-interview/mvcc).
- **AlgoMaster** System Design: [B-Trees and B+ Trees](https://algomaster.io/learn/system-design/b-trees), [Indexing](https://algomaster.io/learn/system-design/indexing) and [SQL vs NoSQL](https://algomaster.io/learn/system-design/sql-vs-nosql). Newsletter: [Database Indexes: A detailed guide](https://blog.algomaster.io/p/a-detailed-guide-on-database-indexes).
- **AlgoMaster** SQL Interview: [Keys and Constraints](https://algomaster.io/learn/sql-interview/keys-and-constraints), [Normalization](https://algomaster.io/learn/sql-interview/normalization) and [ACID Properties](https://algomaster.io/learn/sql-interview/acid-properties). System Design Interviews: [PostgreSQL](https://algomaster.io/learn/system-design-interviews/postgresql). Newsletter: [How Databases Guarantee Durability](https://blog.algomaster.io/p/how-databases-guarantee-durability), what happens on disk when a transaction commits.
- **Free:** PostgreSQL docs, [Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html), and the [OWASP SQL Injection Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html).
- **Free:** [CMU 15-445, Intro to Database Systems](https://15445.courses.cs.cmu.edu/), Andy Pavlo's course, with every lecture free on video. Watch the lectures on B+ trees and query execution.
- **Jordan has no life** (YouTube): [Database Indexes: What do they do?](https://www.youtube.com/watch?v=LzNdvuj3a5M), [How do B-Tree Indexes work?](https://www.youtube.com/watch?v=Z2OaqmxiH20), [Intro to ACID Database Transactions](https://www.youtube.com/watch?v=oGmxzUBCYtY) and [MySQL vs PostgreSQL](https://www.youtube.com/watch?v=x6-RN-_i5Xs).

## Lab

You'll add tags to notes and move storage to Postgres. This chapter's files are in your repo at `starters/ch04/`, and the code below is the same, so you can read it here. From the repo root, copy them into the app, then set up the database:

```bash
cp -R starters/ch04/. notes-app/
cd notes-app
npm install pg
npm pkg set scripts.migrate='node migrate.mjs'
createdb notes_dev
createdb notes_test
```

The tests never write to `notes_test` itself. Each test file connects to it and creates its own empty database, such as `notes_test_ch04`, so test files can run in parallel. If your Postgres needs a user or password, set `TEST_DATABASE_URL`. That user needs permission to create databases, which Homebrew's default user has.

### Step 1: add the schema and the migration runner

Both files are complete. Read them: most lines use an idea from the lesson, and a few are new. `gen_random_uuid()` makes each note's id and `serial` numbers each tag. `ON DELETE CASCADE` deletes a note's tag links along with the note, instead of refusing the delete. The `DESC` index keeps notes newest first, the order `list()` reads them in, and `pg_advisory_lock` lets only one copy of the runner migrate at a time.

`migrations/001_init.sql`:

```sql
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
```

`migrate.mjs`:

```js
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

// Applies each migrations/*.sql file not yet recorded in schema_migrations, in name order.
// Each file runs in its own transaction, so a failing migration leaves nothing half-done.
export async function migrate(databaseUrl, { log = console.log } = {}) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(4242)'); // one migrator at a time
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.name));
    const dir = new URL('./migrations/', import.meta.url);
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (applied.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(await readFile(new URL(file, dir), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        log(`applied ${file}`);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
        throw err;
      }
    }
  } finally {
    await client.end();
  }
}

// Run directly: DATABASE_URL=postgres://... node migrate.mjs
if (import.meta.filename === process.argv[1]) {
  await migrate(process.env.DATABASE_URL);
}
```

### Step 2: accept tags in the API

Update `app.mjs` so that:

- `tags` is optional on POST and PATCH. When present, it must be an array of at most 10 strings, each 1 to 30 characters after trimming. Otherwise answer 400 `invalid_request`.
- Tags are trimmed and lowercased before they reach the store.
- POST passes `tags` (default `[]`) to `store.create`, and PATCH passes them to `store.update` when sent.
- `GET /notes?tag=work` calls `store.list({ tag: 'work' })`.

### Step 3: write the Postgres store

`store-pg.mjs`, the starter:

```js
// The same interface as store-memory.mjs, backed by Postgres. `pool` is a pg.Pool.
// Rules for every query:
//   - Always pass values as parameters ($1, $2, ...), never by building SQL strings.
//   - Return notes shaped as { id, title, body, tags, createdAt, updatedAt },
//     with tags sorted by name and dates as ISO strings.
export function createPgStore(pool) {
  return {
    // TODO: newest first. With { tag }, only notes carrying that tag (join through note_tags).
    async list({ tag } = {}) {},
    // TODO: null when missing. Hint: what does Postgres do with an id that isn't a UUID?
    async get(id) {},
    // TODO: insert the note and its tags in ONE transaction. Reuse a tag row if the name exists.
    async create({ title, body, tags = [] }) {},
    // TODO: change only the fields given; replace all tags when tags is given. null when missing.
    async update(id, { title, body, tags }) {},
    // TODO: true when a note was deleted, false when it didn't exist.
    async remove(id) {},
  };
}
```

`test/ch04.test.mjs`, the tests. They get their own database from `test/db.mjs`, a helper that is complete. With Chapter 3's 12, that makes 22 to pass:

```js
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { freshDatabase } from './db.mjs';

// This file's own throwaway database, notes_test_ch04. See test/db.mjs.
let DATABASE_URL, pool, server, base;

before(async () => {
  DATABASE_URL = await freshDatabase('ch04');
  await migrate(DATABASE_URL, { log: () => {} });
  pool = new pg.Pool({ connectionString: DATABASE_URL });
  server = createApp({ store: createPgStore(pool), log: () => {} }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
beforeEach(() => pool.query('TRUNCATE notes, tags CASCADE'));
after(async () => {
  server.close();
  await pool.end();
});

const send = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
};

test('notes survive a restart: a brand-new pool and store still find them', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'durable', body: 'still here' });
  const freshPool = new pg.Pool({ connectionString: DATABASE_URL });
  const found = await createPgStore(freshPool).get(note.id);
  await freshPool.end();
  assert.equal(found.body, 'still here');
});

test('POST /notes stores tags trimmed, lowercased, sorted and without duplicates', async () => {
  const { status, json } = await send('POST', '/notes', { title: 't', tags: ['Work', ' ideas ', 'work'] });
  assert.equal(status, 201);
  assert.deepEqual(json.tags, ['ideas', 'work']);
  assert.deepEqual((await send('GET', `/notes/${json.id}`)).json.tags, ['ideas', 'work']);
});

test('a note without tags has tags: []', async () => {
  const { json } = await send('POST', '/notes', { title: 'bare' });
  assert.deepEqual(json.tags, []);
});

test('GET /notes?tag= returns only notes with that tag, newest first', async () => {
  const a = (await send('POST', '/notes', { title: 'a', tags: ['work'] })).json;
  await send('POST', '/notes', { title: 'b', tags: ['home'] });
  const c = (await send('POST', '/notes', { title: 'c', tags: ['work', 'urgent'] })).json;
  const { json } = await send('GET', '/notes?tag=work');
  assert.deepEqual(json.notes.map((n) => n.id), [c.id, a.id]);
  assert.deepEqual(json.notes[0].tags, ['urgent', 'work'], 'filtered notes keep all their tags');
  assert.equal((await send('GET', '/notes')).json.notes.length, 3);
});

test('PATCH with tags replaces the whole set; without tags leaves them alone', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'x', tags: ['one', 'two'] });
  assert.deepEqual((await send('PATCH', `/notes/${note.id}`, { title: 'y' })).json.tags, ['one', 'two']);
  assert.deepEqual((await send('PATCH', `/notes/${note.id}`, { tags: ['three'] })).json.tags, ['three']);
});

test('DELETE removes the note and its tag links, but keeps the tag itself', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'gone soon', tags: ['keep'] });
  assert.equal((await send('DELETE', `/notes/${note.id}`)).status, 204);
  const links = await pool.query('SELECT count(*)::int AS n FROM note_tags');
  const tags = await pool.query('SELECT name FROM tags');
  assert.equal(links.rows[0].n, 0);
  assert.deepEqual(tags.rows.map((r) => r.name), ['keep']);
});

test('an id that is not a UUID answers 404, not 500', async () => {
  for (const [method, body] of [['GET'], ['PATCH', { title: 'x' }], ['DELETE']]) {
    assert.equal((await send(method, '/notes/not-a-uuid', body)).status, 404, method);
  }
});

test('invalid tags are rejected with 400, on POST and on PATCH', async () => {
  const { json: note } = await send('POST', '/notes', { title: 'n' });
  for (const tags of ['work', [''], ['   '], ['x'.repeat(31)], Array.from({ length: 11 }, (_, i) => `t${i}`), [7]]) {
    const label = JSON.stringify(tags).slice(0, 30);
    assert.equal((await send('POST', '/notes', { title: 't', tags })).status, 400, `POST ${label}`);
    assert.equal((await send('PATCH', `/notes/${note.id}`, { tags })).status, 400, `PATCH ${label}`);
  }
});

// A pool like the one given, except that its clients' ROLLBACK fails without reaching Postgres, as when
// the connection drops.
const rollbackFails = (pool) => ({
  query: (...args) => pool.query(...args),
  async connect() {
    const client = await pool.connect();
    const query = client.query.bind(client);
    const isRollback = (sql) => String(sql?.text ?? sql).trim().toUpperCase().startsWith('ROLLBACK');
    client.query = (sql, ...rest) => (isRollback(sql) ? Promise.reject(new Error('connection lost')) : query(sql, ...rest));
    return client;
  },
});

test('creating a note with tags is all-or-nothing', async () => {
  // Make every tag link fail, so the failure comes after the note row, whatever order create() uses.
  await pool.query(`CREATE FUNCTION fail_links() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'no tag links today'; END $$`);
  await pool.query('CREATE TRIGGER fail_links BEFORE INSERT ON note_tags FOR EACH ROW EXECUTE FUNCTION fail_links()');
  const one = new pg.Pool({ connectionString: DATABASE_URL, max: 1, connectionTimeoutMillis: 5_000 }); // one connection, to see what becomes of it
  const opened = [];
  one.on('connect', (client) => opened.push(client));
  // What a failed tag link must throw. A query on the pool waits while the transaction holds its one
  // connection, and fails after connectionTimeoutMillis: name that mistake, not the pool's error.
  const linkFailed = (err) => {
    if (/timeout exceeded when trying to connect/.test(err.message)) {
      assert.fail('create borrowed a second connection while its transaction held the first: inside a transaction, query with its client only');
    }
    return /no tag links today/.test(err.message);
  };
  try {
    await assert.rejects(createPgStore(one).create({ title: 'half', body: '', tags: ['ok'] }), linkFailed);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM notes');
    assert.equal(rows[0].n, 0, 'the failed tag link must roll back the note too');
    assert.equal(one.totalCount, 0, 'after a failed transaction, give the client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
    await createPgStore(one).create({ title: 'fine', body: '' }); // no tags, so no link to fail
    assert.equal(one.idleCount, 1, 'after a transaction that worked, give the client back with no error, client.release(), so the pool can lend it out again');
    await assert.rejects(createPgStore(rollbackFails(one)).create({ title: 'half', body: '', tags: ['ok'] }), linkFailed,
      "when ROLLBACK fails too, throw the error that made you roll back, not ROLLBACK's");
    assert.equal(one.totalCount, 0, 'when ROLLBACK fails too, still give the client back with the error');
  } finally {
    one.end().catch(() => {});
    for (const client of opened) client.end().catch(() => {}); // even one a bug never gave back
    await pool.query('DROP FUNCTION fail_links() CASCADE'); // drops the trigger too
  }
});

test('the database enforces its own rules, whatever the app checks', async () => {
  await assert.rejects(
    pool.query('INSERT INTO notes (title) VALUES ($1)', ['x'.repeat(201)]),
    (err) => err.code === '23514', // check_violation
  );
  await assert.rejects(pool.query('INSERT INTO tags (name) VALUES ($1)', ['x'.repeat(31)]), (err) => err.code === '23514');
});
```

### Step 4: run the real server on Postgres

The `server.mjs` you copied in already uses Postgres instead of the memory store. Chapter 5 moves the database URL into proper config. The two `pool.on` lines keep the app running when Postgres ends a connection, as it does each time it restarts: the request that was using it fails, and the pool opens a new one:

```js
import pg from 'pg';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/notes_dev' });
// Postgres can end a connection at any time, for example when it restarts. Without these, that crashes the app.
pool.on('error', (err) => console.error('idle database client failed:', err.message));
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process
const port = Number(process.env.PORT ?? 3000);
createApp({ store: createPgStore(pool) }).listen(port, () => console.log(`notes API on http://localhost:${port}`));
```

Run `DATABASE_URL=postgres://localhost/notes_dev npm run migrate`, then `npm start`. Create a few notes, restart the server, and list them again: they're still there.

### Step 5: watch an index work

In `psql notes_dev`, load 200,000 notes and compare plans:

```sql
INSERT INTO notes (title, body, created_at)
SELECT 'note ' || i, repeat('lorem ipsum ', 20), now() - i * interval '1 second'
FROM generate_series(1, 200000) AS i;
ANALYZE notes;

EXPLAIN ANALYZE SELECT * FROM notes WHERE title = 'note 123456';
CREATE INDEX notes_title_idx ON notes (title);
EXPLAIN ANALYZE SELECT * FROM notes WHERE title = 'note 123456';
```

The first plan shows a `Parallel Seq Scan` under `Gather`: Postgres reads every row, split across worker processes. The second shows an `Index Scan`. Compare the `Execution Time` lines. Keep the rows: Break it 3 uses them.

**Stretch:** rewrite `list()` with an ORM or query builder such as Prisma or Kysely, turn on its query logging, and compare its SQL with yours.

<details><summary>Hint 1: listing notes with their tags</summary>

Start from the `LEFT JOIN` query in the lesson, then add `GROUP BY n.id`. `array_agg(t.name ORDER BY t.name)` collects the tags. A note with no tags produces `{NULL}`, so add `FILTER (WHERE t.name IS NOT NULL)` and wrap the result in `COALESCE(..., '{}')`. For the tag filter, keep every tag on matching notes by filtering on `n.id IN (subquery)` rather than on `t.name` directly.

</details>

<details><summary>Hint 2: transactions need one connection</summary>

`pool.query` may run each statement on a different connection, and a transaction lives on one connection. Take a client with `const client = await pool.connect()`, run `BEGIN`, your statements and `COMMIT` on it, and call `ROLLBACK` in `catch`. Give the client back in `finally`: with the error, `client.release(err)`, when anything failed, so the pool closes that connection, and with `client.release()` when it all worked. Catch an error from the `ROLLBACK` itself, so the error you throw is the one that made you roll back. Inside the transaction, query with the client only. The test's pool has one connection, so a `pool.query` there waits for the connection the transaction holds, and the test says so after 5 seconds.

</details>

<details><summary>Hint 3: reuse existing tags</summary>

`INSERT INTO tags (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id` returns the id whether the tag is new or existing. `DO NOTHING` returns no row when the tag already exists.

</details>

<details><summary>Hint 4: ids that aren't UUIDs</summary>

Postgres rejects `'not-a-uuid'` for a `uuid` column with error `22P02`, which your error handler turns into a 500. Check the id's format first, and return `null` (or `false`) when it isn't a UUID.

</details>

## Break it

1. **Drop the transaction.** Make `create()` run each statement with `pool.query`, without `BEGIN` and `COMMIT`, then run the tests. The all-or-nothing test fails with `the failed tag link must roll back the note too` and `1 !== 0`: the note survived without its tags. Restore the transaction.
2. **Inject SQL.** Change the tag filter to build its SQL by string concatenation (`WHERE t.name = '${tag}'`), start the server, and run:

   ```bash
   curl -s "localhost:3000/notes?tag=x'%20OR%20'1'='1"
   ```

   Every tagged note comes back, not just ones tagged `x`. The input rewrote your query. Put the `$1` parameter back and run it again.
3. **Lose the index.** With the 200,000 notes from Step 5 loaded, run `DROP INDEX notes_created_at_idx;` and then `EXPLAIN ANALYZE SELECT id, title FROM notes ORDER BY created_at DESC LIMIT 20;`. Postgres must now read every row to find the newest 20. The plan shows a `Sort` using `top-N heapsort`: it keeps only the newest 20 as it goes, but it still reads all 200,000. Recreate the index with `CREATE INDEX notes_created_at_idx ON notes (created_at DESC);` and compare the plans. Then drop Step 5's index with `DROP INDEX notes_title_idx;`, because no migration creates it, and clear the rows with `TRUNCATE notes CASCADE;`.

## Check

**1. Why a join table for tags, instead of a text array column on `notes`?**

<details><summary>Answer</summary>

The join table makes "notes with tag X", "rename a tag" and "count each tag's uses" simple, indexable queries, and foreign keys keep the links valid. An array column can work in Postgres, but you trade away those guarantees and queries.

</details>

**2. Why must every statement in a transaction run on the same pool client?**

<details><summary>Answer</summary>

A transaction belongs to one database connection. `pool.query` may pick a different connection for each statement, so `BEGIN` on one connection doesn't cover an `INSERT` on another.

</details>

**3. A 10-million-row table is slow to query by email, and `EXPLAIN` shows `Seq Scan`. What do you do, and what does it cost?**

<details><summary>Answer</summary>

Add an index on the email column. It slows every write a little and uses disk. Building it on a large, busy table takes time and blocks writes, so in production use `CREATE INDEX CONCURRENTLY`.

</details>

**4. How exactly do parameters prevent SQL injection?**

<details><summary>Answer</summary>

The SQL text and the values travel separately. The database parses the SQL first, then binds the values as plain data, so a value can never become SQL.

</details>

**5. The title limit is checked in both `app.mjs` and the schema. Why both?**

<details><summary>Answer</summary>

The app check gives clients a helpful 400. The schema check protects the data from every writer, including scripts, other services and future bugs in your own code.

</details>

## Hard problems

**1. SQL drills.** At [PostgreSQL Exercises](https://pgexercises.com/), finish the Joins and Subqueries, Aggregates and Recursive sections without looking up answers. Then work through the Interview Patterns section of AlgoMaster's [SQL Interview course](https://algomaster.io/learn/sql-interview/course-roadmap), which covers top-N per group, gaps in sequences, funnels and percentiles. Done when you've solved every exercise in those sections and every Interview Patterns problem before reading its solution.

**2. Kill an N+1.** Write a naive `list()` that runs one query for notes, then one query per note for its tags. Seed 1,000 notes with 3 tags each, log every query, and time `GET /notes` for both versions. Done when the naive version logs 1,001 queries and the fixed one logs 1. In your write-up, report both times and explain the difference in round trips.

**3. Hard queries on your schema.** Write and then make fast, with `EXPLAIN ANALYZE` before and after, on 1,000,000 `note_tags` rows:

- the top 5 tags by number of notes created in the last 7 days, with tied tags sharing a rank (use a window function),
- each tag's most recent note,
- notes that carry every tag in a given list, which is relational division and harder than it looks.

Done when each query returns the right rows on a small dataset you checked by hand, and `EXPLAIN ANALYZE` shows it faster after your change.

**4. Full-text search.** Add `GET /notes?q=` with Postgres full-text search: a `tsvector` over title and body, a GIN index, and results ranked by `ts_rank`. On 200,000 notes, compare the plan and time against `ILIKE '%term%'`. Seed varied text first: Step 5's notes all share one body, and for a word found in every row, Postgres rightly skips the index. Done when `EXPLAIN ANALYZE` shows the GIN index in use for a rare word, and your write-up gives both queries' times.

**5. A race in your own code.** `setTags` deletes a note's tag links, then inserts new ones. Suppose two transactions run it for the same note at the same moment, and neither touches the `notes` row first. Predict the outcome under Postgres's default isolation level. Then reproduce it with two `psql` sessions, each inside `BEGIN`, stepping through the statements by hand. Then make `setTags` safe on its own. Done when the same two sessions, each running your fix's statement first, always end with exactly one of the two sets.

<details><summary>Answer</summary>

Session A deletes the old links and inserts its tags. Session B's delete waits on the rows A deleted. When A commits, B's delete finds those rows gone and deletes nothing, because A's new rows weren't visible when B's statement started. B then inserts its tags, so the note ends up with both sets, or B fails with a duplicate-key error if the sets overlap. Fix it by locking the note first with `SELECT 1 FROM notes WHERE id = $1 FOR UPDATE`, so tag replacements for one note run one at a time. Alternatively, use serializable isolation and retry on conflict. Chapter 21 covers this properly.

Check your `update()` too. If it runs `UPDATE notes` before `setTags`, that row lock already makes the second request wait, so two `PATCH` requests won't show this race. Any code that changes tags without touching the note row brings the race back, so the lock belongs in `setTags` itself.

</details>

## Write-up

In `notes/ch04.md`, sketch your schema: the three tables and the keys that link them. Then take one query and explain its plan before and after an index, using your own `EXPLAIN ANALYZE` numbers.

## At work

Go back to the request you traced in Chapter 1 and look at the datastore behind it. At Google this is often Spanner, whose schemas live in checked-in schema files.

1. Find the table, or tables, the handler reads, and their primary keys.
2. Note how related tables connect. In Spanner, look for interleaved child tables, which store a parent's rows and its children's rows together.
3. Find one query in the handler, and the index or key that serves it.
4. Write down one question to ask your backend contact, and log the work in general terms, as in Chapter 1.
