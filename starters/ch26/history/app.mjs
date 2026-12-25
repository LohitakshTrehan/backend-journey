// The history service's HTTP API (Chapter 26). It trusts the X-User-Id header: in production, a
// gateway that has authenticated the request sets it, and the service isn't reachable from outside.
// Never expose a service like this directly: anyone could claim to be anyone.
import express from 'express';
import { historyOf, tagCounts } from './store.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createHistoryApp({ pool }) {
  const app = express();
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.use((req, res, next) => {
    const userId = req.get('x-user-id');
    if (!userId || !UUID.test(userId)) return res.status(401).json({ error: 'missing or invalid X-User-Id' });
    req.userId = userId;
    next();
  });
  app.get('/notes/:id/history', async (req, res, next) => {
    try {
      const versions = UUID.test(req.params.id) ? await historyOf(pool, req.params.id, req.userId) : null;
      if (!versions) return res.status(404).json({ error: 'note not found' });
      res.json({ noteId: req.params.id, versions });
    } catch (err) {
      next(err);
    }
  });
  app.get('/tags', async (req, res, next) => {
    try {
      res.json({ tags: await tagCounts(pool, req.userId) });
    } catch (err) {
      next(err);
    }
  });
  // Any failure: a JSON error, without the stack.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (!err.status) console.error(err);
    res.status(err.status ?? 500).json({ error: err.status ? err.message : 'internal error' });
  });
  return app;
}
