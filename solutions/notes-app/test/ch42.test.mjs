import { test, before, after } from 'node:test';
import { execFile } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../migrate.mjs';
import { createPgStore } from '../store-pg.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createMemoryBus } from '../bus-memory.mjs';
import { migrateSearch, applyEvent as applySearchEvent } from '../search/store.mjs';
import { createFakeEmbedder, createOllamaEmbedder, createGeminiEmbedder, unit } from '../models/embeddings.mjs';
import { backfill } from '../vectors/backfill.mjs';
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
  assert.throws(() => dot([1, 2, 3], [1, 2]), RangeError, 'whichever is longer');
  close(norm([3, 4]), 5, 'the length of [3, 4]');
  close(cosineSimilarity([1, 0], [5, 0]), 1, 'the same direction, whatever the length');
  close(cosineSimilarity([1, 0], [0, 2]), 0, 'at right angles');
  close(cosineSimilarity([1, 1], [-2, -2]), -1, 'opposite');
  close(cosineSimilarity([3, 4], [4, 3]), 24 / 25, '(12 + 12) / (5 × 5)');
  assert.equal(cosineSimilarity([0, 0], [1, 2]), 0, 'a zero vector has no direction, not NaN');
  assert.equal(cosineSimilarity([1, 2], [0, 0]), 0, 'on either side');
});

test('truncate keeps the first dimensions and scales them back to length 1, as the embedders do', T, async () => {
  const v = truncate([3, 4, 12], 2);
  close(v[0], 0.6, 'first of [3, 4] scaled by 5');
  close(v[1], 0.8, 'second');
  assert.equal(v.length, 2);
  close(norm(truncate(unit([1, 2, 3, 4, 5, 6]), 4)), 1, 'any cut is scaled back to length 1');
  const input = [3, 4, 12];
  truncate(input, 2);
  assert.deepEqual(input, [3, 4, 12], "the caller's vector is left as it was");
  close(norm(truncate([3, 4], 2)), 1, 'a cut to the full length is allowed: it only scales');
  for (const bad of [0, 4, 1.5]) assert.throws(() => truncate([1, 2, 3], bad), RangeError, `dimensions ${bad}`);
  assert.throws(() => truncate([0, 0, 5], 2), RangeError, 'a cut of zeros has no direction');

  // The embedders (complete), against a fake of Ollama's /api/embed and Gemini's batchEmbedContents.
  const seen = [];
  let cut = null; // a status to answer with, before the connection breaks off halfway through the body
  let missing = 0; // how many embeddings to leave out of a reply
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    seen.push({ path: req.url, headers: req.headers, body });
    if (cut) {
      res.writeHead(cut, { 'content-type': 'application/json', 'content-length': 500 });
      return res.write('{"', () => res.destroy());
    }
    const vector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 3 : i === 1 ? 4 : 0));
    const embeddings = req.url === '/api/embed' ? body.input.map(() => vector) : body.requests.map(() => ({ values: vector }));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ embeddings: embeddings.slice(missing) }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const ollama = createOllamaEmbedder({ url });
    const [doc] = await ollama.embed([{ title: 'Trip', text: 'Flight at 07:40.' }]);
    await ollama.embed([{ text: 'When do I fly?' }], { kind: 'query' });
    await ollama.embed(['Untitled text.'], { kind: 'document' });
    assert.deepEqual(seen.slice(0, 3).map((x) => [x.path, x.body.model, x.body.dimensions, x.body.input]), [
      ['/api/embed', 'embeddinggemma', 768, ['title: Trip | text: Flight at 07:40.']],
      ['/api/embed', 'embeddinggemma', 768, ['task: search result | query: When do I fly?']],
      ['/api/embed', 'embeddinggemma', 768, ['title: none | text: Untitled text.']],
    ], "EmbeddingGemma's two prompts, documents by default, and the dimensions asked for");
    close(doc[0], 0.6, 'scaled to length 1');
    assert.equal((await createFakeEmbedder().embed(['A class has a constructor.']))[0].length, 768, "the fake one reads any word, also the names of an object's own methods");
    const gemini = createGeminiEmbedder({ apiKey: 'test-key', url });
    const [g] = await gemini.embed([{ title: 'Trip', text: 'Flight at 07:40.' }, { text: 'No title.' }]);
    await gemini.embed([{ title: 'Ignored', text: 'When do I fly?' }], { kind: 'query' });
    const [docs, query] = seen.slice(3);
    assert.deepEqual([docs.path, docs.headers['x-goog-api-key'], query.headers['x-goog-api-key']], ['/v1beta/models/gemini-embedding-001:batchEmbedContents', 'test-key', 'test-key'], 'the key in a header, never the URL');
    assert.deepEqual(docs.body.requests.map((r) => [r.taskType, r.title, r.outputDimensionality, r.content.parts[0].text]), [['RETRIEVAL_DOCUMENT', 'Trip', 768, 'Flight at 07:40.'], ['RETRIEVAL_DOCUMENT', undefined, 768, 'No title.']]);
    assert.deepEqual(query.body.requests.map((r) => [r.taskType, r.title]), [['RETRIEVAL_QUERY', undefined]], 'a query has no title');
    close(norm(g), 1, "Gemini's cut vectors scaled back to length 1");
    // Its replacement has no task types or titles: the same two prompts as EmbeddingGemma's, in the text.
    const gemini2 = createGeminiEmbedder({ apiKey: 'test-key', url, model: 'gemini-embedding-2' });
    await gemini2.embed([{ title: 'Trip', text: 'Flight at 07:40.' }, { text: 'No title.' }]);
    await gemini2.embed([{ text: 'When do I fly?' }], { kind: 'query' });
    const request = (text) => ({ model: 'models/gemini-embedding-2', content: { parts: [{ text }] }, outputDimensionality: 768 });
    assert.deepEqual(seen.slice(5).map((x) => [x.path, x.body.requests]), [
      ['/v1beta/models/gemini-embedding-2:batchEmbedContents', [request('title: Trip | text: Flight at 07:40.'), request('title: none | text: No title.')]],
      ['/v1beta/models/gemini-embedding-2:batchEmbedContents', [request('task: search result | query: When do I fly?')]],
    ], 'gemini-embedding-2: the task in the text, and no taskType or title, which it does not support');
    seen.length = 0;
    assert.equal((await gemini.embed(Array.from({ length: 101 }, (_, i) => `text ${i}`))).length, 101);
    assert.deepEqual(seen.map((x) => x.body.requests.length), [100, 1], 'Gemini takes at most 100 texts a request');
    for (const embedder of [ollama, gemini]) {
      missing = 1;
      await assert.rejects(embedder.embed(['one', 'two']), { code: 'model_error' }, `${embedder.name}: one embedding short, and every later text would get its neighbor's`);
      missing = 0;
      for (cut of [503, 200]) await assert.rejects(embedder.embed(['one']), { code: 'unavailable', retryable: true }, `${embedder.name}: a ${cut} whose body breaks off is worth another try, like any network failure`);
      cut = null;
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('recallAtK counts how many of the true nearest the approximate search found', T, () => {
  assert.equal(recallAtK(['a', 'b', 'c', 'd'], ['b', 'a', 'x', 'c'], 3), 2 / 3, 'a and b of a, b, c: order inside the k does not matter');
  assert.equal(recallAtK(['a', 'b'], ['b', 'a', 'c'], 10), 1, 'fewer true neighbors than k: divide by how many there are');
  assert.equal(recallAtK(['a', 'b', 'c'], ['x', 'y', 'a'], 2), 0, 'a was found, but not within the first 2');
  assert.equal(recallAtK([], ['a'], 5), 1, 'nothing to find, nothing missed');
  assert.equal(recallAtK(['a', 'b'], ['x', 'y', 'a'], 10), 1 / 2, 'found is cut at k, not at the length of truth');
  assert.equal(recallAtK(['a', 'b', 'c'], ['a', 'a', 'a'], 3), 1 / 3, 'a repeat in found counts once');
  assert.equal(recallAtK(['a', 'b', 'c'], ['a'], 3), 1 / 3, 'a search that found fewer than k found less: divide by the truth, not by what was found');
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
  close(weighted[0].score, 3 / 61 + 1 / 62, 'the weight multiplies each list\'s share');
  assert.deepEqual(reciprocalRankFusion([['a', 'b'], ['b', 'a']], { weights: [1, 3] }).map((f) => f.id), ['b', 'a'], 'the heavier list wins');
  assert.deepEqual(reciprocalRankFusion([['z', 'a'], ['y', 'a']], { k: 0 }).map((f) => f.id), ['y', 'z', 'a'], 'all three score 1: ties go to the better best rank (y and z were first), then to the smaller id');
  assert.deepEqual(reciprocalRankFusion([['x', 'p', 'q'], ['y', 'z', 'q', 'w', 'v', 'p']], { k: 0 }).map((f) => f.id), ['x', 'y', 'p', 'q', 'z', 'w', 'v'], 'p (ranks 2 and 6) and q (3 and 3) tie at 2/3: the better best rank wins, not the smaller sum');
  assert.deepEqual(reciprocalRankFusion([['q'], ['x', 'y', 'a']], { k: 0, weights: [1, 3] }).map((f) => f.id), ['x', 'y', 'q', 'a'], 'q and a tie at 1: q was first in its list, a third in its own. A list an id is missing from gives it no rank, not rank 0');
  const three = reciprocalRankFusion([['a', 'b'], ['b', 'c'], ['b']]);
  assert.deepEqual(three.map((f) => [f.id, f.ranks]), [['b', [2, 1, 1]], ['a', [1, null, null]], ['c', [null, 2, null]]], 'any number of lists');
  assert.throws(() => reciprocalRankFusion([['a']], { k: -0.5 }), RangeError, 'k must be 0 or more');
  const zero = reciprocalRankFusion([['x', 'y'], ['y']], { k: 0 });
  close(zero[0].score, 1 / 2 + 1, 'with k = 0, rank 1 scores 1');
  const repeated = reciprocalRankFusion([['a', 'b', 'a']]);
  assert.deepEqual(repeated.map((f) => [f.id, f.ranks[0]]), [['a', 1], ['b', 2]], 'a repeat counts at its first rank only');
  close(repeated[0].score, 1 / 61, 'and adds nothing to the score');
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
  onePool = new pg.Pool({ connectionString: vectorsUrl, max: 1, connectionTimeoutMillis: 5000 }); // so a search that borrows a second connection fails, instead of waiting forever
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
    const entry = { sql, params };
    log.push(entry);
    const result = await q(text, values);
    entry.rows = result.rows?.length;
    return result;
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
    return rows.map((r) => r['QUERY PLAN'].replace(/'\[[^\]]*\]'/g, "'[...]'")).join('\n'); // without the query vector's 768 numbers
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

// Replays a recorded transaction up to its last statement, and returns the hnsw.ef_search in effect there.
async function efSearchIn(log) {
  const statements = log.filter((s) => !/^(BEGIN|COMMIT|ROLLBACK)$/i.test(s.sql.trim()));
  const client = await vectorsPool.connect();
  try {
    await client.query('BEGIN');
    for (const s of statements.slice(0, -1)) await client.query(s.sql, s.params);
    return (await client.query('SHOW hnsw.ef_search')).rows[0]['hnsw.ef_search'];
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
  assert.equal(await applyEvent(vectorsPool, embedder, event('20000000000000003', 'note.updated', updated)), 'applied');
  ({ rows: [row] } = await vectorsPool.query('SELECT version FROM note_vectors WHERE note_id = $1', [note.id]));
  assert.equal(row.version, '20000000000000003', 'the version is written exactly, not through a Number');
  assert.equal(await applyEvent(vectorsPool, embedder, event('20000000000000004', 'note.updated', updated)), 'applied', 'past 2^53, a Number can\'t tell these two apart: compare them as BigInt');
  // The title goes in the title slot, the body in the text: EmbeddingGemma's document prompt has both.
  const seen = [];
  const spy = { name: 'other-model', embed: (items, opts) => { seen.push(items); return embedder.embed(items, opts); } };
  const retitled = { ...updated, title: 'Lisbon trip' };
  assert.equal(await applyEvent(vectorsPool, spy, event('20000000000000005', 'note.updated', retitled)), 'applied');
  assert.deepEqual(seen, [[{ title: 'Lisbon trip', text: updated.body }]], 'documentOf(note): the title and the body, apart');
  ({ rows: [row] } = await vectorsPool.query('SELECT model FROM note_vectors WHERE note_id = $1', [note.id]));
  assert.equal(row.model, 'other-model', 'the row names the model of its embedding');
  // An event that goes stale while it's being embedded: event 21 is applied during event 20's call to the model.
  const racer = { id: randomUUID(), ownerId: ADA, title: 'Race', body: 'first' };
  await applyEvent(vectorsPool, embedder, event(19, 'note.created', racer));
  let once = true;
  const slow = { name: 'fake', embed: async (items, opts) => {
    if (once) { once = false; await applyEvent(vectorsPool, embedder, event(21, 'note.updated', { ...racer, body: 'newest' })); }
    return embedder.embed(items, opts);
  } };
  assert.equal(await applyEvent(vectorsPool, slow, event(20, 'note.updated', { ...racer, body: 'middle' })), 'unchanged', 'a newer event landed while this one was embedded: the write must not go through');
  ({ rows: [row] } = await vectorsPool.query('SELECT version FROM note_vectors WHERE note_id = $1', [racer.id]));
  assert.equal(row.version, '21', 'INSERT ... ON CONFLICT ... WHERE note_vectors.version < excluded.version');
  // The model is down: the event must fail, so the bus keeps it and tries again, and the row stays as it was.
  const down = { name: 'fake', embed: async () => { throw new Error('the model is down'); } };
  await assert.rejects(applyEvent(vectorsPool, down, event(22, 'note.updated', { ...racer, body: 'later' })), /the model is down/, "a model that's down fails the event, or the note is never embedded");
  ({ rows: [row] } = await vectorsPool.query('SELECT version, deleted FROM note_vectors WHERE note_id = $1', [racer.id]));
  assert.deepEqual([row.version, row.deleted], ['21', false], 'and nothing was written: the next try is not a repeat');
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
  assert.equal(await applyEvent(vectorsPool, embedder, event(42, 'note.created', other)), 'applied', 'created again with the same id, as an import retried after a delete');
  const { rows: [back] } = await vectorsPool.query('SELECT deleted, embedding IS NOT NULL AS has FROM note_vectors WHERE note_id = $1', [other.id]);
  assert.deepEqual([back.deleted, back.has], [false, true], 'a newer create clears the tombstone');
  // A delete that goes stale just before its write, whatever it read first: event 52 lands in between.
  const raced = { id: randomUUID(), ownerId: ADA, title: 'Raced', body: 'x' };
  await applyEvent(vectorsPool, embedder, event(50, 'note.created', raced));
  let first = true;
  const newerFirst = (query) => async (statement, params) => {
    const sql = typeof statement === 'string' ? statement : statement.text;
    if (first && /\b(insert|update|delete)\b/i.test(sql)) { first = false; await applyEvent(vectorsPool, embedder, event(52, 'note.updated', { ...raced, body: 'newer' })); }
    return query(statement, params);
  };
  const racing = {
    query: newerFirst((q, p) => vectorsPool.query(q, p)),
    async connect() { const c = await vectorsPool.connect(); return { query: newerFirst((q, p) => c.query(q, p)), release: (err) => c.release(err) }; },
  };
  assert.equal(await applyEvent(racing, embedder, event(51, 'note.deleted', raced)), 'unchanged', 'the newer update landed first: the delete must not go through');
  const { rows: [kept] } = await vectorsPool.query('SELECT version, deleted FROM note_vectors WHERE note_id = $1', [raced.id]);
  assert.deepEqual([kept.version, kept.deleted], ['52', false], "the delete's write has the version guard too");
});

// --- Step 3: exact and approximate search ------------------------------------------------------------

let corpus; // { ids, vectors } of Ada's 3,000 clustered vectors
async function loadCorpus() {
  if (corpus) return corpus;
  await vectorsPool.query('TRUNCATE note_vectors'); // not DELETE: HNSW keeps deleted rows in its graph until VACUUM, and a search can miss live rows behind them
  const vectors = clustered(3000, { seed: 5 });
  const ids = await insertVectors(ADA, vectors);
  await insertVectors(BOB, clustered(50, { seed: 6 }));
  corpus = { ids, vectors, rows: ids.map((id, i) => ({ id, v: vectors[i] })) };
  return corpus;
}

// The planner's switches on onePool's only connection, which a search must give back as it found them.
const plannerSettings = async () => (await onePool.query("SELECT name, setting FROM pg_settings WHERE name LIKE 'enable%' ORDER BY name")).rows;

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
    assert.equal(found.length, 3, 'k results');
    assert.ok(!found.some((f) => f.noteId === tomb.id), 'a tombstone is never found, even by its own vector');
  } finally {
    await vectorsPool.query('UPDATE note_vectors SET deleted = false WHERE note_id = $1', [tomb.id]);
  }
  const bobs = await exactSearch(vectorsPool, { ownerId: BOB, vector: rows[1].v, k: 60 });
  assert.equal(bobs.length, 50, 'all 50 of Bob\'s notes, and no more');
  assert.ok(bobs.every((f) => !corpus.ids.includes(f.noteId)), "Bob never sees Ada's notes");
  // Two notes with the same text have the same vector: ties go to the smaller note id.
  const carol = randomUUID();
  const twins = ['ffffffff-0000-4000-8000-000000000000', '00000000-ffff-4000-8000-000000000000'];
  for (const id of twins) await vectorsPool.query("INSERT INTO note_vectors (note_id, owner_id, version, model, embedding) VALUES ($1, $2, 1, 'test', $3::vector)", [id, carol, toSql(rows[4].v)]);
  try {
    assert.deepEqual((await exactSearch(vectorsPool, { ownerId: carol, vector: rows[4].v, k: 2 })).map((f) => f.noteId), [...twins].sort(), 'ties by note id');
    assert.deepEqual((await exactSearch(vectorsPool, { ownerId: carol, vector: rows[4].v, k: 1 })).map((f) => f.noteId), [[...twins].sort()[0]], 'at the cut too: the tie-break belongs in the ORDER BY, before LIMIT');
  } finally {
    await vectorsPool.query('DELETE FROM note_vectors WHERE owner_id = $1', [carol]);
  }
  const defaults = await plannerSettings();
  await exactSearch(onePool, { ownerId: ADA, vector: rows[2].v, k: 10 });
  assert.deepEqual(await plannerSettings(), defaults, 'exactSearch gives its connection back as it came: SET LOCAL, inside a transaction, not SET');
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
  assert.equal(await efSearchIn(rec.log), '64', 'the search runs with the efSearch it was given');
  const defaults = await plannerSettings();
  await annSearch(onePool, { ownerId: ADA, vector: rows[3].v, k: 10, efSearch: 7 });
  assert.deepEqual(await plannerSettings(), defaults, 'annSearch leaves no planner setting behind either');
  const { rows: [after] } = await onePool.query('SHOW hnsw.ef_search');
  assert.equal(after['hnsw.ef_search'], '40', 'the connection goes back to the pool with the default: SET LOCAL, or set_config(..., true)');
  for (const good of [1, 1000]) assert.equal((await annSearch(vectorsPool, { ownerId: ADA, vector: rows[3].v, efSearch: good })).length, 10, `efSearch ${good} is allowed`);
  // A small owner's search skips the index; a tombstone (no embedding) must still never come back.
  const dana = randomUUID();
  const live = await insertVectors(dana, clustered(3, { seed: 8 }));
  for (let i = 0; i < 2; i++) await vectorsPool.query('INSERT INTO note_vectors (note_id, owner_id, version, deleted) VALUES ($1, $2, 5, true)', [randomUUID(), dana]);
  try {
    const few = await annSearch(vectorsPool, { ownerId: dana, vector: rows[3].v, k: 10 });
    assert.deepEqual(few.map((f) => f.noteId).sort(), [...live].sort(), 'only the live notes: NOT deleted');
  } finally {
    await vectorsPool.query('DELETE FROM note_vectors WHERE owner_id = $1', [dana]);
  }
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
  // Not wider than 160: from about 190 on, Postgres finds reading all 3,050 rows cheaper than the index, and the search is exact.
  const wide = await recall(160);
  assert.ok(wide >= 0.9, `recall@10 at ef_search 160 should be at least 0.9, not ${wide}`);
  const narrow = await recall(10);
  assert.ok(narrow <= wide, `a narrower search can't find more: ${narrow} at 10, ${wide} at 160`);
  assert.ok(narrow < 0.9, `at ef_search 10 the graph search should miss some (about 0.6 to 0.7 here), not ${narrow}: is efSearch set?`);
  const rec = recording(vectorsPool);
  await annSearch(rec, { ownerId: ADA, vector: queries[0], k: 10, efSearch: 160 });
  assert.match(await planOf(rec.log), /note_vectors_hnsw/, 'at ef_search 160 too, the recall must be the index\'s, not that of a search that reads every row');
});

// --- Step 6: hybrid search ------------------------------------------------------------------------------

const synonyms = { plane: 'flight', airplane: 'flight', depart: 'leave', departs: 'leave', leaves: 'leave', leaving: 'leave' };
let hybridNotes;
async function loadHybrid() {
  if (hybridNotes) return hybridNotes;
  await vectorsPool.query('TRUNCATE note_vectors'); // not DELETE: HNSW keeps deleted rows in its graph until VACUUM, and a search can miss live rows behind them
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

// Whether a recorded search asked for n rows, as a parameter or written into its LIMIT.
const asksFor = (x, n) => (x.params ?? []).some((p) => String(p) === String(n)) || new RegExp(`LIMIT\\s+${n}\\b`, 'i').test(x.sql);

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
  assert.equal(embedder.calls.at(-1).kind, 'query', 'the question is embedded as a query');
  assert.equal((await hybridSearch({ searchPool, vectorsPool, embedder, ownerId: ADA, q: 'TP 1351', limit: 1 })).results.length, 1, 'cut to limit');
  close((await hybridSearch({ searchPool, vectorsPool, embedder, ownerId: ADA, q: 'TP 1351', k: 0 })).results[0].score, 2, 'k reaches the fusion: 1/1 twice');
  const either = await run('flight');
  assert.ok(either.results.some((r) => r.noteId === notes.packing.id && r.keywordRank === null), 'BM25 found the flight, and the packing list still comes by meaning: one list never filters the other');
  const sd = recording(searchPool);
  const vd = recording(vectorsPool);
  await hybridSearch({ searchPool: sd, vectorsPool: vd, embedder, ownerId: ADA, q: 'flight' });
  assert.ok(sd.log.some((x) => /websearch_to_tsquery/.test(x.sql) && asksFor(x, 50)) && vd.log.some((x) => /<=>/.test(x.sql) && asksFor(x, 50)), 'by default, each list asks for 50 candidates');
  assert.equal(await efSearchIn(vd.log), '40', "and the vector search runs at pgvector's ef_search of 40");
  const empty = await hybridSearch({ searchPool, vectorsPool, embedder, ownerId: ADA, q: '' });
  assert.equal(empty.results.length, 3, 'an empty q still gets the semantic list');
  // The two lists' sizes and ef_search, from the statements each pool ran.
  // Both lists hold up to `candidates`, not `limit`: all three of Ada's notes match "flight or plane or milk".
  const s = recording(searchPool);
  const v = recording(vectorsPool);
  const wide = await hybridSearch({ searchPool: s, vectorsPool: v, embedder, ownerId: ADA, q: 'flight or plane or milk', limit: 2, candidates: 7, efSearch: 13 });
  assert.equal(wide.results.length, 2);
  assert.ok(s.log.some((x) => /websearch_to_tsquery/.test(x.sql) && x.rows === 3), 'BM25 returned all 3 candidates, not just `limit`');
  assert.ok(v.log.some((x) => /<=>/.test(x.sql) && x.rows === 3), 'the vector search returned all 3 candidates, not just `limit`');
  assert.ok(s.log.some((x) => /websearch_to_tsquery/.test(x.sql) && asksFor(x, 7)) && v.log.some((x) => /<=>/.test(x.sql) && asksFor(x, 7)), 'each list asks for as many as `candidates` says');
  assert.equal(await efSearchIn(v.log), '13', 'the vector search ran with efSearch');
  // In parallel: each side waits until the other has started; one after the other would time out.
  const started = {};
  const signal = (name) => { started[name] = true; };
  const waitFor = async (name) => { for (let i = 0; i < 100 && !started[name]; i++) await new Promise((r) => setTimeout(r, 10)); if (!started[name]) throw new Error(`hybridSearch must run in parallel: BM25 waits for no embedding, and the embedding for no BM25, but ${name} never started`); };
  const ps = { query: async (text, values) => { if (/websearch_to_tsquery/.test(text)) { signal('bm25'); await waitFor('embedding'); } return searchPool.query(text, values); } };
  const pe = { name: 'fake', embed: async (items, opts) => { signal('embedding'); await waitFor('bm25'); return embedder.embed(items, opts); } };
  await hybridSearch({ searchPool: ps, vectorsPool, embedder: pe, ownerId: ADA, q: 'TP 1351' });

  // The backfill (complete): what an event already embedded is skipped, documents go in as documents,
  // and a newer event that lands during the backfill is never overwritten.
  const calls = [];
  const spy = { name: 'fake', embed: (items, opts) => { calls.push(opts.kind); return embedder.embed(items, opts); } };
  await backfill({ notesPool, vectorsPool, embedder: spy, log: () => {} });
  assert.deepEqual(calls, [], 'every note is already embedded at its version: no model call');
  await vectorsPool.query('UPDATE note_vectors SET version = 1 WHERE note_id = $1', [notes.packing.id]);
  let landed = false;
  const racingVectors = { query: async (sql, params) => {
    const result = await vectorsPool.query(sql, params);
    if (!landed && /^SELECT note_id, version/.test(sql)) { landed = true; await vectorsPool.query('UPDATE note_vectors SET version = 9000000000000000000 WHERE note_id = $1', [notes.packing.id]); }
    return result;
  } };
  await backfill({ notesPool, vectorsPool: racingVectors, embedder: spy, log: () => {} });
  assert.deepEqual(calls, ['document'], 'the stale note, embedded once, as a document');
  // Deleted notes come from the snapshot too: a tombstone for each, unless a newer event got there first.
  const store = createPgStore(notesPool, { outbox: true });
  const [gone, back] = [await store.create({ title: 'Old idea', body: 'Deleted.', tags: [], ownerId: ADA }), await store.create({ title: 'Undone', body: 'Deleted, then created again.', tags: [], ownerId: ADA })];
  for (const n of [gone, back]) await store.remove(n.id, { ownerId: ADA });
  await applyEvent(vectorsPool, embedder, event('9000000000000000001', 'note.created', back));
  await backfill({ notesPool, vectorsPool, embedder: spy, log: () => {} });
  const { rows: ends } = await vectorsPool.query('SELECT deleted, embedding IS NULL AS empty FROM note_vectors WHERE note_id = ANY($1) ORDER BY note_id = $2', [[gone.id, back.id], back.id]);
  assert.deepEqual(ends, [{ deleted: true, empty: true }, { deleted: false, empty: false }], 'the deleted note gets a tombstone, so its late events change nothing, and the newer event of the other stays');
  await vectorsPool.query('DELETE FROM note_vectors WHERE note_id = $1', [back.id]);
  // One index, one model: the backfill and the service both refuse to mix in another's vectors.
  await assert.rejects(backfill({ notesPool, vectorsPool, embedder: { ...spy, name: 'another-model' }, log: () => {} }), /holds vectors from fake, not another-model/, 'backfill.mjs calls checkModel first');
  const env = { ...process.env, VECTORS_DATABASE_URL: vectorsPool.options.connectionString, SEARCH_DATABASE_URL: searchPool.options.connectionString, EMBED_PROVIDER: 'ollama', EMBED_MODEL: 'another-model', REDIS_URL: 'redis://127.0.0.1:1', KAFKA_BROKERS: '', PORT: '0' };
  const refused = await new Promise((resolve) => execFile(process.execPath, ['vectors/server.mjs'], { cwd: new URL('..', import.meta.url), env, timeout: 15_000 }, (err, stdout, stderr) => resolve(stderr)));
  assert.match(refused, /holds vectors from fake, not another-model/, 'server.mjs calls checkModel before it reads an event');
  const { rows: [packing] } = await vectorsPool.query('SELECT version FROM note_vectors WHERE note_id = $1', [notes.packing.id]);
  assert.equal(packing.version, '9000000000000000000', 'the newer version that landed meanwhile stays: the write has the version guard');
});

test('the vectors app answers semantic and hybrid searches for the user in X-User-Id only', V, async () => {
  const { notes, embedder } = await loadHybrid();
  const v = recording(vectorsPool);
  let stale = false; // a request that read the live pointer just before two reindexes: its table is gone
  const pointed = { query: async (sql, params) => {
    if (stale && /FROM search_generations/.test(sql)) { stale = false; return { rows: [{ generation: 99 }] }; }
    return searchPool.query(sql, params);
  } };
  const app = createVectorsApp({ vectorsPool: v, searchPool: pointed, embedder });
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
    assert.equal((await get(`/search/semantic?q=${'x'.repeat(201)}`)).status, 400, 'q is 1 to 200 characters');
    const semantic = await (await get('/search/semantic?q=plane&k=2')).json();
    assert.equal(embedder.calls.at(-1).kind, 'query', 'the search text is embedded as a query');
    v.log.length = 0;
    await (await get('/search/semantic?q=plane&k=500&ef=13')).json();
    assert.ok(v.log.some((x) => /<=>/.test(x.sql) && asksFor(x, 50)), 'k is capped at 50');
    assert.equal(await efSearchIn(v.log), '13', 'ef reaches the search as its ef_search');
    for (const odd of ['semantic?q=plane&k=2.5', 'semantic?q=plane&ef=5000', 'hybrid?q=plane&limit=2.5']) assert.equal((await get(`/search/${odd}`)).status, 200, `${odd}: brought into range, not a 500`);
    assert.equal((await get('/search/semantic?q=plane', 'not-a-uuid')).status, 401, 'a user id that is not a UUID');
    assert.equal((await get(`/search/hybrid?q=${'-%20'.repeat(60)}x`)).status, 400, "a query Postgres's parser refuses (54000), as in Chapter 35's search");
    stale = true;
    assert.equal((await get('/search/semantic?q=plane')).status, 200, 'titles survive a reindex, as Chapter 35\'s search does: onLiveTable reads the pointer again');
    assert.equal(semantic.results.length, 2);
    assert.ok(semantic.results[0].similarity >= semantic.results[1].similarity);
    const bob = await (await get('/search/hybrid?q=flight', BOB)).json();
    assert.deepEqual(bob.results.map((r) => r.noteId), [notes.bob.id], "Bob finds his own note, and none of Ada's");
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});
