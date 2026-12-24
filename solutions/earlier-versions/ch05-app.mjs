import express from 'express';
import { fileURLToPath } from 'node:url';
export function createApp({ store, log = console.log }) {
  const app = express();
  app.use((req, res, next) => {
    const start = performance.now();
    res.on('finish', () => log(`${req.method} ${req.originalUrl} ${res.statusCode} ${(performance.now() - start).toFixed(1)}ms`));
    next();
  });
  app.use(express.json());
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.get('/notes', async (req, res) => {
    const { tag } = req.query;
    if (tag !== undefined && typeof tag !== 'string') return invalid(res, 'Send tag once'); // ?tag=a&tag=b arrives as an array
    res.json({ notes: await store.list({ tag: tag?.toLowerCase() }) });
  });
  app.post('/notes', async (req, res) => {
    const problem = validate(req.body, { partial: false });
    if (problem) return invalid(res, problem);
    const note = await store.create({ title: req.body.title.trim(), body: req.body.body ?? '', tags: normalizeTags(req.body.tags ?? []) });
    res.status(201).location(`/notes/${note.id}`).json(note);
  });
  app.get('/notes/:id', async (req, res) => {
    const note = await store.get(req.params.id);
    note ? res.json(note) : notFound(res);
  });
  app.patch('/notes/:id', async (req, res) => {
    const problem = validate(req.body, { partial: true });
    if (problem) return invalid(res, problem);
    const changes = {};
    if (req.body.title !== undefined) changes.title = req.body.title.trim();
    if (req.body.body !== undefined) changes.body = req.body.body;
    if (req.body.tags !== undefined) changes.tags = normalizeTags(req.body.tags);
    const note = await store.update(req.params.id, changes);
    note ? res.json(note) : notFound(res);
  });
  app.delete('/notes/:id', async (req, res) => {
    (await store.remove(req.params.id)) ? res.status(204).end() : notFound(res);
  });
  app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
  app.use((req, res) => notFound(res));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'invalid_json', message: 'Body is not valid JSON' } });
    if (err.code === '22021') return invalid(res, "Text can't hold a NUL character"); // Postgres's text type can't store one
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: { code: err.code ?? 'invalid_request', message: err.message } });
    log(err.stack);
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } });
  });
  return app;
}
const invalid = (res, message) => res.status(400).json({ error: { code: 'invalid_request', message } });
const notFound = (res) => res.status(404).json({ error: { code: 'not_found', message: 'No such note or route' } });
function validate(input, { partial }) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return 'Body must be a JSON object';
  const { title, body, tags } = input;
  if (partial && title === undefined && body === undefined && tags === undefined) return 'Send title, body or tags';
  if (!partial || title !== undefined) {
    if (typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 200) return 'title must be 1 to 200 characters';
  }
  if (body !== undefined && (typeof body !== 'string' || body.length > 10000)) return 'body must be a string of at most 10,000 characters';
  if (tags !== undefined) {
    if (!Array.isArray(tags) || tags.length > 10) return 'tags must be an array of at most 10 strings';
    if (tags.some((t) => typeof t !== 'string' || t.trim().length < 1 || t.trim().toLowerCase().length > 30)) return 'each tag must be 1 to 30 characters';
  }
  return null;
}
const normalizeTags = (tags) => tags.map((t) => t.trim().toLowerCase());
