// The vectors service's HTTP API (Chapter 42). Like the search service, it trusts the X-User-Id header
// that a gateway sets after signing the user in, so it must never be reachable from outside.
//   GET /search/semantic?q=...&k=10&ef=40   the owner's nearest notes by meaning
//   GET /search/hybrid?q=...&limit=10       BM25 and meaning, fused
import express from 'express';
import { annSearch } from './store.mjs';
import { hybridSearch } from './hybrid.mjs';
import { onLiveTable } from '../search/store.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Titles for result ids, from the search service's live index, which keeps each note's title.
async function titlesOf(searchPool, ownerId, ids) {
  if (ids.length === 0) return new Map();
  const { rows } = await onLiveTable(searchPool, (table) => searchPool.query(`SELECT note_id, title FROM ${table} WHERE owner_id = $1 AND note_id = ANY($2) AND NOT deleted`, [ownerId, ids]));
  return new Map(rows.map((r) => [r.note_id, r.title]));
}

export function createVectorsApp({ vectorsPool, searchPool, embedder }) {
  const app = express();
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.use((req, res, next) => {
    const userId = req.get('x-user-id');
    if (!userId || !UUID.test(userId)) return res.status(401).json({ error: { code: 'unauthenticated', message: 'missing or invalid X-User-Id' } });
    req.userId = userId;
    next();
  });
  const query = (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q === '' || q.length > 200) {
      res.status(400).json({ error: { code: 'bad_query', message: 'q must be 1 to 200 characters' } });
      return null;
    }
    return q;
  };
  app.get('/search/semantic', async (req, res, next) => {
    const q = query(req, res);
    if (q === null) return;
    // Whole numbers only: a k of 2.5 would reach SQL's LIMIT, and an ef of 1.5 annSearch's RangeError.
    const k = Math.min(50, Math.max(1, Math.trunc(Number(req.query.k ?? 10)) || 10));
    const efSearch = Math.min(1000, Math.max(1, Math.trunc(Number(req.query.ef ?? 40)) || 40));
    try {
      const [vector] = await embedder.embed([{ text: q }], { kind: 'query' });
      const found = await annSearch(vectorsPool, { ownerId: req.userId, vector, k, efSearch });
      const titles = await titlesOf(searchPool, req.userId, found.map((r) => r.noteId));
      res.json({ q, results: found.map((r) => ({ ...r, title: titles.get(r.noteId) ?? null })) });
    } catch (err) {
      next(err);
    }
  });
  app.get('/search/hybrid', async (req, res, next) => {
    const q = query(req, res);
    if (q === null) return;
    const limit = Math.min(50, Math.max(1, Math.trunc(Number(req.query.limit ?? 10)) || 10));
    try {
      const { results } = await hybridSearch({ searchPool, vectorsPool, embedder, ownerId: req.userId, q, limit });
      const titles = await titlesOf(searchPool, req.userId, results.map((r) => r.noteId));
      res.json({ q, results: results.map((r) => ({ ...r, title: titles.get(r.noteId) ?? null })) });
    } catch (err) {
      next(err);
    }
  });
  app.use((err, req, res, next) => {
    // 54000, program_limit_exceeded: more "not" signs in a row than Postgres's query parser takes (Chapter 35).
    if (err.code === '54000') return res.status(400).json({ error: { code: 'bad_query', message: 'q is too complex: use words, "quoted words", -word and or' } });
    console.error(err);
    res.status(500).json({ error: { code: 'internal', message: 'internal error' } });
  });
  return app;
}
