import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createMemoryBus } from '../bus-memory.mjs';
import { servicePool } from '../pools.mjs';
import {
  migrateSearch, applyEvent, searchNotes, reindex, searchStatus, liveGeneration, docsTable,
  createGenerationTable, K1, B, TITLE_WEIGHT,
} from '../search/store.mjs';
import { createSearchApp } from '../search/app.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

const ADA = TEST_USER;
const BOB = Object.freeze({ id: '00000000-0000-4000-8000-000000000002', email: 'bob@example.com' });
const T = { timeout: 30_000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let notesPool;
let pool;
let searchUrl;
const checkedOut = new Set(); // clients taken from the search pool and not yet released
const watched = (aPool) => {
  aPool.on('acquire', (client) => checkedOut.add(client));
  aPool.on('release', (err, client) => checkedOut.delete(client));
  return aPool;
};

before(async () => {
  const url = await freshDatabase('ch35');
  await migrate(url, { log: () => {} });
  notesPool = new pg.Pool({ connectionString: url });
  for (const user of [ADA, BOB]) await notesPool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  searchUrl = await freshDatabase('ch35_search');
  pool = watched(new pg.Pool({ connectionString: searchUrl }));
});
after(async () => {
  await notesPool.end();
  await pool.end();
});
// A client that is never released keeps the pool, and the run, from ending. Close any the test
// leaves behind, which also ends its open transaction, and fail the test that leaked it.
afterEach(() => {
  const leaked = [...checkedOut];
  for (const client of leaked) client.release(true);
  if (leaked.length > 0) {
    assert.fail(`${leaked.length} client(s) taken from the search pool were never released: release every client you take in a finally, so an error can't skip it`);
  }
});
async function dropSearchTables() {
  const { rows } = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'search\\_%'");
  for (const { tablename } of rows) await pool.query(`DROP TABLE ${tablename} CASCADE`);
}
beforeEach(async () => {
  await notesPool.query('TRUNCATE outbox, notes CASCADE');
  await dropSearchTables();
  await migrateSearch(pool);
});

// The notes app with its outbox, a relay and an in-memory bus, and the search service consuming it.
// flush() publishes every outbox row and waits until the search service has applied them all.
async function pipeline({ consume = true } = {}) {
  const notes = createPgStore(notesPool, { outbox: true });
  const bus = createMemoryBus({ log: () => {} });
  const relay = createPollingRelay({ pool: notesPool, bus, log: () => {} });
  const failures = [];
  const handler = async (event) => {
    try {
      return await applyEvent(pool, event);
    } catch (err) {
      failures.push(err);
      throw err;
    }
  };
  let subscription = consume ? await bus.subscribe({ group: 'search', handler }) : null;
  async function flush() {
    while (await relay.runOnce() > 0);
    const until = Date.now() + 10_000;
    while (!bus.drained('search') && Date.now() < until && failures.length === 0) await sleep(5);
    if (failures.length > 0) assert.fail(`applyEvent threw: ${failures[0].message}`);
    assert.ok(bus.drained('search'), 'the search service applied every event within 10 seconds');
  }
  return {
    notes, bus, relay, flush,
    stop: async () => { await subscription?.stop(); subscription = null; },
  };
}

// Runs fn, and returns, for each client given back to aPool meanwhile, whether it came back with an
// error: true for client.release(err), which makes the pool close that connection, false for release().
async function releasedWithError(aPool, fn) {
  const released = [];
  const record = (err) => released.push(Boolean(err));
  aPool.on('release', record);
  try {
    await fn();
  } finally {
    aPool.off('release', record);
  }
  return released;
}

// The search pool, except that onRead runs once, right after the first query that reads
// search_generations, before the code that asked gets its answer.
function afterGenerationsRead(onRead) {
  let done = false;
  const wrap = (query) => async (...args) => {
    const result = await query(...args);
    if (!done && /\bFROM\s+search_generations\b/i.test(String(args[0]?.text ?? args[0]))) {
      done = true;
      await onRead();
    }
    return result;
  };
  return {
    query: wrap(pool.query.bind(pool)),
    connect: async () => {
      const client = await pool.connect();
      return { query: wrap(client.query.bind(client)), release: (err) => client.release(err) };
    },
  };
}

// The search pool, on a connection that fails when it's told to ROLLBACK.
const rollbackFails = () => ({
  query: (...args) => pool.query(...args),
  connect: async () => {
    const client = await pool.connect();
    const isRollback = (sql) => /^\s*ROLLBACK/i.test(String(sql?.text ?? sql));
    return {
      query: (...args) => (isRollback(args[0]) ? Promise.reject(new Error('connection lost')) : client.query(...args)),
      release: (err) => client.release(err),
    };
  },
});

const rowOf = async (generation, noteId) => (await pool.query(`SELECT * FROM ${docsTable(generation)} WHERE note_id = $1`, [noteId])).rows[0];
const owned = (user) => ({ ownerId: user.id });

let eventNumber = 5000;
const NOTE = '11111111-1111-4111-8111-111111111111';
function event({ type = 'note.updated', id, noteId = NOTE, ownerId = ADA.id, title = 'Plan', body = 'body', tags = [], at = '2027-09-20T10:00:00.000Z' } = {}) {
  eventNumber += 1;
  return {
    v: 1, id: String(id ?? eventNumber), type, noteId, ownerId, at,
    note: type === 'note.deleted' ? null : { id: noteId, title, body, tags, ownerId },
  };
}

// The scores BM25 should give, computed here from the notes database, not from the search index:
// each note's lexemes from its title and body (a title lexeme counts TITLE_WEIGHT times), the owner's
// live notes as the collection, and the notes that match the query in web-search syntax.
async function expected(ownerId, q) {
  const { rows: notes } = await notesPool.query(`
    SELECT id,
      (SELECT coalesce(json_object_agg(lexeme, array_length(positions, 1)), '{}') FROM unnest(to_tsvector('english', title))) AS t,
      (SELECT coalesce(json_object_agg(lexeme, array_length(positions, 1)), '{}') FROM unnest(to_tsvector('english', body))) AS b,
      (to_tsvector('english', title) || to_tsvector('english', body)) @@ websearch_to_tsquery('english', $2) AS matches
    FROM notes WHERE owner_id = $1`, [ownerId, q]);
  // The query's words, without those it excludes: querytree drops -word from the query.
  const { rows: terms } = await notesPool.query("SELECT DISTINCT m[1] AS lexeme FROM regexp_matches(querytree(websearch_to_tsquery('english', $1)), '''([^'']+)''', 'g') m", [q]);
  const docs = notes.map((n) => {
    const tf = {};
    for (const [lex, c] of Object.entries(n.t)) tf[lex] = (tf[lex] ?? 0) + TITLE_WEIGHT * c;
    for (const [lex, c] of Object.entries(n.b)) tf[lex] = (tf[lex] ?? 0) + c;
    return { id: n.id, tf, len: Object.values(tf).reduce((a, c) => a + c, 0), matches: n.matches };
  });
  const N = docs.length;
  const avg = docs.reduce((a, d) => a + d.len, 0) / N;
  const scores = new Map();
  for (const d of docs.filter((x) => x.matches)) {
    let score = 0;
    for (const { lexeme } of terms) {
      const tf = d.tf[lexeme];
      if (!tf) continue;
      const df = docs.filter((x) => x.tf[lexeme]).length;
      score += Math.log(1 + (N - df + 0.5) / (df + 0.5)) * tf * (K1 + 1) / (tf + K1 * (1 - B + B * d.len / avg));
    }
    if (score > 0) scores.set(d.id, score);
  }
  return [...scores].sort(([ia, a], [ib, b]) => (b - a) || (ia < ib ? -1 : 1));
}

function checkRanking(what, got, want) {
  assert.deepEqual(got.results.map((r) => r.noteId), want.map(([id]) => id), `${what}: the notes in BM25 order, best first, ties by note id`);
  got.results.forEach((r, i) => {
    assert.ok(Math.abs(r.score - want[i][1]) <= 1e-9 * Math.max(1, want[i][1]), `${what}: ${r.noteId} scored ${r.score}, want ${want[i][1]}`);
  });
}

// --- Step 7: the index follows the events -------------------------------------------------------

test('creates, updates and deletes reach the index through the outbox, the relay and the bus', T, async () => {
  // Four copies of the service start at the same moment: on a new database, and on one that has the tables.
  await dropSearchTables();
  await pool.query('DROP FUNCTION IF EXISTS lexeme_query(text); DROP EXTENSION IF EXISTS btree_gin');
  for (let i = 0; i < 3; i++) await Promise.all([1, 2, 3, 4].map(() => migrateSearch(pool)));
  const p = await pipeline();
  try {
    const plan = await p.notes.create({ title: 'Quarterly plan', body: 'Ship search before the holidays.', tags: ['work'], ...owned(ADA) });
    const gone = await p.notes.create({ title: 'Old idea', body: 'Something to forget.', tags: ['secret'], ...owned(ADA) });
    const wordless = await p.notes.create({ title: 'The', body: '', ...owned(ADA) });
    await p.notes.update(plan.id, { body: 'Ship search and autocomplete before the holidays.', tags: ['work', 'urgent'] }, owned(ADA));
    await p.notes.remove(gone.id, owned(ADA));
    await p.flush();
    const live = await liveGeneration(pool);
    assert.equal(live, 1, 'migrateSearch makes generation 1, live');
    const row = await rowOf(live, plan.id);
    assert.ok(row, 'the note is in the live generation');
    assert.equal(row.body, 'Ship search and autocomplete before the holidays.', 'with its newest body');
    assert.deepEqual([...row.tags].sort(), ['urgent', 'work'], 'and its newest tags');
    const { rows: [{ newest }] } = await notesPool.query('SELECT max(id)::text AS newest FROM outbox WHERE note_id = $1', [plan.id]);
    assert.equal(row.version, newest, 'its version is the id of the newest event it reflects');
    assert.equal(row.tsv.includes("'autocomplet':"), true, `its tsvector holds the body's stemmed words: ${row.tsv}`);
    assert.match(row.tsv, /'quarter':1A/, 'and the title\'s, weighted A');
    assert.equal(row.len, TITLE_WEIGHT * 2 + 4, 'its length counts the title\'s 2 lexemes twice and the body\'s 4 once (stop words drop out)');
    const tomb = await rowOf(live, gone.id);
    assert.ok(tomb?.deleted, 'a deleted note leaves a tombstone row');
    assert.equal(tomb.tsv, '', 'with nothing left to match');
    assert.deepEqual([tomb.title, tomb.body, tomb.tags, tomb.len], ['', '', [], 0], 'and none of its text: a note its owner deleted must not stay readable in the index');
    assert.equal((await rowOf(live, wordless.id))?.len, 0, 'a note with only stop words has no lexemes, and its length is 0');
  } finally {
    await p.stop();
  }
});

test('a repeated event, or one older than what the index has, changes nothing', T, async () => {
  const first = event({ id: 100, type: 'note.created', title: 'First', body: 'one' });
  const second = event({ id: 105, title: 'Second', body: 'two' });
  assert.equal(await applyEvent(pool, second), 'applied', 'the newer event arrives first');
  assert.equal(await applyEvent(pool, first), 'unchanged', 'the older one, late, is ignored');
  assert.equal(await applyEvent(pool, second), 'unchanged', 'a repeat changes nothing');
  assert.equal((await rowOf(1, NOTE)).title, 'Second');
  const del = event({ id: 110, type: 'note.deleted' });
  assert.equal(await applyEvent(pool, del), 'applied');
  assert.equal(await applyEvent(pool, event({ id: 108, title: 'Zombie', body: 'braaains' })), 'unchanged', 'an update older than the delete');
  const row = await rowOf(1, NOTE);
  assert.ok(row.deleted && row.title === '', 'the tombstone keeps the note deleted');
  assert.equal(row.version, '110');
  assert.equal(await applyEvent(pool, del), 'unchanged', 'a repeated delete changes nothing');
  assert.equal(await applyEvent(pool, event({ id: 120, type: 'note.created', title: 'Back', body: 'again' })), 'applied', 'a newer event can bring it back');
  assert.equal((await rowOf(1, NOTE)).deleted, false);
  assert.equal(await applyEvent(pool, del), 'unchanged', 'the old delete, delivered again late, is older than the note now');
  assert.equal((await rowOf(1, NOTE)).deleted, false, 'so the note stays');
  assert.equal(await applyEvent(pool, event({ id: 130, title: 'Handed over', ownerId: BOB.id })), 'applied');
  assert.equal((await rowOf(1, NOTE)).owner_id, BOB.id, 'a newer event writes every column, the owner too: with the old one, Ada would still find a note that is Bob\'s now');
  assert.equal(await applyEvent(pool, { ...event(), type: 'note.archived' }), 'ignored', 'an unknown type');
  assert.equal(await applyEvent(pool, event({ id: 50, type: 'note.deleted', noteId: '22222222-2222-4222-8222-222222222222' })), 'applied', 'a delete for a note never seen leaves a tombstone');
  assert.ok((await rowOf(1, '22222222-2222-4222-8222-222222222222')).deleted);
});

test('every event goes to the live generation and to the one being built', T, async () => {
  await createGenerationTable(pool, 2);
  await pool.query("INSERT INTO search_generations (generation, status) VALUES (2, 'building'), (3, 'retired')");
  await createGenerationTable(pool, 3);
  const worked = await releasedWithError(pool, () => applyEvent(pool, event({ id: 200, title: 'Both', body: 'generations' })));
  assert.deepEqual(worked, [false], 'an event applied gives its client back with no error, client.release(), so the pool can lend it out again');
  assert.equal((await rowOf(1, NOTE))?.title, 'Both', 'the live generation has it');
  assert.equal((await rowOf(2, NOTE))?.title, 'Both', 'the building generation has it');
  assert.equal(await rowOf(3, NOTE), undefined, 'a retired generation takes no writes');
  await pool.query(`INSERT INTO ${docsTable(2)} (note_id, owner_id, title, version) VALUES ($1, $2, 'Newer', 300) ON CONFLICT (note_id) DO UPDATE SET title = 'Newer', version = 300`, [NOTE, ADA.id]);
  assert.equal(await applyEvent(pool, event({ id: 250, title: 'Middle', body: 'x' })), 'applied', 'it changed the live generation');
  assert.equal((await rowOf(1, NOTE)).title, 'Middle');
  assert.equal((await rowOf(2, NOTE)).title, 'Newer', 'each generation keeps its own newest version');
  const other = '33333333-3333-4333-8333-333333333333';
  await pool.query(`INSERT INTO ${docsTable(1)} (note_id, owner_id, title, version) VALUES ($1, $2, 'Live is newer', 500)`, [other, ADA.id]);
  assert.equal(await applyEvent(pool, event({ id: 450, noteId: other, title: 'Older', body: 'x' })), 'applied', 'it changed only the building generation: that counts as applied too');
  assert.equal((await rowOf(1, other)).title, 'Live is newer');
  assert.equal((await rowOf(2, other)).title, 'Older');
  // One transaction: an event one generation refuses leaves no trace in the other.
  for (const [refuses, keeps] of [[2, 1], [1, 2]]) {
    const noteId = `4444444${refuses}-4444-4444-8444-444444444444`;
    await pool.query(`ALTER TABLE ${docsTable(refuses)} ADD CONSTRAINT refuse_poison CHECK (title <> 'Poison')`);
    const failed = await releasedWithError(pool, () => assert.rejects(applyEvent(pool, event({ id: 700 + refuses, noteId, title: 'Poison' })), /refuse_poison/, `generation ${refuses} refuses the write`));
    assert.deepEqual(failed, [true], 'an event that fails gives its client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
    await assert.rejects(applyEvent(rollbackFails(), event({ id: 710 + refuses, noteId, title: 'Poison' })), /refuse_poison/, "when ROLLBACK fails too, throw the error that made you roll back, not ROLLBACK's");
    await pool.query(`ALTER TABLE ${docsTable(refuses)} DROP CONSTRAINT refuse_poison`);
    assert.equal(await rowOf(keeps, noteId), undefined, `generation ${keeps} doesn't keep an event generation ${refuses} refused: write every generation in one transaction`);
  }
  assert.equal((await searchStatus(pool)).lastEventId, '450', 'and the progress doesn\'t move past a refused event');
  // A reindex cleans up generation 2 just after an event read that it's being built. The cleanup must
  // wait for the event: if it dropped the table first, the event would fail.
  let cleanup;
  const cleaner = await pool.connect();
  const cleanUp = async () => {
    const { rows: [{ pid }] } = await cleaner.query('SELECT pg_backend_pid() AS pid');
    let over = false;
    cleanup = cleaner.query(`BEGIN; DELETE FROM search_generations WHERE generation = 2; DROP TABLE ${docsTable(2)}; COMMIT`).finally(() => { over = true; });
    cleanup.catch(() => {}); // awaited below
    const blocked = async () => (await pool.query("SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'", [pid])).rows.length > 0;
    for (let i = 0; i < 500 && !over && !(await blocked()); i++) await sleep(5);
  };
  try {
    const during = await applyEvent(afterGenerationsRead(cleanUp), event({ id: 800, title: 'During a cleanup' })).catch((err) => err.message);
    assert.equal(during, 'applied', 'an event that has read which generations take writes, and then a reindex deletes one: read them FOR KEY SHARE, so the reindex waits until the event commits');
    await cleanup;
  } finally {
    cleaner.release(true);
  }
  assert.equal((await rowOf(1, NOTE)).title, 'During a cleanup');
});

test('the status says how far the index has got, and its lag', T, async () => {
  assert.deepEqual(await searchStatus(pool), { live: 1, building: null, lastEventId: null, lastEventAt: null, appliedAt: null, lagMs: null });
  const at = '2027-09-20T10:00:00.000Z';
  await applyEvent(pool, event({ id: 400, at }), { now: () => new Date('2027-09-20T10:00:00.250Z') });
  await applyEvent(pool, event({ id: 390, at: '2027-09-20T09:59:59.000Z' }), { now: () => new Date('2027-09-20T10:00:05.000Z') });
  await applyEvent(pool, event({ id: 400, at }), { now: () => new Date('2027-09-20T10:00:09.000Z') });
  assert.deepEqual(await searchStatus(pool), {
    live: 1, building: null, lastEventId: '400', lastEventAt: at, appliedAt: '2027-09-20T10:00:00.250Z', lagMs: 250,
  }, 'the newest event applied: an older one that arrives late, or a repeat of the newest, doesn\'t move the progress');
  const server = createSearchApp({ pool }).listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/search/status`);
    assert.equal((await res.json()).lagMs, 250, 'GET /search/status answers the same');
  } finally {
    server.close();
  }
  // A reindex already wrote this note as of event 410, and then the event itself arrives.
  await pool.query(`INSERT INTO ${docsTable(1)} (note_id, owner_id, title, version) VALUES ($1, $2, 'From the backfill', 410) ON CONFLICT (note_id) DO UPDATE SET version = 410`, [NOTE, ADA.id]);
  assert.equal(await applyEvent(pool, event({ id: 410 })), 'unchanged');
  assert.equal((await searchStatus(pool)).lastEventId, '410', 'the newest event so far moves the progress even when it changes nothing, or the status would stand still after a reindex');
});

// --- Step 8: ranked search ----------------------------------------------------------------------

async function library(p) {
  const docs = [
    ['Search engines', 'An inverted index maps each word to the notes that contain it. Search engines rank with BM25.'],
    ['Cooking', 'Search the market for ripe tomatoes. Index cards hold the recipes.'],
    ['Index cards', 'Index cards, index cards, index cards: I keep every index card in a box.'],
    ['Running notes', 'I ran five kilometers. Running in the rain, then runs on Sunday.'],
    ['Moby Dick', 'Call me Ishmael. The white whale swam on; a whale, white as snow.'],
    ['Whales', 'Blue whales are the largest animals. The whale song carries far.'],
    ['Same words', 'search ranking'],
    ['Same words', 'search ranking'],
    ['XSS test', 'search <img src=x onerror=alert(1)> & "quotes"'],
    ['Jargon', 'A state-of-the-art search engine, at https://example.com/search.'],
  ];
  const created = [];
  for (const [title, body] of docs) created.push(await p.notes.create({ title, body, tags: ['lib'], ...owned(ADA) }));
  await p.notes.create({ title: 'Bob\'s search notes', body: 'Bob searches for search, search and search.', ...owned(BOB) });
  const deleted = await p.notes.create({ title: 'Deleted search', body: 'search search search whale', ...owned(ADA) });
  await p.notes.remove(deleted.id, owned(ADA));
  await p.flush();
  return created;
}

test('search ranks an owner\'s notes by BM25, a title word counting twice', T, async () => {
  const p = await pipeline();
  try {
    await library(p);
    for (const q of ['search', 'index cards', 'whale', 'white whale', 'running', 'search ranking', 'search whale index', 'Ishmael', 'state-of-the-art', 'example.com', 'whale whales']) {
      const want = await expected(ADA.id, q);
      const got = await searchNotes(pool, { ownerId: ADA.id, q, limit: 50, offset: 0 });
      checkRanking(`q=${q}`, got, want);
      assert.equal(got.total, want.length, `q=${q}: total counts every match`);
    }
    const bob = await searchNotes(pool, { ownerId: BOB.id, q: 'search', limit: 10, offset: 0 });
    assert.equal(bob.total, 1, 'Bob sees only his own note');
    checkRanking('Bob\'s search', bob, await expected(BOB.id, 'search'));
    // Two reindexes finish just after a search read which generation is live: the table it was sent to is gone.
    const moved = afterGenerationsRead(async () => {
      await createGenerationTable(pool, 2);
      await pool.query(`INSERT INTO ${docsTable(2)} SELECT * FROM ${docsTable(1)}; DROP TABLE ${docsTable(1)};
        DELETE FROM search_generations; INSERT INTO search_generations (generation, status) VALUES (2, 'live')`);
    });
    const late = await searchNotes(moved, { ownerId: ADA.id, q: 'whale', limit: 50, offset: 0 }).catch((err) => assert.fail(`a search whose table was dropped just after it read the pointer must read the pointer again: run the query inside onLiveTable. It failed with: ${err.message}`));
    checkRanking('a search that began just before a swap', late, await expected(ADA.id, 'whale'));
  } finally {
    await p.stop();
  }
});

test('web-search syntax: every word, "a phrase", -not and or; stems match; stop words alone match nothing', T, async () => {
  const p = await pipeline();
  try {
    const notes = await library(p);
    const ids = (r) => r.results.map((x) => x.noteId).sort();
    const find = (q) => searchNotes(pool, { ownerId: ADA.id, q, limit: 50, offset: 0 });
    for (const q of ['"white whale"', 'whale -white', 'tomatoes or Ishmael', 'runs', 'search -"index cards"', '"index card"']) {
      const want = await expected(ADA.id, q);
      checkRanking(`q=${q}`, await find(q), want);
    }
    // What people paste: a lone dash between words is a "not", as before; a divider, a table's rule or a
    // NUL character isn't part of the query. Dashes inside a word stay, and Postgres makes a phrase of it.
    checkRanking('q=whale - white', await find('whale - white'), await expected(ADA.id, 'whale -white'));
    for (const [q, same] of [[`whale ${'-'.repeat(40)}`, 'whale'], [`${'|---'.repeat(12)}| whale`, 'whale'], ['--whale', 'whale'], ['white\u0000whale', 'white whale'], [`whale ${'-'.repeat(40)} -white`, 'whale -white'], ['rain--Sunday', '"rain Sunday"']]) {
      const got = await find(q).catch((err) => assert.fail(`q=${JSON.stringify(q)} failed with "${err.message}": pass q through cleanQuery first`));
      checkRanking(`q=${JSON.stringify(q)}`, got, await expected(ADA.id, same));
      assert.deepEqual((await searchNotes(pool, { ownerId: ADA.id, q, limit: 10, offset: 20 })).total, got.total, `q=${JSON.stringify(q)}: and the same total on a page past the end`);
    }
    assert.deepEqual(ids(await find('run')), [notes[3].id], '"run" finds "running" and "runs", which stem to "run" ("ran" doesn\'t)');
    assert.equal((await find('the and of')).total, 0, 'stop words alone match nothing');
    assert.equal((await find('zebra')).total, 0);
    for (const q of ['-white', 'whale or -white']) {
      for (const offset of [0, 20]) {
        assert.equal((await searchNotes(pool, { ownerId: ADA.id, q, limit: 10, offset })).total, 0, `q=${q}, offset ${offset}: a query with no word to score ranks nothing, on every page`);
      }
    }
  } finally {
    await p.stop();
  }
});

test('results carry the title and a snippet, with matches marked and everything else escaped', T, async () => {
  const p = await pipeline();
  try {
    await library(p);
    const { results } = await searchNotes(pool, { ownerId: ADA.id, q: 'xss search', limit: 1, offset: 0 });
    const [r] = results;
    assert.equal(r.title, '<mark>XSS</mark> test');
    assert.ok(r.snippet.includes('<mark>search</mark>'), `the snippet marks the match: ${r.snippet}`);
    assert.ok(!r.snippet.includes('<img'), `the note's own HTML must come back escaped, never as markup: ${r.snippet}`);
    assert.ok(r.snippet.includes('&lt;img src=x onerror=alert(1)&gt;') && r.snippet.includes('&amp;') && r.snippet.includes('&quot;quotes'), `escaped as text: ${r.snippet}`);
    assert.deepEqual(r.tags, ['lib']);
    const { results: [blue] } = await searchNotes(pool, { ownerId: ADA.id, q: 'whale animals', limit: 1, offset: 0 });
    assert.match(blue.snippet, /<mark>whales<\/mark>/, 'a search for "whale" marks "whales" too: give ts_headline the english configuration, as the index has');
    const whale = (await searchNotes(pool, { ownerId: ADA.id, q: 'whale', limit: 10, offset: 0 })).results.find((x) => x.title.startsWith('Moby'));
    assert.match(whale.snippet, /<mark>whale<\/mark>/);
    await p.notes.create({ title: 'A rather long title of thirteen words, none of them the word we seek', body: 'Here is the needle.', ...owned(ADA) });
    await p.notes.create({ title: 'Control \u0002 haystack', body: 'before \u0003 middle \u0002 haystack after', ...owned(ADA) });
    await p.notes.create({ title: 'It\'s <img src=x onerror=alert(1)> \u0003 barns & fields', body: 'before \u0003 the haymow after', ...owned(ADA) });
    await p.notes.create({ title: 'A long note', body: `${'some words before it '.repeat(100)}barnacle${' and more words after it'.repeat(100)}`, ...owned(ADA) });
    await p.flush();
    const [long] = (await searchNotes(pool, { ownerId: ADA.id, q: 'needle', limit: 1, offset: 0 })).results;
    assert.equal(long.title, 'A rather long title of thirteen words, none of them the word we seek', 'the whole title, even a long one with no match in it');
    // Without its <mark>word</mark> pairs, a result must hold no < or > at all: no markup of the note's
    // own, and no mark without its partner.
    const bare = (html) => html.replace(/<mark>([^<>]*)<\/mark>/g, '$1');
    const [html] = (await searchNotes(pool, { ownerId: ADA.id, q: 'haymow', limit: 1, offset: 0 })).results;
    assert.ok(!/[<>]/.test(bare(html.title)), `the title is the note's own text too: pass it through toHighlight, or a note's title runs its script in the page: ${html.title}`);
    assert.ok(html.title.includes('It&#39;s &lt;img') && html.title.includes('&amp;'), `the title comes back whole, escaped as text: ${html.title}`);
    assert.ok(!/[<>]/.test(bare(html.snippet)), `every <mark> has its </mark>, and the note's own U+0003 makes neither: ${html.snippet}`);
    const [whole] = (await searchNotes(pool, { ownerId: ADA.id, q: 'barnacle', limit: 1, offset: 0 })).results;
    assert.ok(whole.snippet.includes('<mark>barnacle</mark>') && whole.snippet.length < 600, `the snippet is a fragment around the match, not the whole body: it has ${whole.snippet.length} characters. Pass the body through ts_headline with HEADLINE_OPTIONS`);
    const [ctl] = (await searchNotes(pool, { ownerId: ADA.id, q: 'haystack', limit: 1, offset: 0 })).results;
    assert.equal(ctl.snippet.match(/<mark>/g)?.length, 1, `the note's own control characters must not become marks: ${ctl.snippet}`);
    assert.match(ctl.snippet, /<mark>haystack<\/mark>/);
    assert.equal(ctl.title.match(/<mark>/g)?.length, 1, `the title's control characters must not become marks either: ${ctl.title}`);
  } finally {
    await p.stop();
  }
});

test('pages: limit and offset walk the ranking, and total stays the same', T, async () => {
  const p = await pipeline();
  try {
    for (let i = 0; i < 23; i++) await p.notes.create({ title: `Note ${String(i).padStart(2, '0')}`, body: `paging ${'word '.repeat(i % 5)}test`, ...owned(ADA) });
    await p.flush();
    const want = await expected(ADA.id, 'paging');
    // The order mustn't depend on the plan Postgres picks: the second pool turns off the joins that
    // happen to keep the page's order, so an order only the plan gave shows.
    const hashJoins = new pg.Pool({ connectionString: searchUrl, options: '-c enable_nestloop=off -c enable_mergejoin=off' });
    try {
      for (const [plans, db] of [['default plans', pool], ['hash joins', hashJoins]]) {
        const seen = [];
        for (let offset = 0; offset < 30; offset += 10) {
          const page = await searchNotes(db, { ownerId: ADA.id, q: 'paging', limit: 10, offset });
          assert.equal(page.total, 23, `${plans}, offset ${offset}: total is every match, not the page's size`);
          seen.push(...page.results.map((r) => r.noteId));
        }
        assert.deepEqual(seen, want.map(([id]) => id), `${plans}: three pages, in ranking order, with no repeats or gaps`);
      }
    } finally {
      await hashJoins.end();
    }
    const past = await searchNotes(pool, { ownerId: ADA.id, q: 'paging', limit: 10, offset: 40 });
    assert.deepEqual(past, { total: 23, results: [] }, 'a page past the end is empty, with the total');
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'paging' })).results.length, 10, 'without limit and offset, the first ten');

    const server = createSearchApp({ pool }).listen(0);
    const get = (qs, user = ADA.id) => fetch(`http://127.0.0.1:${server.address().port}/search?${qs}`, { headers: user ? { 'x-user-id': user } : {} });
    try {
      assert.equal((await get('q=paging', null)).status, 401);
      for (const bad of ['q=', 'limit=5', 'q=paging&limit=0', 'q=paging&limit=51', 'q=paging&offset=-1', 'q=paging&offset=1001', 'q=paging&limit=ten', `q=${'a'.repeat(201)}`, `q=${'-+'.repeat(40)}paging`]) {
        assert.equal((await get(bad)).status, 400, bad);
      }
      for (const fine of [`q=paging+${'-'.repeat(40)}`, 'q=paging%00']) assert.equal((await (await get(fine)).json()).total, 23, fine);
      assert.equal((await (await get(`q=paging&owner=${ADA.id}&ownerId=${ADA.id}`, BOB.id)).json()).total, 0, 'only X-User-Id says whose notes to search');
      const first = await (await get('q=paging&limit=20')).json();
      assert.equal(first.results.length, 20);
      assert.equal(first.nextOffset, 20);
      const last = await (await get('q=paging&limit=20&offset=20')).json();
      assert.equal(last.results.length, 3);
      assert.equal(last.nextOffset, null, 'no next page after the last');
      // A search with more matches than MAX_OFFSET lets anyone page through.
      await pool.query(`INSERT INTO ${docsTable(1)} (note_id, owner_id, title, tsv, len, version) SELECT gen_random_uuid(), $1, 'Deep', to_tsvector('english', 'Deep'), 1, 1 FROM generate_series(1, 1100)`, [BOB.id]);
      const offsets = [];
      for (const offset of [950, 1000]) offsets.push((await (await get(`q=deep&limit=50&offset=${offset}`, BOB.id)).json()).nextOffset);
      assert.deepEqual(offsets, [1000, null], 'the page at the largest offset allowed has no next one, though more notes match: following it would answer 400');
    } finally {
      server.close();
    }
  } finally {
    await p.stop();
  }
});

test('deleted notes and other owners\' notes neither match nor count in the statistics', T, async () => {
  const p = await pipeline();
  try {
    await library(p);
    // Bob's note and Ada's deleted note both say "search" many times. If either counted in Ada's
    // statistics, the number of notes, their average length or the term's df would change her scores.
    checkRanking('q=search', await searchNotes(pool, { ownerId: ADA.id, q: 'search', limit: 50, offset: 0 }), await expected(ADA.id, 'search'));
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${docsTable(1)} WHERE deleted`);
    assert.equal(rows[0].n, 1, 'the deleted note is a tombstone in the index');
  } finally {
    await p.stop();
  }
});

// --- Step 9: reindex with no downtime -----------------------------------------------------------

// Wraps the notes pool so the test can check when the reindex's snapshot begins: it records whether
// the new generation was already marked building when the snapshot transaction started.
function watchedNotesPool() {
  const seen = [];
  return {
    seen,
    connect: async () => {
      const client = await notesPool.connect();
      const query = client.query.bind(client);
      let first = true;
      client.query = async (...args) => {
        const sql = typeof args[0] === 'string' ? args[0] : args[0].text;
        if (first && /^\s*BEGIN/i.test(sql)) {
          first = false;
          const { rows } = await pool.query("SELECT generation FROM search_generations WHERE status = 'building'");
          seen.push(rows.length === 1 ? 'building first' : 'snapshot first');
        }
        return query(...args);
      };
      return client;
    },
    query: (...args) => notesPool.query(...args),
  };
}

// Wraps the search pool so the test can deliver an event just before the reindex creates the new
// generation's table.
function eventBeforeCreate(deliver) {
  let done = false;
  const before = async (args) => {
    const sql = typeof args[0] === 'string' ? args[0] : args[0].text;
    if (!done && /^\s*CREATE TABLE/i.test(sql)) {
      done = true;
      await deliver();
    }
  };
  return {
    query: async (...args) => { await before(args); return pool.query(...args); },
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (...args) => { await before(args); return client.query(...args); },
        release: (...args) => client.release(...args),
      };
    },
  };
}

test('reindex rebuilds the index from the notes database, and swaps it in', T, async () => {
  const p = await pipeline({ consume: false }); // nothing consumes: the live index stays empty
  try {
    const made = [];
    for (let i = 0; i < 40; i++) made.push(await p.notes.create({ title: `Book ${i}`, body: i % 2 ? 'odd chapter' : 'even chapter', tags: [`t${i % 3}`], ...owned(i % 4 ? ADA : BOB) }));
    await p.notes.update(made[0].id, { title: 'Book zero, revised' }, owned(BOB));
    await p.notes.remove(made[1].id, owned(ADA));
    for (let i = 0; i < 3; i++) await p.notes.remove((await p.notes.create({ title: 'Also gone', body: 'chapter', ...owned(ADA) })).id, owned(ADA));
    await notesPool.query("INSERT INTO notes (title, body) VALUES ('No owner', 'chapter')"); // only admins can see it
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'chapter', limit: 50, offset: 0 })).total, 0, 'the live index is empty to start with');
    // A later chapter adds event types that name a note without taking its row lock (Chapter 36's
    // attachment.uploaded). Only note events may count as a note's version.
    const { rows: [{ typeCheck }] } = await notesPool.query("SELECT pg_get_constraintdef(oid) AS \"typeCheck\" FROM pg_constraint WHERE conname = 'outbox_type_check'");
    await notesPool.query('ALTER TABLE outbox DROP CONSTRAINT outbox_type_check');
    await notesPool.query("INSERT INTO outbox (note_id, owner_id, type, payload) VALUES ($1, $2, 'other.event', '{}')", [made[0].id, BOB.id]);
    const watched = watchedNotesPool();
    let midway = 'not delivered';
    const deliver = async () => {
      midway = await applyEvent(pool, event({ id: 9_000_000, noteId: '55555555-5555-4555-8555-555555555555', title: 'Arrives mid-reindex' })).catch((err) => err.message);
    };
    const result = await reindex({ pool: eventBeforeCreate(deliver), notesPool: watched, batchSize: 7 });
    assert.deepEqual(result, { generation: 2, notes: 39 }, 'generation 2, with the 39 notes that have an owner');
    assert.deepEqual(watched.seen, ['building first'], 'mark the new generation building before the snapshot starts, or events in between are lost');
    assert.equal(midway, 'applied', 'an event that arrives while the reindex creates its table still applies: mark the generation building only once its table exists');
    const { rows: [upkeep] } = await pool.query("SELECT last_vacuum IS NOT NULL AS vacuumed, last_analyze IS NOT NULL AS analyzed FROM pg_stat_user_tables WHERE relname = 'search_docs_2'");
    assert.deepEqual({ ...upkeep }, { vacuumed: true, analyzed: true }, 'the reindex runs VACUUM (ANALYZE) on the new table');
    const { rows: [after] } = await pool.query("SELECT reltuples::int AS counted, relallvisible > 0 AS visible, (SELECT count(*)::int FROM search_docs_2) AS stored, (SELECT count(*)::int FROM search_docs_2 WHERE deleted) AS tombstones FROM pg_class WHERE oid = 'search_docs_2'::regclass");
    assert.equal(after.tombstones, 4, 'every note deleted before the snapshot gets its tombstone');
    assert.deepEqual([after.counted, after.visible], [after.stored, true], 'after the backfill, not before it: on an empty table, VACUUM (ANALYZE) counts no rows and marks no page all-visible');
    assert.deepEqual(await searchStatus(pool).then((s) => [s.live, s.building]), [2, null]);
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'chapter', limit: 50, offset: 0 })).total, 29);
    checkRanking('after the reindex', await searchNotes(pool, { ownerId: BOB.id, q: 'even chapter revised', limit: 50, offset: 0 }), await expected(BOB.id, 'even chapter revised'));
    const row = await rowOf(2, made[0].id);
    const { rows: [{ newest }] } = await notesPool.query("SELECT max(id)::text AS newest FROM outbox WHERE note_id = $1 AND type LIKE 'note.%'", [made[0].id]);
    assert.equal(row.version, newest, 'each note carries the id of its newest note event as its version, not that of a newer event of another type');
    await notesPool.query("DELETE FROM outbox WHERE type = 'other.event'");
    await notesPool.query(`ALTER TABLE outbox ADD CONSTRAINT outbox_type_check ${typeCheck}`);
    const gone = await rowOf(2, made[1].id);
    const { rows: [{ deletedAt }] } = await notesPool.query("SELECT max(id)::text AS \"deletedAt\" FROM outbox WHERE note_id = $1 AND type = 'note.deleted'", [made[1].id]);
    assert.ok(gone?.deleted && gone.version === deletedAt, 'a note deleted before the snapshot gets a tombstone, at its delete\'s event id');
    const { rows: [old] } = await notesPool.query("SELECT * FROM outbox WHERE note_id = $1 AND type = 'note.created'", [made[1].id]);
    const resent = { v: 1, id: String(old.id), type: old.type, noteId: old.note_id, ownerId: old.owner_id, at: old.created_at.toISOString(), note: old.payload };
    assert.equal(await applyEvent(pool, resent), 'unchanged', 'an old event for it, delivered again after the reindex, can\'t bring it back');
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'odd chapter', limit: 50, offset: 0 })).results.some((r) => r.noteId === made[1].id), false);
    const { rows: gens } = await pool.query('SELECT generation, status FROM search_generations ORDER BY generation');
    assert.deepEqual(gens.map((g) => [g.generation, g.status]), [[1, 'retired'], [2, 'live']], 'the old generation is retired, not dropped: a search that began before the swap may still read it');
    assert.ok(await pool.query(`SELECT 1 FROM ${docsTable(1)} LIMIT 1`), 'its table is still there');

    await reindex({ pool, notesPool, batchSize: 100 });
    const { rows: gens3 } = await pool.query('SELECT generation, status FROM search_generations ORDER BY generation');
    assert.deepEqual(gens3.map((g) => [g.generation, g.status]), [[2, 'retired'], [3, 'live']], 'the next reindex drops what the last one retired');
    const { rows: tables } = await pool.query("SELECT tablename FROM pg_tables WHERE tablename LIKE 'search\\_docs\\_%' ORDER BY 1");
    assert.deepEqual(tables.map((r) => r.tablename), ['search_docs_2', 'search_docs_3'], 'with its table');
  } finally {
    await p.stop();
  }
});

test('writes during the backfill reach the new generation, and the snapshot never overwrites them', T, async () => {
  const p = await pipeline();
  try {
    const made = [];
    for (let i = 0; i < 60; i++) made.push(await p.notes.create({ title: `Draft ${i}`, body: 'first version', ...owned(ADA) }));
    await p.flush();
    const byId = [...made].sort((a, b) => (a.id < b.id ? -1 : 1));
    const early = byId[2]; // in the snapshot's first batch: written before the hook below runs
    const late = byId[55]; // in its last batch: the event arrives before the backfill reaches it
    const doomed = byId[40];
    let added;
    let batches = 0;
    const result = await reindex({
      pool, notesPool, batchSize: 10,
      hook: async (stage) => {
        if (stage === 'building') {
          await p.notes.update(byId[30].id, { body: 'changed between the building mark and the snapshot' }, owned(ADA));
          await p.flush();
        }
        if (stage === 'batch' && ++batches === 1) {
          await p.notes.update(early.id, { body: 'second version, after the snapshot' }, owned(ADA));
          await p.notes.update(late.id, { body: 'second version, after the snapshot' }, owned(ADA));
          await p.notes.remove(doomed.id, owned(ADA));
          added = await p.notes.create({ title: 'Born during the backfill', body: 'new', ...owned(ADA) });
          await p.flush();
          const live = await liveGeneration(pool);
          assert.equal(live, 1, 'the old generation is live until the swap');
        }
      },
    });
    assert.equal(result.generation, 2);
    const live = await liveGeneration(pool);
    assert.equal(live, 2);
    assert.equal((await rowOf(live, early.id)).body, 'second version, after the snapshot', 'an update after the snapshot, to a note already backfilled');
    assert.equal((await rowOf(live, late.id)).body, 'second version, after the snapshot', 'an update the snapshot predates: its older copy must not overwrite it');
    assert.equal((await rowOf(live, byId[30].id)).body, 'changed between the building mark and the snapshot');
    assert.ok((await rowOf(live, doomed.id))?.deleted, 'a delete after the snapshot leaves a tombstone the backfill can\'t undo');
    assert.equal((await rowOf(live, added.id))?.title, 'Born during the backfill', 'a note created during the backfill');
    const { rows: [{ n }] } = await pool.query(`SELECT count(*)::int AS n FROM ${docsTable(live)} WHERE NOT deleted`);
    assert.equal(n, 60, 'every live note, once');
  } finally {
    await p.stop();
  }
});

test('searches keep answering, with every note, all through a reindex', T, async () => {
  const p = await pipeline();
  try {
    for (let i = 0; i < 120; i++) await p.notes.create({ title: `Entry ${i}`, body: 'steady results', ...owned(ADA) });
    await p.flush();
    // Exactly one live generation whenever a transaction commits: a swap in two commits fails here.
    await pool.query(`CREATE OR REPLACE FUNCTION one_live() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (SELECT count(*) FROM search_generations WHERE status = 'live') <> 1 THEN
          RAISE EXCEPTION 'no live generation at commit: swap in one transaction';
        END IF;
        RETURN NULL;
      END $$`);
    await pool.query('CREATE CONSTRAINT TRIGGER one_live AFTER INSERT OR UPDATE ON search_generations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION one_live()');
    let searching = true;
    const totals = [];
    const errors = [];
    const searcher = (async () => {
      while (searching) {
        try {
          totals.push((await searchNotes(pool, { ownerId: ADA.id, q: 'steady', limit: 5, offset: 0 })).total);
        } catch (err) {
          errors.push(err.message);
        }
        await sleep(1);
      }
    })();
    try {
      await reindex({ pool, notesPool, batchSize: 5, hook: async () => { await sleep(15); } });
      await sleep(20);
    } finally {
      searching = false;
      await searcher;
    }
    assert.deepEqual(errors, [], 'no search failed');
    assert.ok(totals.length >= 10, `searches ran during the reindex (${totals.length})`);
    assert.ok(totals.every((n) => n === 120), `every search found all 120 notes; totals seen: ${[...new Set(totals)].join(', ')}. Swap only when the new generation is complete.`);
  } finally {
    await p.stop();
  }
});

// The search pool, for a reindex whose process dies once it has run `left` statements: no later one gets
// through, no ROLLBACK and no unlock either, and each connection it gives back is closed.
function dyingPool(left) {
  const life = { over: false, last: '' };
  const run = (query) => (...args) => {
    if (left === 0) {
      life.over = true;
      return Promise.reject(new Error('the process died'));
    }
    left -= 1;
    life.last = String(args[0]?.text ?? args[0]).replace(/\s+/g, ' ').trim().slice(0, 60);
    return query(...args);
  };
  return {
    life,
    query: run(pool.query.bind(pool)),
    connect: async () => {
      const client = await pool.connect();
      return { query: run(client.query.bind(client)), release: () => client.release(true) };
    },
  };
}

// How many advisory locks sessions hold in the search database.
async function advisoryLocks() {
  const { rows: [{ n }] } = await pool.query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())");
  return n;
}

test('one reindex at a time, and one that crashed is cleaned up by the next', T, async () => {
  const p = await pipeline();
  try {
    for (let i = 0; i < 30; i++) await p.notes.create({ title: `Item ${i}`, body: 'reindex me', ...owned(ADA) });
    await p.flush();
    let release;
    const held = new Promise((r) => { release = r; });
    let paused;
    const pausedAt = new Promise((r) => { paused = r; });
    const first = reindex({ pool, notesPool, batchSize: 10, hook: async (stage) => { if (stage === 'batch') { paused(); await held; } } });
    try {
      await Promise.race([pausedAt, first.then(() => assert.fail('the reindex never reached its first batch'))]);
      await assert.rejects(reindex({ pool, notesPool }), (err) => err.code === 'reindex_running', 'a second reindex while one runs is refused, with code reindex_running');
    } finally {
      release();
    }
    await first;
    assert.equal(await advisoryLocks(), 0, 'the reindex released its lock');
    let fromNotes;
    const fromSearch = await releasedWithError(pool, async () => {
      fromNotes = await releasedWithError(notesPool, () => assert.rejects(reindex({ pool, notesPool, batchSize: 10, hook: async (stage) => { if (stage === 'batch') throw new Error('crashed'); } }), /crashed/));
    });
    assert.equal(await advisoryLocks(), 0, 'a reindex that fails still releases its lock: unlock in a finally');
    assert.equal(fromSearch.at(-1), true, 'a reindex that fails gives its lock\'s connection back last, with the error, lock.release(err), so the pool closes it: one whose unlock failed would still hold the lock');
    assert.deepEqual(fromNotes, [true], 'readNotesSnapshot gives its client back with the error when a batch fails');
    assert.equal((await searchStatus(pool)).building, 3, 'the reindex that crashed left its half-built generation behind');
    // While this reindex runs, the test borrows the connection the pool hands out next: a lock taken
    // through the pool, not on a connection of its own, would be left behind on it.
    let borrowed;
    let result;
    const worked = await releasedWithError(pool, async () => {
      result = await reindex({ pool, notesPool, batchSize: 50, hook: async (stage) => { if (stage === 'building') borrowed ??= await pool.connect(); } });
    });
    borrowed?.release();
    assert.equal(worked.at(-1), false, 'a reindex that works gives its lock\'s connection back last, with no error, so the pool can lend it out again');
    assert.equal(await advisoryLocks(), 0, 'no connection still holds the lock: take it, and release it, on one connection of its own');
    assert.equal(result.generation, 3, 'the leftover is dropped, and the next number after the highest remaining one is used');
    const { rows } = await pool.query('SELECT generation, status FROM search_generations ORDER BY generation');
    assert.deepEqual(rows.map((g) => [g.generation, g.status]), [[2, 'retired'], [3, 'live']]);
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'reindex', limit: 1, offset: 0 })).total, 30);
    // A swap that fails gives back the client it ran on with the error, and so does the lock's
    // connection. The swap may run on a client of its own or on the lock's connection: both work.
    const clients = []; // what the test saw of each client the reindex took from swapFails
    const isSwap = (sql) => /\bUPDATE\s+search_generations\b/i.test(sql);
    const swapFails = {
      query: (...args) => (isSwap(String(args[0]?.text ?? args[0])) ? Promise.reject(new Error('swap refused')) : pool.query(...args)),
      connect: async () => {
        const client = await pool.connect();
        const seen = { locked: false, refused: false, released: false, error: undefined };
        clients.push(seen);
        return {
          query: (...args) => {
            const sql = String(args[0]?.text ?? args[0]);
            if (/pg_(try_)?advisory_lock\b/i.test(sql)) seen.locked = true;
            if (isSwap(sql)) {
              seen.refused = true;
              return Promise.reject(new Error('swap refused'));
            }
            return client.query(...args);
          },
          release: (err) => {
            Object.assign(seen, { released: true, error: err });
            return client.release(err);
          },
        };
      },
    };
    await assert.rejects(reindex({ pool: swapFails, notesPool, batchSize: 50 }), /swap refused/);
    assert.ok(clients.some((c) => c.locked), 'the reindex takes its lock on a connection from pool.connect()');
    for (const c of clients.filter((c) => c.refused)) {
      assert.ok(c.released && c.error, 'a swap that fails gives the client it ran on back with the error, client.release(err), so the pool closes it');
    }
    for (const c of clients.filter((c) => c.locked)) {
      assert.ok(c.released && c.error, 'a reindex that fails gives its lock\'s connection back with the error too, lock.release(err)');
    }
    // The swap must not put an incomplete generation live. A note the backfill can't write stops the reindex.
    const before = await liveGeneration(pool);
    const refuse = async (stage) => {
      if (stage === 'building') await pool.query(`ALTER TABLE ${docsTable((await searchStatus(pool)).building)} ADD CONSTRAINT refuse_item CHECK (title <> 'Item 7')`);
    };
    await assert.rejects(reindex({ pool, notesPool, batchSize: 50, hook: refuse }), /refuse_item/, 'a note that can\'t be written fails the reindex: swapping without it would lose it from every search');
    assert.equal(await liveGeneration(pool), before, 'and the old generation stays live');
    // Its lock's connection dies while it backfills. Postgres frees the lock, so another reindex may
    // start, and drop the generation this one is building.
    const own = watched(servicePool(searchUrl, { name: 'search', log: () => {} }));
    const loseLock = async (stage) => {
      if (stage === 'building') await pool.query("SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())");
    };
    try {
      await assert.rejects(reindex({ pool: own, notesPool, batchSize: 50, hook: loseLock }), 'a reindex that lost its lock must fail, not swap: run the swap on the lock\'s own connection');
    } finally {
      own.end().catch(() => {}); // not awaited: it waits for a client the reindex didn't give back
    }
    assert.equal(await liveGeneration(pool), before, 'a reindex that lost its lock leaves the live generation as it was');
    const removeRow = async (stage) => {
      if (stage === 'building') await pool.query("DELETE FROM search_generations WHERE status = 'building'");
    };
    await assert.rejects(reindex({ pool, notesPool, batchSize: 50, hook: removeRow }), 'the generation it was building is gone: check that the swap changed one row, and throw if it didn\'t');
    assert.equal(await liveGeneration(pool), before, 'and roll back, so the old generation stays live');
    // The process dies after its first statement, then after its second, and so on. Until the next reindex
    // cleans up, every event and every search must still work. And the next one must start from an empty
    // table: a row left from the half-built generation would keep its old text, or its old analysis.
    await notesPool.query("DELETE FROM notes WHERE title <> 'Item 0'"); // fewer statements
    const breakOff = async (stage) => { if (stage === 'building') throw new Error('crashed'); };
    const found = async (q) => (await searchNotes(pool, { ownerId: ADA.id, q, limit: 1, offset: 0 }).catch((err) => err.message)).total;
    const leaveHalfBuilt = async () => {
      await reindex({ pool, notesPool, hook: breakOff }).catch(() => {});
      return docsTable((await searchStatus(pool)).building);
    };
    let halfBuilt = await leaveHalfBuilt();
    for (let statements = 1, over = true; over && statements < 100; statements++) {
      await pool.query(`INSERT INTO ${halfBuilt} (note_id, owner_id, title, version) VALUES (gen_random_uuid(), $1, 'Leftover', 1)`, [ADA.id]);
      const dying = dyingPool(statements);
      await reindex({ pool: dying, notesPool }).catch(() => {});
      over = dying.life.over;
      const took = await applyEvent(pool, event({ id: 8_000_000 + statements, title: 'Still findable' })).catch((err) => err.message);
      assert.equal(took, 'applied', `a reindex that died right after "${dying.life.last}" left an index that refuses every event. Delete a generation's row and drop its table in one transaction`);
      assert.equal(await found('findable'), 1, `searches still work after a reindex died right after "${dying.life.last}"`);
      halfBuilt = await leaveHalfBuilt();
      const { rows } = await pool.query(`SELECT 1 FROM ${halfBuilt} WHERE title = 'Leftover'`);
      assert.equal(rows.length, 0, `after a reindex died right after "${dying.life.last}", the next one filled a table that still held the old rows. Delete a generation's row and drop its table in one transaction`);
    }
  } finally {
    await p.stop();
  }
});
