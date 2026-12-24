import { createHash } from 'node:crypto';

// Makes a POST safe to retry. The client sends an Idempotency-Key header, any unique string such as
// a UUID. The first response for that key is saved, and a retry with the same key gets it back
// instead of running the request again. Keys belong to one user and are forgotten after ttlHours.
export function createIdempotency({ pool, ttlHours = 24 }) {
  const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
  return async function idempotency(req, res, next) {
    const key = req.get('Idempotency-Key');
    if (key === undefined) return next(); // no header: nothing changes
    if (key.length < 1 || key.length > 255) return fail(res, 400, 'invalid_request', 'Idempotency-Key must be 1 to 255 characters');
    const ownerId = req.user.id;
    const requestHash = createHash('sha256').update(JSON.stringify([req.method, req.originalUrl, req.body ?? null])).digest();

    await pool.query('DELETE FROM idempotency_keys WHERE owner_id = $1 AND key = $2 AND created_at < now() - make_interval(hours => $3)', [ownerId, key, ttlHours]);
    // Claim the key. Only one request can insert the row; Postgres makes every other one wait, then do nothing.
    const { rowCount } = await pool.query('INSERT INTO idempotency_keys (owner_id, key, request_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [ownerId, key, requestHash]);
    if (rowCount === 0) {
      const { rows: [saved] } = await pool.query('SELECT request_hash, status, location, body FROM idempotency_keys WHERE owner_id = $1 AND key = $2', [ownerId, key]);
      if (saved && !saved.request_hash.equals(requestHash)) return fail(res, 422, 'idempotency_key_reused', 'This Idempotency-Key was already used for a different request');
      if (!saved || saved.status === null) return fail(res, 409, 'request_in_progress', 'A request with this Idempotency-Key is still running. Retry in a moment.');
      if (saved.location) res.location(saved.location);
      return res.status(saved.status).set('Idempotent-Replayed', 'true').json(saved.body);
    }

    // This request owns the key. Save its response BEFORE sending it, so a retry never finds it missing.
    // A 5xx deletes the key instead: the request failed, and the client should be free to try again.
    const send = res.json.bind(res);
    res.json = (body) => {
      res.json = send;
      const saving = res.statusCode >= 500
        ? pool.query('DELETE FROM idempotency_keys WHERE owner_id = $1 AND key = $2', [ownerId, key]).catch(() => {}) // the client still gets its 5xx; the key answers 409 until it expires
        : pool.query('UPDATE idempotency_keys SET status = $3, location = $4, body = $5 WHERE owner_id = $1 AND key = $2',
            [ownerId, key, res.statusCode, res.get('Location') ?? null, JSON.stringify(body)]);
      saving.then(() => send(body), next);
      return res;
    };
    next();
  };
}
