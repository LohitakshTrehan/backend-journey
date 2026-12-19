import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../migrate.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createMemoryBus } from '../bus-memory.mjs';
import { migrateSearch, applyEvent as applySearchEvent } from '../search/store.mjs';
import { createFakeEmbedder, unit } from '../models/embeddings.mjs';
import { dot, norm, cosineSimilarity, truncate, recallAtK } from '../vectors/math.mjs';
import { migrateVectors, applyEvent, exactSearch, annSearch, toSql } from '../vectors/store.mjs';
import { reciprocalRankFusion, hybridSearch } from '../vectors/hybrid.mjs';
import { createVectorsApp } from '../vectors/app.mjs';
import { freshDatabase } from './db.mjs';
import { TEST_USER } from './helpers.mjs';

// The tests that need pgvector run only with VECTOR_TESTS=1, with Postgres and pgvector up:
//   docker compose -f compose.vectors.yaml up -d --wait
const VECTORS = process.env.VECTOR_TESTS === '1';
const V = { skip: VECTORS ? false : 'set VECTOR_TESTS=1 and start compose.vectors.yaml', timeout: 60_000 };
const T = { timeout: 10_000 };
const ADA = TEST_USER.id;
const BOB = '00000000-0000-4000-8000-000000000002';
const close = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, `${message}: ${a} should be ${b}`);

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gaussian = (random) => Math.sqrt(-2 * Math.log(random() || 1e-12)) * Math.cos(2 * Math.PI * random());
// n unit vectors of 768 dimensions in a few clusters, as real embeddings fall: random but reproducible.
function clustered(n, { seed = 1, clusters = 30, spread = 0.08 } = {}) {
  const random = seeded(seed);
  const centers = Array.from({ length: clusters }, () => unit(Array.from({ length: 768 }, () => gaussian(random))));
  return Array.from({ length: n }, (_, i) => unit(centers[i % clusters].map((c) => c + spread * gaussian(random))));
}

// --- Step 1: the arithmetic ----------------------------------------------------------------------

test('dot, norm and cosine similarity', T, () => {
  assert.equal(dot([1, 2, 3], [4, 5, 6]), 32);
  assert.throws(() => dot([1, 2], [1, 2, 3]), RangeError, 'vectors of different lengths have no dot product');
  close(norm([3, 4]), 5, 'the length of [3, 4]');
  close(cosineSimilarity([1, 0], [5, 0]), 1, 'the same direction, whatever the length');
  close(cosineSimilarity([1, 0], [0, 2]), 0, 'at right angles');
  close(cosineSimilarity([1, 1], [-2, -2]), -1, 'opposite');
  close(cosineSimilarity([3, 4], [4, 3]), 24 / 25, '(12 + 12) / (5 × 5)');
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0, 'a zero vector has no direction, not NaN');
});

test('truncate keeps the first dimensions and scales them back to length 1', T, () => {
  const v = truncate([3, 4, 12], 2);
  close(v[0], 0.6, 'first of [3, 4] scaled by 5');
  close(v[1], 0.8, 'second');
  assert.equal(v.length, 2);
  close(norm(truncate(unit([1, 2, 3, 4, 5, 6]), 4)), 1, 'any cut is scaled back to length 1');
  for (const bad of [0, 4, 1.5]) assert.throws(() => truncate([1, 2, 3], bad), RangeError, `dimensions ${bad}`);
  assert.throws(() => truncate([0, 0, 5], 2), RangeError, 'a cut of zeros has no direction');
});

test('recallAtK counts how many of the true nearest the approximate search found', T, () => {
  assert.equal(recallAtK(['a', 'b', 'c', 'd'], ['b', 'a', 'x', 'c'], 3), 2 / 3, 'a and b of a, b, c: order inside the k does not matter');
  assert.equal(recallAtK(['a', 'b'], ['b', 'a', 'c'], 10), 1, 'fewer true neighbors than k: divide by how many there are');
  assert.equal(recallAtK(['a', 'b', 'c'], ['x', 'y', 'a'], 2), 0, 'a was found, but not within the first 2');
  assert.equal(recallAtK([], ['a'], 5), 1, 'nothing to find, nothing missed');
});

// --- Step 5: fusing two rankings ------------------------------------------------------------------

test('reciprocalRankFusion: scores of 1 / (k + rank), summed, with ties, weights and repeats', T, () => {
  const fused = reciprocalRankFusion([['a', 'b', 'c'], ['c', 'd', 'a']]);
  assert.deepEqual(fused.map((f) => f.id), ['a', 'c', 'b', 'd'], 'a and c tie at 1/61 + 1/63, and both were ranked first once: a sorts first; b and d tie at 1/62');
  close(fused[0].score, 1 / 61 + 1 / 63, 'a: rank 1 in the first list, 3 in the second');
  assert.deepEqual(fused[0].ranks, [1, 3]);
  assert.deepEqual(fused.find((f) => f.id === 'd').ranks, [null, 2], 'missing from a list: null');
  close(fused.find((f) => f.id === 'b').score, 1 / 62, 'one list only');
  const weighted = reciprocalRankFusion([['a', 'b'], ['b', 'a']], { weights: [3, 1] });
  assert.deepEqual(weighted.map((f) => f.id), ['a', 'b'], '3/61 + 1/62 beats 3/62 + 1/61');
  const zero = reciprocalRankFusion([['x', 'y'], ['y']], { k: 0 });
  close(zero[0].score, 1 / 2 + 1, 'with k = 0, rank 1 scores 1');
  assert.deepEqual(reciprocalRankFusion([['a', 'b', 'a']]).map((f) => [f.id, f.ranks[0]]), [['a', 1], ['b', 2]], 'a repeat counts at its first rank only');
  assert.deepEqual(reciprocalRankFusion([[], []]), []);
  assert.throws(() => reciprocalRankFusion([['a']], { k: -1 }), RangeError);
  assert.throws(() => reciprocalRankFusion([['a'], ['b']], { weights: [1] }), RangeError, 'one weight per list');
});

// --- With pgvector -------------------------------------------------------------------------------------

let notesPool;
let searchPool;
let vectorsPool;
let onePool; // one connection, to see what a SET leaves behind

async function freshVectorsDatabase(suffix) {
  const base = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test');
  const name = `${decodeURIComponent(base.pathname.slice(1))}_${suffix}`;
  const url = new URL(process.env.TEST_VECTORS_DATABASE_URL ?? 'postgres://postgres:dev@localhost:5442/postgres');
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
  } finally {
    await admin.end();
  }
  url.pathname = `/${encodeURIComponent(name)}`;
  return url.toString();
}

before(async () => {
  if (!VECTORS) return;
  const notesUrl = await freshDatabase('ch42');
  await migrate(notesUrl, { log: () => {} });
  notesPool = new pg.Pool({ connectionString: notesUrl });
  for (const [id, email] of [[ADA, 'ada@example.com'], [BOB, 'bob@example.com']]) await notesPool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [id, email]);
  searchPool = new pg.Pool({ connectionString: await freshDatabase('ch42_search') });
  await migrateSearch(searchPool);
  const vectorsUrl = await freshVectorsDatabase('ch42_vectors');
  vectorsPool = new pg.Pool({ connectionString: vectorsUrl, max: 8 });
  await migrateVectors(vectorsPool);
  onePool = new pg.Pool({ connectionString: vectorsUrl, max: 1 });
});

after(async () => {
  await Promise.all([notesPool?.end(), searchPool?.end(), vectorsPool?.end(), onePool?.end()]);
});

// A pool that records every statement its clients run, so a test can replay a search's transaction.
function recording(pool) {
  const log = [];
  const wrap = (q) => async (text, values) => {
    const sql = typeof text === 'string' ? text : text.text;
    const params = typeof text === 'string' ? values : text.values;
    log.push({ sql, params });
    return q(text, values);
  };
  return {
    log,
    query: wrap(pool.query.bind(pool)),
    async connect() {
      const client = await pool.connect();
      return new Proxy(client, { get: (c, prop) => (prop === 'query' ? wrap(c.query.bind(c)) : typeof c[prop] === 'function' ? c[prop].bind(c) : c[prop]) });
    },
  };
}
// Replays a recorded transaction with EXPLAIN on its last SELECT, and returns the plan's text.
async function planOf(log) {
  const statements = log.filter((s) => !/^(BEGIN|COMMIT|ROLLBACK)$/i.test(s.sql.trim()));
  const client = await vectorsPool.connect();
  try {
    await client.query('BEGIN');
    for (const s of statements.slice(0, -1)) await client.query(s.sql, s.params);
    const last = statements.at(-1);
    const { rows } = await client.query(`EXPLAIN ${last.sql}`, last.params);
    return rows.map((r) => r['QUERY PLAN']).join('\n');
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

async function insertVectors(ownerId, vectors) {
  const ids = vectors.map(() => randomUUID());
  for (let i = 0; i < ids.length; i += 500) {
    await vectorsPool.query(
      "INSERT INTO note_vectors (note_id, owner_id, version, model, embedding) SELECT id, $1, 1, 'test', e FROM unnest($2::uuid[], $3::text[]::vector[]) AS t(id, e)",
      [ownerId, ids.slice(i, i + 500), vectors.slice(i, i + 500).map(toSql)]);
  }
  await vectorsPool.query('ANALYZE note_vectors');
  return ids;
}
const brute = (rows, q, k) => rows.map((r) => ({ id: r.id, sim: dot(r.v, q) })).sort((a, b) => b.sim - a.sim || (a.id < b.id ? -1 : 1)).slice(0, k);

// --- Step 2: embeddings fed by events --------------------------------------------------------------

const event = (id, type, note, extra = {}) => ({ v: 1, id: String(id), type, noteId: note.id, ownerId: note.ownerId, at: new Date().toISOString(), note: type === 'note.deleted' ? null : note, ...extra });

test('applyEvent embeds a created note, re-embeds an update, and skips what it should without calling the model', V, async () => {
  const embedder = createFakeEmbedder();
  const note = { id: randomUUID(), ownerId: ADA, title: 'Trip to Lisbon', body: 'Flight TP 1351 leaves at 07:40.' };
  assert.equal(await applyEvent(vectorsPool, embedder, event(10, 'note.created', note)), 'applied');
  let { rows: [row] } = await vectorsPool.query('SELECT version, deleted, model, embedding::text FROM note_vectors WHERE note_id = $1', [note.id]);
  const [want] = await createFakeEmbedder().embed([{ title: note.title, text: note.body }], { kind: 'document' });
  const stored = JSON.parse(row.embedding);
  assert.equal(stored.length, 768);
  close(cosineSimilarity(stored, want), 1, 'the stored vector is the embedding of the title and body, as a document');
  assert.deepEqual([row.version, row.deleted, row.model], ['10', false, 'fake']);
  assert.deepEqual(embedder.calls.map((c) => c.kind), ['document']);

  const updated = { ...note, body: 'Flight TP 1351 now leaves at 09:15.' };
  assert.equal(await applyEvent(vectorsPool, embedder, event(12, 'note.updated', updated)), 'applied');
  assert.equal(await applyEvent(vectorsPool, embedder, event(11, 'note.updated', { ...note, body: 'an older edit, delivered late' })), 'unchanged');
  assert.equal(await applyEvent(vectorsPool, embedder, event(12, 'note.updated', updated)), 'unchanged', 'a repeat');
  assert.equal(embedder.calls.length, 2, 'the late event and the repeat cost no call to the model');
  ({ rows: [row] } = await vectorsPool.query('SELECT version FROM note_vectors WHERE note_id = $1', [note.id]));
  assert.equal(row.version, '12');
  assert.equal(await applyEvent(vectorsPool, embedder, { ...event(13, 'attachment.uploaded', note) }), 'ignored', 'a type it does not know');
  assert.equal(await applyEvent(vectorsPool, embedder, event('10000000000000001', 'note.updated', updated)), 'applied', 'event ids are bigint strings: compare them as numbers, not as text');
});

test('a delete leaves a tombstone that an older event cannot undo', V, async () => {
  const embedder = createFakeEmbedder();
  const note = { id: randomUUID(), ownerId: ADA, title: 'Old idea', body: 'Something to delete.' };
  assert.equal(await applyEvent(vectorsPool, embedder, event(30, 'note.deleted', note)), 'applied', 'a delete can arrive first');
  assert.equal(await applyEvent(vectorsPool, embedder, event(29, 'note.created', note)), 'unchanged');
  const { rows: [row] } = await vectorsPool.query('SELECT deleted, embedding FROM note_vectors WHERE note_id = $1', [note.id]);
  assert.deepEqual([row.deleted, row.embedding], [true, null], 'deleted, with no embedding left to find');
  assert.equal(embedder.calls.length, 0, 'the late create was never embedded');
  const other = { id: randomUUID(), ownerId: ADA, title: 'Keep', body: 'Kept, then deleted.' };
  await applyEvent(vectorsPool, embedder, event(40, 'note.created', other));
  assert.equal(await applyEvent(vectorsPool, embedder, event(41, 'note.deleted', other)), 'applied');
  const { rows: [gone] } = await vectorsPool.query('SELECT deleted, embedding, version FROM note_vectors WHERE note_id = $1', [other.id]);
  assert.deepEqual([gone.deleted, gone.embedding, gone.version], [true, null, '41']);
});

// --- Step 3: exact and approximate search ------------------------------------------------------------

let corpus; // { ids, vectors } of Ada's 3,000 clustered vectors
async function loadCorpus() {
  if (corpus) return corpus;
  await vectorsPool.query('DELETE FROM note_vectors');
  const vectors = clustered(3000, { seed: 5 });
  const ids = await insertVectors(ADA, vectors);
  await insertVectors(BOB, clustered(50, { seed: 6 }));
  corpus = { ids, vectors, rows: ids.map((id, i) => ({ id, v: vectors[i] })) };
  return corpus;
}

test('exactSearch is exact: the owner\'s nearest by cosine, as a brute force finds them, without the index', V, async () => {
  const { rows } = await loadCorpus();
  const random = seeded(9);
  for (let i = 0; i < 5; i++) {
    const q = unit(rows[Math.floor(random() * rows.length)].v.map((x) => x + 0.05 * gaussian(random)));
    const found = await exactSearch(vectorsPool, { ownerId: ADA, vector: q, k: 10 });
    const want = brute(rows, q, 10);
    assert.deepEqual(found.map((f) => f.noteId), want.map((w) => w.id), 'the same ten, in the same order');
    found.forEach((f, j) => assert.ok(Math.abs(f.similarity - want[j].sim) < 1e-5, `similarity is 1 minus the cosine distance: ${f.similarity} vs ${want[j].sim}`));
  }
  const tomb = rows[0];
  await vectorsPool.query('UPDATE note_vectors SET deleted = true WHERE note_id = $1', [tomb.id]);
  try {
    const found = await exactSearch(vectorsPool, { ownerId: ADA, vector: tomb.v, k: 3 });
    assert.ok(!found.some((f) => f.noteId === tomb.id), 'a tombstone is never found, even by its own vector');
  } finally {
    await vectorsPool.query('UPDATE note_vectors SET deleted = false WHERE note_id = $1', [tomb.id]);
  }
  assert.ok((await exactSearch(vectorsPool, { ownerId: BOB, vector: rows[1].v, k: 60 })).every((f) => !corpus.ids.includes(f.noteId)), "Bob never sees Ada's notes");
  const rec = recording(vectorsPool);
  await exactSearch(rec, { ownerId: ADA, vector: rows[2].v, k: 10 });
  const plan = await planOf(rec.log);
  assert.ok(!plan.includes('note_vectors_hnsw'), `exact search must not use the HNSW index:\n${plan}`);
});

test('annSearch uses the HNSW index, and its ef_search lasts only for its own transaction', V, async () => {
  const { rows } = await loadCorpus();
  const rec = recording(vectorsPool);
  const found = await annSearch(rec, { ownerId: ADA, vector: rows[3].v, k: 10, efSearch: 64 });
  assert.equal(found.length, 10);
  assert.equal(found[0].noteId, rows[3].id, 'a stored vector finds itself first');
  assert.ok(Math.abs(found[0].similarity - 1) < 1e-5);
  const plan = await planOf(rec.log);
  assert.match(plan, /Index Scan using note_vectors_hnsw/, `the approximate search must use the HNSW index:\n${plan}`);
  await annSearch(onePool, { ownerId: ADA, vector: rows[3].v, k: 10, efSearch: 7 });
  const { rows: [after] } = await onePool.query('SHOW hnsw.ef_search');
  assert.equal(after['hnsw.ef_search'], '40', 'the connection goes back to the pool with the default: SET LOCAL, or set_config(..., true)');
  for (const bad of [0, 1001, 1.5, '40']) await assert.rejects(annSearch(vectorsPool, { ownerId: ADA, vector: rows[3].v, efSearch: bad }), RangeError, `efSearch ${bad}`);
});

test('with a wider ef_search, HNSW finds nearly all of the true nearest', V, async () => {
  const { rows } = await loadCorpus();
  const random = seeded(11);
  const queries = Array.from({ length: 30 }, () => unit(rows[Math.floor(random() * rows.length)].v.map((x) => x + 0.1 * gaussian(random))));
  const recall = async (efSearch) => {
    let sum = 0;
    for (const q of queries) {
      const truth = brute(rows, q, 10).map((w) => w.id);
      const found = (await annSearch(vectorsPool, { ownerId: ADA, vector: q, k: 10, efSearch })).map((f) => f.noteId);
      sum += recallAtK(truth, found, 10);
    }
    return sum / queries.length;
  };
  const wide = await recall(200);
  assert.ok(wide >= 0.95, `recall@10 at ef_search 200 should be at least 0.95, not ${wide}`);
  const narrow = await recall(10);
  assert.ok(narrow <= wide, `a narrower search can't find more: ${narrow} at 10, ${wide} at 200`);
});

// --- Step 6: hybrid search ------------------------------------------------------------------------------

const synonyms = { plane: 'flight', airplane: 'flight', depart: 'leave', departs: 'leave', leaves: 'leave', leaving: 'leave' };
let hybridNotes;
async function loadHybrid() {
  if (hybridNotes) return hybridNotes;
  await vectorsPool.query('DELETE FROM note_vectors');
  corpus = null;
  const store = createPgStore(notesPool, { outbox: true });
  const bus = createMemoryBus({ log: () => {} });
  const relay = createPollingRelay({ pool: notesPool, bus, log: () => {} });
  const embedder = createFakeEmbedder({ synonyms });
  const notes = {
    flight: await store.create({ title: 'Trip to Lisbon', body: 'Flight TP 1351 leaves at 07:40 on 3 May. Hotel: Casa do Rio.', tags: [], ownerId: ADA }),
    packing: await store.create({ title: 'Packing list', body: 'Passport, charger and an adapter for the plane.', tags: [], ownerId: ADA }),
    groceries: await store.create({ title: 'Groceries', body: 'Oranges, milk and bread.', tags: [], ownerId: ADA }),
    bob: await store.create({ title: 'Bob trip', body: 'My flight leaves on Friday.', tags: [], ownerId: BOB }),
  };
  while ((await relay.runOnce()) > 0);
  const search = await bus.subscribe({ group: 'search', handler: (e) => applySearchEvent(searchPool, e) });
  const vectors = await bus.subscribe({ group: 'vectors', handler: (e) => applyEvent(vectorsPool, embedder, e) });
  for (let i = 0; i < 200 && !(bus.drained('search') && bus.drained('vectors')); i++) await new Promise((r) => setTimeout(r, 20));
  await search.stop();
  await vectors.stop();
  hybridNotes = { notes, embedder };
  return hybridNotes;
}

test('hybridSearch fuses BM25 and meaning: a question in other words, and an exact code', V, async () => {
  const { notes, embedder } = await loadHybrid();
  const run = (q) => hybridSearch({ searchPool, vectorsPool, embedder, ownerId: ADA, q, limit: 5 });

  const paraphrase = await run('When does my plane depart?');
  assert.equal(paraphrase.results[0].noteId, notes.flight.id, 'no note has both words, so BM25 finds nothing, but by meaning the flight is nearest');
  assert.equal(paraphrase.results[0].keywordRank, null);
  assert.equal(paraphrase.results[0].semanticRank, 1);
  assert.ok(!paraphrase.results.some((r) => r.noteId === notes.bob.id), "never another owner's note");

  const code = await run('TP 1351');
  const top = code.results[0];
  assert.equal(top.noteId, notes.flight.id);
  assert.deepEqual([top.keywordRank, top.semanticRank], [1, 1], 'found by both');
  close(top.score, 2 / 61, 'first in both lists: 1/61 twice');
  assert.ok(code.results.every((r, i) => i === 0 || r.score <= code.results[i - 1].score), 'best first');
});

test('the vectors app answers semantic and hybrid searches for the user in X-User-Id only', V, async () => {
  const { notes, embedder } = await loadHybrid();
  const app = createVectorsApp({ vectorsPool, searchPool, embedder });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const get = (path, user = ADA) => fetch(`${base}${path}`, { headers: user ? { 'x-user-id': user } : {} });
    assert.equal((await get('/search/hybrid?q=flight', null)).status, 401);
    assert.equal((await get('/search/hybrid?q=%20')).status, 400);
    const hybrid = await (await get('/search/hybrid?q=When%20does%20my%20plane%20depart%3F')).json();
    assert.equal(hybrid.results[0].noteId, notes.flight.id);
    assert.equal(hybrid.results[0].title, 'Trip to Lisbon', 'with its title, from the search index');
    const semantic = await (await get('/search/semantic?q=plane&k=2')).json();
    assert.equal(semantic.results.length, 2);
    assert.ok(semantic.results[0].similarity >= semantic.results[1].similarity);
    const bob = await (await get('/search/hybrid?q=flight', BOB)).json();
    assert.deepEqual(bob.results.map((r) => r.noteId), [notes.bob.id], "Bob finds his own note, and none of Ada's");
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
