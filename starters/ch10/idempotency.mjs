import { createHash } from 'node:crypto';

// Makes a POST safe to retry. The client sends an Idempotency-Key header, any unique string such as
// a UUID. The first response for that key is saved, and a retry with the same key gets it back
// instead of running the request again. Keys belong to one user and are forgotten after ttlHours.
export function createIdempotency({ pool, ttlHours = 24 }) {
  const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
  // TODO: the middleware. Uses the idempotency_keys table from migrations/003_idempotency_keys.sql.
  //   - No Idempotency-Key header: call next(), and nothing changes.
  //   - A key that isn't 1 to 255 characters: 400 invalid_request.
  //   - Hash what the request asks for: SHA-256 of JSON.stringify([req.method, req.originalUrl, req.body]).
  //   - Forget this user's key if it's older than ttlHours.
  //   - Claim the key: INSERT ... ON CONFLICT DO NOTHING. Postgres lets only one request insert the row.
  //   - Already claimed? Look at the saved row:
  //       a different request_hash           -> 422 idempotency_key_reused
  //       no status yet (still running), or no row any more (the first try just failed and
  //       released it)                       -> 409 request_in_progress
  //       otherwise                          -> replay the saved status, Location and body,
  //                                             with the header Idempotent-Replayed: true
  //   - Claimed it? Wrap res.json so that, BEFORE the response goes out, it saves the status, the
  //     Location header and the body to the row. On a 5xx, delete the row instead, so the client
  //     can try again. Then call next().
  return function idempotency(req, res, next) {
    next();
  };
}
