import express from 'express';

// Builds the notes API. Taking the store as a parameter lets tests pass in their own,
// and lets Chapter 4 swap memory for Postgres without touching this file's routes.
export function createApp({ store, log = console.log }) {
  const app = express();

  // TODO 1: logging middleware. Record the start time, then on res 'finish' log
  //         `${method} ${path} ${status} ${duration}ms`. Call next() to pass the request on.

  app.use(express.json()); // parses JSON bodies into req.body

  app.get('/health', (req, res) => res.json({ ok: true }));

  // TODO 2: GET /notes             -> 200 { notes: [...] }
  // TODO 3: POST /notes            -> 201 + Location: /notes/<id> + the note; 400 invalid_request if invalid
  // TODO 4: GET /notes/:id         -> 200 note, or 404 not_found
  // TODO 5: PATCH /notes/:id       -> 200 updated note; 400 if invalid; 404 if missing
  // TODO 6: DELETE /notes/:id      -> 204; 404 if missing
  // TODO 7: unknown routes         -> 404 { error: { code: 'not_found', message } }
  // TODO 8: error handler, (err, req, res, next) with four arguments:
  //         malformed JSON (err.type === 'entity.parse.failed') -> 400 invalid_json;
  //         anything else -> pass the whole error, with its stack, to log, and answer 500 internal.
  //         Never send err.message to the client.

  return app;
}

// Rules: title is a string, 1 to 200 characters after trimming; store it trimmed. body is an
// optional string, at most 10,000 characters. For PATCH, both are optional but at least one must be
// present. Ignore any other field, and never pass req.body itself to the store.
function validate(input, { partial }) {
  // TODO: return null when valid, or a message saying what's wrong.
  return null;
}
