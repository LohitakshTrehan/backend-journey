// Exact search against HNSW, measured (Chapter 42): recall@10 and latency as ef_search changes.
//   VECTORS_DATABASE_URL=postgres://postgres:dev@localhost:5442/postgres node vectors/bench.mjs
// CORPUS chooses the vectors:
//   book       (the default) every paragraph of this book, embedded by EMBED_PROVIDER's model; the
//              embeddings are kept in vectors/.bench-cache/, so a second run doesn't embed again
//   synthetic  N (50,000) random vectors in 100 clusters, no model needed
// QUERIES (100) held-out vectors are searched both ways. The HNSW rows run with enable_seqscan off:
// pgvector's estimate of a scan's cost grows with ef_search, so on a small table a wide search would
// read every row instead, an exact search under HNSW's name. It works in its own table,
// bench_vectors, which it drops at the end.
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { embedderFromEnv, unit } from '../models/embeddings.mjs';
import { recallAtK } from './math.mjs';
import { toSql, inTransaction } from './store.mjs';

const CORPUS = process.env.CORPUS ?? 'book';
const QUERIES = Number(process.env.QUERIES ?? 100);
const EFS = [10, 20, 40, 80, 160, 320];
const K = 10;
const DIM = 768;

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

async function bookParagraphs() {
  const dir = fileURLToPath(new URL('../../book/', import.meta.url));
  const files = [];
  async function walk(d) {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(join(d, e.name));
      else if (e.name.endsWith('.md') && e.name !== 'ERRATA.md') files.push(join(d, e.name));
    }
  }
  await walk(dir);
  const paragraphs = [];
  for (const f of files.sort()) {
    const text = (await readFile(f, 'utf8')).replace(/```[\s\S]*?```/g, '');
    for (const p of text.split(/\n\s*\n/)) {
      const clean = p.replace(/\s+/g, ' ').trim();
      if (clean.length >= 200 && !clean.startsWith('|') && !clean.startsWith('!')) paragraphs.push(clean);
    }
  }
  return paragraphs;
}

async function embedAll(texts, embedder) {
  const cacheDir = new URL('./.bench-cache/', import.meta.url);
  await mkdir(cacheDir, { recursive: true });
  const file = new URL(`${embedder.name.replace(/[^\w.-]/g, '_')}.json`, cacheDir);
  let cache = {};
  try {
    cache = JSON.parse(await readFile(file, 'utf8'));
  } catch {}
  const key = (t) => createHash('sha256').update(t).digest('hex').slice(0, 24);
  const missing = texts.filter((t) => !cache[key(t)]);
  const started = performance.now();
  for (let i = 0; i < missing.length; i += 32) {
    const batch = missing.slice(i, i + 32);
    const vectors = await embedder.embed(batch.map((text) => ({ text })), { kind: 'document' });
    batch.forEach((t, j) => (cache[key(t)] = vectors[j].map((x) => Number(x.toFixed(6)))));
    if ((i / 32) % 10 === 9) await writeFile(file, JSON.stringify(cache)); // so an interrupted run loses little
    if ((i / 32) % 10 === 0) console.error(`embedded ${Math.min(i + 32, missing.length)} of ${missing.length}, ${((i + batch.length) / ((performance.now() - started) / 1000)).toFixed(1)} a second`);
  }
  if (missing.length) await writeFile(file, JSON.stringify(cache));
  return texts.map((t) => cache[key(t)]);
}

function synthetic(n) {
  const random = seeded(42);
  const centers = Array.from({ length: 100 }, () => unit(Array.from({ length: DIM }, () => gaussian(random))));
  return Array.from({ length: n }, (_, i) => unit(centers[i % centers.length].map((c) => c + 0.06 * gaussian(random))));
}

const percentile = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];

const pool = new pg.Pool({ connectionString: process.env.VECTORS_DATABASE_URL, max: 2 });
await pool.query('CREATE EXTENSION IF NOT EXISTS vector');
let vectors;
if (CORPUS === 'synthetic') vectors = synthetic(Number(process.env.N ?? 50_000) + QUERIES);
else if (CORPUS === 'book') vectors = await embedAll(await bookParagraphs(), embedderFromEnv(process.env));
else throw new Error('CORPUS must be book or synthetic');
const random = seeded(7);
const order = vectors.map((v, i) => [random(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
// The held-out paragraphs are their own queries, embedded as documents: recall compares exact and HNSW
// search for the same query vector, so how a query was written doesn't matter here.
const queries = order.slice(0, QUERIES).map((i) => vectors[i]);
const stored = order.slice(QUERIES);
console.error(`${stored.length} vectors stored, ${queries.length} queries, corpus ${CORPUS}`);

await pool.query('DROP TABLE IF EXISTS bench_vectors');
await pool.query(`CREATE TABLE bench_vectors (id int PRIMARY KEY, embedding vector(${DIM}) NOT NULL)`);
for (let i = 0; i < stored.length; i += 500) {
  const ids = stored.slice(i, i + 500);
  await pool.query('INSERT INTO bench_vectors SELECT * FROM unnest($1::int[], $2::text[]::vector[])', [ids, ids.map((id) => toSql(vectors[id]))]);
}
let started = performance.now();
// A SET lasts for its connection only, so the setting and the build share one client.
const builder = await pool.connect();
try {
  await builder.query('SET maintenance_work_mem = \'512MB\'');
  await builder.query('CREATE INDEX bench_vectors_hnsw ON bench_vectors USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)');
} finally {
  builder.release();
}
const buildSeconds = (performance.now() - started) / 1000;
const { rows: [{ size }] } = await pool.query("SELECT pg_size_pretty(pg_relation_size('bench_vectors_hnsw')) AS size");
await pool.query('VACUUM ANALYZE bench_vectors');

async function search(vector, { exact, ef }) {
  return inTransaction(pool, async (client) => {
    if (exact) await client.query('SET LOCAL enable_indexscan = off');
    else {
      await client.query("SELECT set_config('hnsw.ef_search', $1, true)", [String(ef)]);
      await client.query('SET LOCAL enable_seqscan = off');
    }
    const t = performance.now();
    const { rows } = await client.query(`SELECT id FROM bench_vectors ORDER BY embedding <=> $1::vector LIMIT ${K}`, [toSql(vector)]);
    return { ids: rows.map((r) => r.id), ms: performance.now() - t };
  });
}

const truth = [];
const exactTimes = [];
for (const q of queries) {
  const { ids, ms } = await search(q, { exact: true });
  truth.push(ids);
  exactTimes.push(ms);
}
const rows = [['exact', '1.000', percentile(exactTimes, 0.5).toFixed(2), percentile(exactTimes, 0.95).toFixed(2)]];
for (const ef of EFS) {
  const times = [];
  let recall = 0;
  for (const [i, q] of queries.entries()) {
    const { ids, ms } = await search(q, { ef });
    times.push(ms);
    recall += recallAtK(truth[i], ids, K);
  }
  rows.push([`HNSW, ef_search ${ef}`, (recall / queries.length).toFixed(3), percentile(times, 0.5).toFixed(2), percentile(times, 0.95).toFixed(2)]);
}
console.log(`${stored.length} vectors of ${DIM} dimensions (${CORPUS}); HNSW m 16, ef_construction 64, built in ${buildSeconds.toFixed(1)} s, ${size}\n`);
console.log('| Search | Recall@10 | p50 (ms) | p95 (ms) |\n| --- | --- | --- | --- |');
for (const r of rows) console.log(`| ${r.join(' | ')} |`);
await pool.query('DROP TABLE bench_vectors');
await pool.end();
