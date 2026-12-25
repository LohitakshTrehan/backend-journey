// The search service's HTTP API (Chapter 35). Like the history service, it trusts the X-User-Id
// header that a gateway sets after signing the user in, so it must never be reachable from outside.
import express from 'express';
import { searchNotes, searchStatus } from './store.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_LIMIT = 50;
export const MAX_OFFSET = 1000; // deep pages cost the most and are almost never read

export function createSearchApp({ pool }) {
  const app = express();
  app.get('/health', (req, res) => res.json({ ok: true }));
  // How far behind the index is. Not per user: nothing in it is private.
  app.get('/search/status', async (req, res, next) => {
    try {
      res.json(await searchStatus(pool));
    } catch (err) {
      next(err);
    }
  });
  app.use((req, res, next) => {
    const userId = req.get('x-user-id');
    if (!userId || !UUID.test(userId)) return res.status(401).json({ error: { code: 'unauthenticated', message: 'missing or invalid X-User-Id' } });
    req.userId = userId;
    next();
  });
  // GET /search?q=...&limit=10&offset=0
  app.get('/search', async (req, res, next) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
    if (q === '' || q.length > 200) return res.status(400).json({ error: { code: 'bad_query', message: 'q must be 1 to 200 characters' } });
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return res.status(400).json({ error: { code: 'bad_limit', message: `limit must be 1 to ${MAX_LIMIT}` } });
    if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) return res.status(400).json({ error: { code: 'bad_offset', message: `offset must be 0 to ${MAX_OFFSET}` } });
    try {
      const { total, results } = await searchNotes(pool, { ownerId: req.userId, q, limit, offset });
      const nextOffset = offset + results.length < total && offset + limit <= MAX_OFFSET ? offset + limit : null;
      res.json({ q, total, results, nextOffset });
    } catch (err) {
      next(err);
    }
  });
  app.use((err, req, res, next) => {
    // 54000, program_limit_exceeded: more "not" signs in a row than Postgres's query parser takes.
    if (err.code === '54000') return res.status(400).json({ error: { code: 'bad_query', message: 'q is too complex: use words, "quoted words", -word and or' } });
    console.error(err);
    res.status(500).json({ error: { code: 'internal', message: 'internal error' } });
  });
  return app;
}
