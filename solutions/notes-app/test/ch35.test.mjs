import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createMemoryBus } from '../bus-memory.mjs';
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

before(async () => {
  const url = await freshDatabase('ch35');
  await migrate(url, { log: () => {} });
  notesPool = new pg.Pool({ connectionString: url });
  for (const user of [ADA, BOB]) await notesPool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  pool = new pg.Pool({ connectionString: await freshDatabase('ch35_search') });
});
after(async () => {
  await notesPool.end();
  await pool.end();
});
beforeEach(async () => {
  await notesPool.query('TRUNCATE outbox, notes CASCADE');
  const { rows } = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'search\\_%'");
  for (const { tablename } of rows) await pool.query(`DROP TABLE ${tablename} CASCADE`);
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
  const { rows: terms } = await notesPool.query("SELECT DISTINCT lexeme FROM unnest(to_tsvector('english', $1))", [q]);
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

// --- Step 1: the index follows the events -------------------------------------------------------

test('creates, updates and deletes reach the index through the outbox, the relay and the bus', T, async () => {
  const p = await pipeline();
  try {
    const plan = await p.notes.create({ title: 'Quarterly plan', body: 'Ship search before the holidays.', tags: ['work'], ...owned(ADA) });
    const gone = await p.notes.create({ title: 'Old idea', body: 'Something to forget.', ...owned(ADA) });
    await p.notes.update(plan.id, { body: 'Ship search and autocomplete before the holidays.' }, owned(ADA));
    await p.notes.remove(gone.id, owned(ADA));
    await p.flush();
    const live = await liveGeneration(pool);
    assert.equal(live, 1, 'migrateSearch makes generation 1, live');
    const row = await rowOf(live, plan.id);
    assert.ok(row, 'the note is in the live generation');
    assert.equal(row.body, 'Ship search and autocomplete before the holidays.', 'with its newest body');
    assert.deepEqual(row.tags, ['work']);
    const { rows: [{ newest }] } = await notesPool.query('SELECT max(id)::text AS newest FROM outbox WHERE note_id = $1', [plan.id]);
    assert.equal(row.version, newest, 'its version is the id of the newest event it reflects');
    assert.equal(row.tsv.includes("'autocomplet':"), true, `its tsvector holds the body's stemmed words: ${row.tsv}`);
    assert.match(row.tsv, /'quarter':1A/, 'and the title\'s, weighted A');
    assert.equal(row.len, TITLE_WEIGHT * 2 + 4, 'its length counts the title\'s 2 lexemes twice and the body\'s 4 once (stop words drop out)');
    const tomb = await rowOf(live, gone.id);
    assert.ok(tomb?.deleted, 'a deleted note leaves a tombstone row');
    assert.equal(tomb.tsv, '', 'with nothing left to match');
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
  assert.equal(await applyEvent(pool, event({ id: 120, type: 'note.created', title: 'Back', body: 'again' })), 'applied', 'a newer event can bring it back');
  assert.equal((await rowOf(1, NOTE)).deleted, false);
  assert.equal(await applyEvent(pool, { ...event(), type: 'note.archived' }), 'ignored', 'an unknown type');
  assert.equal(await applyEvent(pool, event({ id: 50, type: 'note.deleted', noteId: '22222222-2222-4222-8222-222222222222' })), 'applied', 'a delete for a note never seen leaves a tombstone');
  assert.ok((await rowOf(1, '22222222-2222-4222-8222-222222222222')).deleted);
});

test('every event goes to the live generation and to the one being built', T, async () => {
  await createGenerationTable(pool, 2);
  await pool.query("INSERT INTO search_generations (generation, status) VALUES (2, 'building'), (3, 'retired')");
  await createGenerationTable(pool, 3);
  await applyEvent(pool, event({ id: 200, title: 'Both', body: 'generations' }));
  assert.equal((await rowOf(1, NOTE))?.title, 'Both', 'the live generation has it');
  assert.equal((await rowOf(2, NOTE))?.title, 'Both', 'the building generation has it');
  assert.equal(await rowOf(3, NOTE), undefined, 'a retired generation takes no writes');
  await pool.query(`INSERT INTO ${docsTable(2)} (note_id, owner_id, title, version) VALUES ($1, $2, 'Newer', 300) ON CONFLICT (note_id) DO UPDATE SET title = 'Newer', version = 300`, [NOTE, ADA.id]);
  assert.equal(await applyEvent(pool, event({ id: 250, title: 'Middle', body: 'x' })), 'applied', 'it changed the live generation');
  assert.equal((await rowOf(1, NOTE)).title, 'Middle');
  assert.equal((await rowOf(2, NOTE)).title, 'Newer', 'each generation keeps its own newest version');
});

test('the status says how far the index has got, and its lag', T, async () => {
  assert.deepEqual(await searchStatus(pool), { live: 1, building: null, lastEventId: null, lastEventAt: null, appliedAt: null, lagMs: null });
  const at = '2027-09-20T10:00:00.000Z';
  await applyEvent(pool, event({ id: 400, at }), { now: () => new Date('2027-09-20T10:00:00.250Z') });
  await applyEvent(pool, event({ id: 390, at: '2027-09-20T09:59:59.000Z' }), { now: () => new Date('2027-09-20T10:00:05.000Z') });
  assert.deepEqual(await searchStatus(pool), {
    live: 1, building: null, lastEventId: '400', lastEventAt: at, appliedAt: '2027-09-20T10:00:00.250Z', lagMs: 250,
  }, 'the newest event applied: an older one that arrives late doesn\'t move the progress back');
  const server = createSearchApp({ pool }).listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/search/status`);
    assert.equal((await res.json()).lagMs, 250, 'GET /search/status answers the same');
  } finally {
    server.close();
  }
});

// --- Step 2: ranked search ----------------------------------------------------------------------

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
    for (const q of ['search', 'index cards', 'whale', 'white whale', 'running', 'search ranking', 'search whale index', 'Ishmael']) {
      const want = await expected(ADA.id, q);
      const got = await searchNotes(pool, { ownerId: ADA.id, q, limit: 50, offset: 0 });
      checkRanking(`q=${q}`, got, want);
      assert.equal(got.total, want.length, `q=${q}: total counts every match`);
    }
    const bob = await searchNotes(pool, { ownerId: BOB.id, q: 'search', limit: 10, offset: 0 });
    assert.equal(bob.total, 1, 'Bob sees only his own note');
    checkRanking('Bob\'s search', bob, await expected(BOB.id, 'search'));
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
    assert.deepEqual(ids(await find('run')), [notes[3].id], '"run" finds "running" and "runs", which stem to "run" ("ran" doesn\'t)');
    assert.equal((await find('the and of')).total, 0, 'stop words alone match nothing');
    assert.equal((await find('zebra')).total, 0);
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
    const whale = (await searchNotes(pool, { ownerId: ADA.id, q: 'whale', limit: 10, offset: 0 })).results.find((x) => x.title.startsWith('Moby'));
    assert.match(whale.snippet, /<mark>whale<\/mark>/);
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
    const seen = [];
    for (let offset = 0; offset < 30; offset += 10) {
      const page = await searchNotes(pool, { ownerId: ADA.id, q: 'paging', limit: 10, offset });
      assert.equal(page.total, 23, `offset ${offset}: total is every match, not the page's size`);
      seen.push(...page.results.map((r) => r.noteId));
    }
    assert.deepEqual(seen, want.map(([id]) => id), 'three pages, in ranking order, with no repeats or gaps');
    const past = await searchNotes(pool, { ownerId: ADA.id, q: 'paging', limit: 10, offset: 40 });
    assert.deepEqual(past, { total: 23, results: [] }, 'a page past the end is empty, with the total');

    const server = createSearchApp({ pool }).listen(0);
    const get = (qs, user = ADA.id) => fetch(`http://127.0.0.1:${server.address().port}/search?${qs}`, { headers: user ? { 'x-user-id': user } : {} });
    try {
      assert.equal((await get('q=paging', null)).status, 401);
      for (const bad of ['q=', 'limit=5', 'q=paging&limit=0', 'q=paging&limit=51', 'q=paging&offset=-1', 'q=paging&offset=1001', 'q=paging&limit=ten']) {
        assert.equal((await get(bad)).status, 400, bad);
      }
      const first = await (await get('q=paging&limit=20')).json();
      assert.equal(first.results.length, 20);
      assert.equal(first.nextOffset, 20);
      const last = await (await get('q=paging&limit=20&offset=20')).json();
      assert.equal(last.results.length, 3);
      assert.equal(last.nextOffset, null, 'no next page after the last');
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

// --- Step 3: reindex with no downtime -----------------------------------------------------------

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

test('reindex rebuilds the index from the notes database, and swaps it in', T, async () => {
  const p = await pipeline({ consume: false }); // nothing consumes: the live index stays empty
  try {
    const made = [];
    for (let i = 0; i < 40; i++) made.push(await p.notes.create({ title: `Book ${i}`, body: i % 2 ? 'odd chapter' : 'even chapter', tags: [`t${i % 3}`], ...owned(i % 4 ? ADA : BOB) }));
    await p.notes.update(made[0].id, { title: 'Book zero, revised' }, owned(BOB));
    await p.notes.remove(made[1].id, owned(ADA));
    await notesPool.query("INSERT INTO notes (title, body) VALUES ('No owner', 'chapter')"); // only admins can see it
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'chapter', limit: 50, offset: 0 })).total, 0, 'the live index is empty to start with');
    const watched = watchedNotesPool();
    const result = await reindex({ pool, notesPool: watched, batchSize: 7 });
    assert.deepEqual(result, { generation: 2, notes: 39 }, 'generation 2, with the 39 notes that have an owner');
    assert.deepEqual(watched.seen, ['building first'], 'mark the new generation building before the snapshot starts, or events in between are lost');
    assert.deepEqual(await searchStatus(pool).then((s) => [s.live, s.building]), [2, null]);
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'chapter', limit: 50, offset: 0 })).total, 29);
    checkRanking('after the reindex', await searchNotes(pool, { ownerId: BOB.id, q: 'even chapter revised', limit: 50, offset: 0 }), await expected(BOB.id, 'even chapter revised'));
    const row = await rowOf(2, made[0].id);
    const { rows: [{ newest }] } = await notesPool.query('SELECT max(id)::text AS newest FROM outbox WHERE note_id = $1', [made[0].id]);
    assert.equal(row.version, newest, 'each note carries the id of its newest event as its version');
    assert.equal(await rowOf(2, made[1].id), undefined, 'a note deleted before the snapshot isn\'t there');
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
    await Promise.race([pausedAt, first.then(() => assert.fail('the reindex never reached its first batch'))]);
    await assert.rejects(reindex({ pool, notesPool }), (err) => err.code === 'reindex_running', 'a second reindex while one runs is refused, with code reindex_running');
    release();
    await first;
    // A reindex that crashed partway left a building generation behind.
    await createGenerationTable(pool, 9);
    await pool.query("INSERT INTO search_generations (generation, status) VALUES (9, 'building')");
    const result = await reindex({ pool, notesPool, batchSize: 50 });
    assert.equal(result.generation, 3, 'the leftover is dropped, and the next number after the highest remaining one is used');
    const { rows } = await pool.query('SELECT generation, status FROM search_generations ORDER BY generation');
    assert.deepEqual(rows.map((g) => [g.generation, g.status]), [[2, 'retired'], [3, 'live']]);
    assert.equal((await searchNotes(pool, { ownerId: ADA.id, q: 'reindex', limit: 1, offset: 0 })).total, 30);
  } finally {
    await p.stop();
  }
});
