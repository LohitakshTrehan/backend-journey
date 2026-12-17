# 3 · Your first API server

Your notes app gets a backend: a JSON API in Node with Express, with the routes, validation, logging and error handling every API needs. The tests define the API, so you know exactly when you're done.

## The request pipeline

![Every request passes through the same pipeline, and errors have one exit](../images/ch03-request-pipeline.png)

A request flows left to right. It leaves early only through the 404 handler, when no route matches, or through the error handler, when anything throws.

## What a framework does for you

In Chapter 1 you split the request line by hand. A framework like Express does that and more:

- **Parses** the method, path, query string, headers and JSON body.
- **Routes** each request by matching its method and path pattern, such as `/notes/:id`, to a handler.
- **Runs middleware**, functions that see every request in the order you register them, before the handler.
- **Builds responses**: status, headers and JSON.
- **Catches errors** thrown by handlers and passes them to your error handler.

Middleware is the idea that matters most. It's like a chain of `fetch` interceptors on the server: logging, auth checks and body parsing each do one job, then call `next()`.

## Resources, methods and status codes

A REST API names things (resources) with URLs and actions with HTTP methods.

| Request | Meaning | Success | Safe to retry? |
| --- | --- | --- | --- |
| `GET /notes` | List notes | 200 | Yes |
| `POST /notes` | Create a note | 201, with a `Location` header | No: a retry creates a duplicate |
| `GET /notes/:id` | Read one note | 200 | Yes |
| `PATCH /notes/:id` | Change some fields | 200 | Yes, for this API: the same patch gives the same result |
| `DELETE /notes/:id` | Delete a note | 204 | Yes: a second call gets 404, but nothing changes |

A request is idempotent when sending it twice leaves the server as sending it once would, so it's safe to retry. HTTP's own word "safe" means more: a safe method, such as `GET`, changes nothing at all (RFC 9110, section 9.2.1). Retries matter because a network call isn't a function call. It can time out, and then you can't tell whether the server did the work and only the reply was lost, so a retry may run it twice (Ref: DDIA: chapter 4 page 134). Chapter 10 makes `POST` safe to retry with idempotency keys.

Status codes say whose fault a failure is. A **4xx** means the client must change the request: 400 invalid input, 401 not signed in, 403 not allowed, 404 not found, 409 conflict. The exception is 429 too many requests: the same request can succeed later, so wait as long as its `Retry-After` header says, then retry. A **5xx** means the server failed, and retrying later may work: 500 for a bug, 502, 503 and 504 when something upstream failed or is overloaded.

## Validate at the edge

Treat every field a client sends as hostile, including from your own frontend: anyone can send any request with curl. Check types, lengths and allowed values before anything else touches the input. Reject bad input with a 400 that says what's wrong. Validation in the UI is for user experience. Validation on the server is for correctness and security.

## Errors: clear for clients, detailed for you

Clients get one stable error shape, `{ "error": { "code": "not_found", "message": "..." } }`. The code is for programs and the message is for people. Never send stack traces or internal messages: they reveal table names, file paths and library versions to anyone probing your API. Log the details on the server instead.

One bad request must never take down the server, as you saw in Chapter 1. Express 5 catches errors thrown in async handlers and passes them to your error handler.

## Stateless servers

This chapter's server keeps notes in memory, which breaks two rules of production servers. The data disappears on restart, and two copies of the server would each hold different notes. Chapter 4 moves the data into Postgres, so the server keeps nothing between requests. Then you can run many identical copies behind a load balancer, which is how every large service scales (Chapter 13).

## Read alongside

**Core, this week:**

- **AlgoMaster** API Design, HTTP and resources: [HTTP Method Semantics](https://algomaster.io/learn/api-design/http-method-semantics), [Safety, Idempotency, and Cacheability](https://algomaster.io/learn/api-design/safety-idempotency-and-cacheability), [Thinking in Resources](https://algomaster.io/learn/api-design/thinking-in-resources) and [URL Design Rules](https://algomaster.io/learn/api-design/url-design-rules).
- **AlgoMaster** API Design, errors: [Choosing the Correct HTTP Status Code](https://algomaster.io/learn/api-design/choosing-the-correct-http-status-code), [Error Response Design](https://algomaster.io/learn/api-design/error-response-design), [Validation Errors](https://algomaster.io/learn/api-design/validation-errors) and [Retryable vs Non-Retryable Errors](https://algomaster.io/learn/api-design/retryable-vs-non-retryable-errors).
- **Free, and how Google does it:** [AIP-121: Resource-oriented design](https://google.aip.dev/121) and [AIP-193: Errors](https://google.aip.dev/193). These are the public versions of the rules behind Google's APIs.
- **Free:** the Express guides to [writing middleware](https://expressjs.com/en/guide/writing-middleware.html) and [error handling](https://expressjs.com/en/guide/error-handling.html).

**Go deeper:**

- **DDIA** chapter 4, section "Dataflow Through Services: REST and RPC", page 131-136: the trade-offs between REST and RPC, and why a network call isn't a function call.
- **AlgoMaster** API Design, collections: [PUT vs PATCH](https://algomaster.io/learn/api-design/put-vs-patch), [Partial Updates and Field Masks](https://algomaster.io/learn/api-design/partial-updates-and-field-masks) (Google APIs use field masks everywhere), [Offset vs Cursor Pagination](https://algomaster.io/learn/api-design/offset-vs-cursor-pagination) and [Cursor Design](https://algomaster.io/learn/api-design/cursor-design).
- **AlgoMaster** API Design, concurrency: [HTTP Caching Semantics and Conditional Requests](https://algomaster.io/learn/api-design/http-caching-semantics-and-conditional-requests), [Idempotency Keys](https://algomaster.io/learn/api-design/idempotency-keys) and [Optimistic Concurrency Control](https://algomaster.io/learn/api-design/optimistic-concurrency-control). Read these before the hard problems.
- **AlgoMaster** newsletter: [Master the Art of REST API Design](https://blog.algomaster.io/p/master-the-art-of-rest-api-design).
- **AlgoMaster** Operating Systems: [Blocking and Non-Blocking I/O](https://algomaster.io/learn/operating-systems/blocking-and-non-blocking-io) and [Event Loops, Reactor, and Proactor](https://algomaster.io/learn/operating-systems/event-loops-reactor-and-proactor), how one Node process serves many requests at once. Newsletter: [Stateful vs. Stateless Architecture](https://blog.algomaster.io/p/stateful-vs-stateless-architecture), for the stateless servers section.
- **Free:** [Zalando RESTful API Guidelines](https://opensource.zalando.com/restful-api-guidelines/), one company's complete API rulebook, and the [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html).

## Lab

`notes-app/` is already in your repo, set up at this chapter's starting point. It's the app you'll keep growing from here on. Install its dependencies:

```bash
cd notes-app
npm install
```

The four files below are already in it, and the code here is the same, so you can read it here. Two are complete, `app.mjs` is yours to finish, and the tests define the API. Run `npm test`: only the health check passes at first. Make all 12 pass.

`store-memory.mjs`, complete:

```js
import { randomUUID } from 'node:crypto';

// Keeps notes in a Map. Every method is async so a database store can replace it later.
export function createMemoryStore() {
  const notes = new Map();
  return {
    async list() {
      return [...notes.values()].reverse(); // newest first
    },
    async get(id) {
      return notes.get(id) ?? null;
    },
    async create({ title, body }) {
      const now = new Date().toISOString();
      const note = { id: randomUUID(), title, body, createdAt: now, updatedAt: now };
      notes.set(note.id, note);
      return note;
    },
    async update(id, changes) {
      const note = notes.get(id);
      if (!note) return null;
      Object.assign(note, changes, { updatedAt: new Date().toISOString() });
      return note;
    },
    async remove(id) {
      return notes.delete(id);
    },
  };
}
```

`server.mjs`, complete:

```js
import { createApp } from './app.mjs';
import { createMemoryStore } from './store-memory.mjs';

const port = Number(process.env.PORT ?? 3000);
createApp({ store: createMemoryStore() }).listen(port, () => {
  console.log(`notes API on http://localhost:${port}`);
});
```

`app.mjs`, the starter:

```js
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
  // TODO 3: POST /notes            -> 201 + Location header + the note; 400 invalid_request if invalid
  // TODO 4: GET /notes/:id         -> 200 note, or 404 not_found
  // TODO 5: PATCH /notes/:id       -> 200 updated note; 400 if invalid; 404 if missing
  // TODO 6: DELETE /notes/:id      -> 204; 404 if missing
  // TODO 7: unknown routes         -> 404 { error: { code: 'not_found', message } }
  // TODO 8: error handler, (err, req, res, next) with four arguments:
  //         malformed JSON (err.type === 'entity.parse.failed') -> 400 invalid_json;
  //         anything else -> log it, answer 500 internal, never send err.message to the client.

  return app;
}

// Rules: title is a string, 1 to 200 characters after trimming. body is an optional string,
// at most 10,000 characters. For PATCH, both are optional but at least one must be present.
function validate(input, { partial }) {
  // TODO: return null when valid, or a message saying what's wrong.
  return null;
}
```

`test/ch03.test.mjs`, the tests:

```js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';

const quiet = () => {};
let server, base;

// Starts an app on a free port and closes it when the test ends, even if the test fails.
async function startApp(t, options) {
  const s = createApp(options).listen(0);
  await new Promise((r) => s.once('listening', r));
  t.after(() => s.close());
  return `http://localhost:${s.address().port}`;
}
before(async () => {
  server = createApp({ store: createMemoryStore(), log: quiet }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const send = (method, path, body) =>
  fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('GET /health answers {"ok":true}', async () => {
  const res = await send('GET', '/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('POST /notes creates a note: 201, a Location header and the note', async () => {
  const res = await send('POST', '/notes', { title: 'First', body: 'Hello' });
  assert.equal(res.status, 201);
  const note = await res.json();
  assert.equal(res.headers.get('location'), `/notes/${note.id}`);
  assert.equal(note.title, 'First');
  assert.equal(note.body, 'Hello');
  assert.ok(note.id && note.createdAt && note.updatedAt);
});

test('POST /notes defaults body to an empty string', async () => {
  const note = await (await send('POST', '/notes', { title: 'No body' })).json();
  assert.equal(note.body, '');
});

test('POST /notes rejects an invalid title or body with 400', async () => {
  const bodies = [{}, { title: '' }, { title: '   ' }, { title: 'x'.repeat(201) }, { title: 42 },
    { title: 't', body: 7 }, { title: 't', body: 'x'.repeat(10001) }, ['not', 'an', 'object']];
  for (const bad of bodies) {
    const res = await send('POST', '/notes', bad);
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(bad).slice(0, 40)}`);
    assert.equal((await res.json()).error.code, 'invalid_request');
  }
});

test('POST /notes rejects malformed JSON with 400 invalid_json', async () => {
  const res = await send('POST', '/notes', '{"title": ');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'invalid_json');
});

test('GET /notes lists notes, newest first', async () => {
  const a = await (await send('POST', '/notes', { title: 'older' })).json();
  const b = await (await send('POST', '/notes', { title: 'newer' })).json();
  const { notes } = await (await send('GET', '/notes')).json();
  const ids = notes.map((n) => n.id);
  assert.ok(ids.indexOf(b.id) < ids.indexOf(a.id));
});

test('GET /notes/:id returns the note, or 404 not_found', async () => {
  const note = await (await send('POST', '/notes', { title: 'find me' })).json();
  assert.equal((await (await send('GET', `/notes/${note.id}`)).json()).title, 'find me');
  const missing = await send('GET', '/notes/not-a-real-id');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'not_found');
});

test('PATCH /notes/:id changes only the fields sent', async () => {
  const note = await (await send('POST', '/notes', { title: 'before', body: 'keep me' })).json();
  const res = await send('PATCH', `/notes/${note.id}`, { title: 'after' });
  assert.equal(res.status, 200);
  const updated = await res.json();
  assert.equal(updated.title, 'after');
  assert.equal(updated.body, 'keep me');
  assert.equal((await send('PATCH', `/notes/${note.id}`, { title: '' })).status, 400);
  assert.equal((await send('PATCH', `/notes/${note.id}`, {})).status, 400, 'a PATCH must send at least one field');
  assert.equal((await send('PATCH', '/notes/not-a-real-id', { title: 'x' })).status, 404);
});

test('DELETE /notes/:id answers 204, then the note is gone', async () => {
  const note = await (await send('POST', '/notes', { title: 'delete me' })).json();
  const res = await send('DELETE', `/notes/${note.id}`);
  assert.equal(res.status, 204);
  assert.equal((await send('GET', `/notes/${note.id}`)).status, 404);
  assert.equal((await send('DELETE', `/notes/${note.id}`)).status, 404);
});

test('an unknown route answers 404 as JSON', async () => {
  const res = await send('GET', '/nope');
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error.code, 'not_found');
});

test('a crashing handler answers 500 and the server keeps serving', async (t) => {
  const broken = { ...createMemoryStore(), list: async () => { throw new Error('disk on fire'); } };
  const url = await startApp(t, { store: broken, log: quiet });
  const res = await fetch(`${url}/notes`);
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.equal(body.error.code, 'internal');
  assert.ok(!JSON.stringify(body).includes('disk on fire'), 'never leak internal error messages');
  assert.equal((await fetch(`${url}/health`)).status, 200);
});

test('every request is logged with method, path, status and duration', async (t) => {
  const lines = [];
  const url = await startApp(t, { store: createMemoryStore(), log: (l) => lines.push(l) });
  await fetch(`${url}/health`);
  assert.match(lines.join('\n'), /GET \/health 200 \d+(\.\d+)?ms/);
});
```

When all 12 pass, run `npm start` and use the API by hand:

```bash
curl -i -X POST localhost:3000/notes -H 'Content-Type: application/json' -d '{"title":"hello"}'
curl -s localhost:3000/notes
```

<details><summary>Hint 1: order matters</summary>

Express runs middleware and routes in the order you register them. Logging goes first, then routes, then the 404 handler, then the error handler last. Express recognizes the error handler by its four parameters.

</details>

<details><summary>Hint 2: when is the status known?</summary>

When the logging middleware runs, the handler hasn't run yet. Listen for `res.on('finish', ...)`, which fires after the response is sent. By then, `res.statusCode` is final.

</details>

<details><summary>Hint 3: the body might not be an object</summary>

`express.json()` already rejects `null`, numbers and strings as malformed JSON. A client can still send an array, though, and `req.body` is `undefined` when nothing was sent. Check that the input is a plain object before reading `title`.

</details>

## Break it

1. **Move the 404 handler above your routes.** Put it just after `express.json()` and run the tests. Ten fail, starting with `404 !== 200` for `GET /health`, because middleware runs in registration order and the 404 handler answers before any route. The malformed-JSON test still passes: `express.json()` hands its error to the error handler, and error handlers skip the 404 handler.
2. **Delete your error handler** and run the tests. The crash test and the malformed-JSON test fail with `SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON`. Express's built-in handler answered with an HTML page, which includes the stack trace unless `NODE_ENV=production` is set. That's exactly what you must never show clients.
3. **Send a 5 MB body.** With the server running:

   ```bash
   node -e "fetch('http://localhost:3000/notes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'x',body:'a'.repeat(5e6)})}).then(r=>console.log(r.status))"
   ```

   Your server probably answers 500. Express rejects bodies over 100 KB with an error whose `err.status` is 413 (Payload Too Large), and your handler turns it into a 500. Fix the handler so any error with a 4xx `err.status` keeps that status. Then the client learns its request was too big, instead of hearing that your server broke.

## Check

**1. Why validate on the server when the frontend already validates?**

<details><summary>Answer</summary>

Anyone can call the API directly, with curl or a script, skipping your UI. UI validation exists for user experience. Server validation exists for correctness and security.

</details>

**2. One request fails with 503 and another with 400. Which should the client retry?**

<details><summary>Answer</summary>

The 503, later and with backoff, because the server was temporarily unable to serve. Never retry the 400 unchanged: the request itself is wrong and will fail the same way.

</details>

**3. Why isn't `POST /notes` safe to retry, when `DELETE /notes/:id` is?**

<details><summary>Answer</summary>

Each POST creates a new note, so a retry after a lost response makes a duplicate. Deleting twice leaves the same state as deleting once.

</details>

**4. Why must the error handler hide `err.message` from clients?**

<details><summary>Answer</summary>

Internal messages reveal table names, queries, file paths and library versions, all useful to an attacker and useless to a client. Log them on the server, where you can find them by request.

</details>

**5. Why does `createApp` take the store as a parameter instead of importing it?**

<details><summary>Answer</summary>

So callers choose the store. Tests pass a broken store to check the 500 path, and Chapter 4 passes a Postgres store without touching any route. This is dependency injection, the same idea as passing props instead of reaching for globals.

</details>

## Hard problems

**1. Stop lost updates.** Two people open the same note, both edit it, and the second save silently overwrites the first. Fix it with conditional requests. Express already sends a weak `ETag` and answers 304 to a matching `If-None-Match`. A strong ETag promises byte-for-byte identical content; a weak one, written `W/"..."`, promises only equivalent content. But `If-Match` compares ETags strongly (RFC 9110, section 13.1.1), so a weak one never matches: set your own strong `ETag`, built from a version number that every change increments. `PATCH` and `DELETE` require `If-Match`, and answer 412 Precondition Failed when the note has changed since the client read it, or 428 when the header is missing. Check the 304 with `curl`: when you set `If-None-Match` yourself, `fetch` also sends `Cache-Control: no-cache`, and Express then answers 200. Done when a race between two clients always ends with one edit saved and the other answered 412. A `PATCH` without `If-Match` must get 428.

**2. Cursor pagination that never skips.** `GET /notes?limit=20` returns `{ notes, nextCursor }`, where the cursor is an opaque string encoding the last note's position. Done when a test that inserts notes between page requests sees none skipped or repeated, and the same test fails with `?offset=20`. Explain why in your write-up.

**3. Safe retries for POST.** Clients send an `Idempotency-Key` header. The same key with the same body returns the original response, with the same note id, without creating a second note. The same key with a different body returns 422. Two concurrent requests with the same key must create exactly one note. Keep the keys in memory for now: Chapter 10 moves them to the database. Done when tests cover all three cases, and the concurrent test creates one note in every run.

**4. One id per request.** Accept an `X-Request-Id` header, or generate one. Put it in every log line, return it in every response and include it in error bodies. Done when one id finds every log line for a failed request.

**5. Design review.** Rewrite your error format to follow AIP-193. In your write-up, argue which format is better for your clients and why, the way you would in a real API review. Done when every error the server returns has AIP-193's shape, and your argument fits on one page.

## Write-up

In `notes/ch03.md`, describe your app's request pipeline in your own words, from socket to response. Then explain which test was hardest to pass, and why.

## At work

Open the handler you traced in Chapter 1 and find each piece of this chapter in your team's serving framework:

1. Where routing happens: how a method name or path reaches that handler.
2. The middleware or interceptors that run before it, such as authentication, logging and quota checks.
3. Every input it validates, and what it returns when validation fails.
4. Its error codes, and whether any internal detail could reach a client.

A gap you find here, such as a missing check or an error that leaks detail, makes a good first backend change. Report it through your team's usual channel, and log only the kind of work in general terms, as in Chapter 1.
