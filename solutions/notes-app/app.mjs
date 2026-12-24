import express from 'express';
import { fileURLToPath } from 'node:url';
import { securityHeaders, csrfGuard, checkUrl } from './security.mjs';
import { requestTelemetry, reportError } from './telemetry.mjs';
export function createApp({ store, auth, log = console.log, allowedOrigins = [], queue = null, idempotency = null, telemetry = null, rateLimit = null, concurrency = null, attachments = null, ai = null }) {
  if (!auth) throw new Error('createApp needs auth: createAuth(...) in production, fakeAuth() in tests');
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders());
  if (telemetry) app.use(requestTelemetry(telemetry)); // Chapter 11: spans, metrics and JSON logs
  else app.use((req, res, next) => {
    const start = performance.now();
    res.on('finish', () => log(`${req.method} ${req.originalUrl} ${res.statusCode} ${(performance.now() - start).toFixed(1)}ms`));
    next();
  });
  app.use(csrfGuard({ allowedOrigins }));
  app.use(express.json());
  app.get('/health', (req, res) => res.json({ ok: true }));
  if (concurrency) app.use(concurrency); // Chapter 28: shed load before any route but /health
  if (rateLimit?.login) app.post('/auth/login', rateLimit.login); // Chapter 27: before the password check
  app.use(auth.router);
  app.use('/notes', auth.requireUser);
  if (rateLimit?.requests) app.use('/notes', rateLimit.requests); // Chapter 27: per user, after sign-in
  const mine = (req) => ({ ownerId: req.user.id });
  app.get('/notes', async (req, res) => {
    if (req.query.tag !== undefined && typeof req.query.tag !== 'string') return invalid(res, 'Send tag once'); // ?tag=a&tag=b arrives as an array
    const tag = req.query.tag?.toLowerCase();
    // Without limit or cursor, the answer is exactly what it was before Chapter 10: every note.
    if (req.query.limit === undefined && req.query.cursor === undefined) return res.json({ notes: await store.list({ tag, ...mine(req) }) });
    // AIP-158: no limit, or 0, means the default; above the maximum shrinks to it; negative is an error.
    const limit = req.query.limit === undefined ? 0 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 0) return invalid(res, 'limit must be a whole number, 0 or more');
    res.json(await store.listPage({ tag, limit: Math.min(limit || 20, 100), cursor: req.query.cursor, ...mine(req) }));
  });
  app.post('/notes', idempotency ?? ((req, res, next) => next()), async (req, res) => {
    const problem = validate(req.body, { partial: false });
    if (problem) return invalid(res, problem);
    const note = await store.create({ title: req.body.title.trim(), body: req.body.body ?? '', tags: normalizeTags(req.body.tags ?? []), ...mine(req) });
    res.status(201).location(`/notes/${note.id}`).json(note);
  });
  app.post('/notes/import', async (req, res) => {
    const { url } = await checkUrl(req.body?.url);
    const failed = (message) => res.status(422).json({ error: { code: 'fetch_failed', message } });
    let html;
    try {
      const page = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      if (!page.ok) return failed(`The page answered ${page.status}`);
      // Reads at most about 1 MB, counted after decompression: leaving the loop closes the connection.
      const decoder = new TextDecoder();
      html = '';
      for await (const chunk of page.body ?? []) {
        html += decoder.decode(chunk, { stream: true });
        if (html.length >= 1_000_000) break;
      }
      html = html.slice(0, 1_000_000);
    } catch { return failed('The page could not be fetched'); } // refused, reset, or slower than 5 seconds: not our bug, so not a 500
    const title = (/<title[^<>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim().slice(0, 200) || url.hostname;
    const note = await store.create({ title, body: url.toString(), tags: ['imported'], ...mine(req) });
    res.status(201).location(`/notes/${note.id}`).json(note);
  });
  app.get('/notes/:id', async (req, res) => {
    const note = await store.get(req.params.id, req.user.role === 'admin' ? { allOwners: true } : mine(req));
    note ? res.json(note) : notFound(res);
  });
  app.patch('/notes/:id', async (req, res) => {
    const problem = validate(req.body, { partial: true });
    if (problem) return invalid(res, problem);
    const changes = {};
    if (req.body.title !== undefined) changes.title = req.body.title.trim();
    if (req.body.body !== undefined) changes.body = req.body.body;
    if (req.body.tags !== undefined) changes.tags = normalizeTags(req.body.tags);
    const note = await store.update(req.params.id, changes, mine(req));
    note ? res.json(note) : notFound(res);
  });
  app.delete('/notes/:id', async (req, res) => {
    (await store.remove(req.params.id, mine(req))) ? res.status(204).end() : notFound(res);
  });
  app.use(['/imports', '/jobs'], auth.requireUser);
  if (rateLimit?.requests) app.use(['/imports', '/jobs'], rateLimit.requests);
  // Chapter 9: the import as a background job. Chapter 7's POST /notes/import stays as it was.
  const unavailable = (res) => res.status(503).set('Retry-After', '5').json({ error: { code: 'unavailable', message: 'Background jobs are unavailable. Try again later.' } });
  app.post('/imports', async (req, res) => {
    const { url } = await checkUrl(req.body?.url); // refuse a bad URL now, with a 400, not later in the worker
    if (!queue) return unavailable(res);
    let id;
    try {
      id = await queue.enqueue({ type: 'import', payload: { url: url.toString() }, ownerId: req.user.id });
    } catch (err) {
      log(`enqueue failed: ${err.message}`);
      return unavailable(res);
    }
    res.status(202).location(`/jobs/${id}`).json({ id, status: 'queued' });
  });
  app.get('/jobs/:id', async (req, res) => {
    let job;
    try {
      job = queue ? await queue.status(req.params.id) : null;
    } catch (err) { // Redis is down or hung: the job may be fine, so ask the client to come back
      log(`could not read job ${req.params.id}: ${err.message}`);
      return unavailable(res);
    }
    if (!job || job.ownerId !== req.user.id) return notFound(res);
    res.json({ id: job.id, type: job.type, status: job.status, attempts: job.attempts, ...(job.result && { result: job.result }), ...(job.status !== 'succeeded' && job.lastError && { error: job.lastError }) });
  });
  if (attachments) { // Chapter 36: /notes/:id/attachments is behind sign-in already; /attachments too
    app.use('/attachments', auth.requireUser);
    if (rateLimit?.requests) app.use('/attachments', rateLimit.requests);
    app.use(attachments);
  }
  if (ai) { // Chapter 41: /notes/:id/ask is behind sign-in already; /ai too
    app.use('/ai', auth.requireUser);
    if (rateLimit?.requests) app.use('/ai', rateLimit.requests);
    app.use(ai);
  }
  app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
  app.use((req, res) => notFound(res));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'invalid_json', message: 'Body is not valid JSON' } });
    if (err.code === '22021') return invalid(res, "Text can't hold a NUL character"); // Postgres's text type can't store one
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: { code: err.code ?? 'invalid_request', message: err.message } });
    if (telemetry) reportError(telemetry, err);
    else log(err.stack);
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
