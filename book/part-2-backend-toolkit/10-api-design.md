# 10 · API design: REST, gRPC, GraphQL and protobuf

You'll make your API safe to page through and safe to retry, describe it in OpenAPI, a standard format for API contracts that your tests enforce, and serve the same notes over gRPC, a framework for calls between services. Most choices follow Google's public API rules, the AIPs (API Improvement Proposals), and the chapter says where it doesn't.

## You've been the client all along

You've already lived with every problem in this chapter, from the other side:

- An infinite scroll that showed the same post twice. That's offset pagination.
- A double-click on "Pay" that charged twice, or a spinner that timed out and left you wondering whether to retry. That's a POST that isn't safe to retry.
- A generated TypeScript client that caught a renamed field at compile time. That's an API contract.
- Apollo or Relay asking for exactly the fields a component needs. That's GraphQL.

Now you're the one who decides how those things behave.

## Pagination: offsets shift, cursors don't

|  | Offset: `?offset=40&limit=20` | Cursor: `?limit=20&cursor=...` |
| --- | --- | --- |
| The query | Sort, skip 40 rows, take 20 | Take 20 rows that sort after the last one you saw |
| A note added while you scroll | Shifts every later page, so you see a note twice | Changes nothing: the next page starts after your last note |
| Page 1,000 | Reads and discards 19,980 rows first | Costs the same as page 1, with an index |
| Jump straight to page 37 | Yes | No, only next |

The picture shows the table's second row happening. Someone added a note after page 1 was loaded, so the offset's page 2 starts on a note that page 1 already showed. Press **Start again, on page 1**, and try it in an order of your own.

![An offset counts from the top, and the top moves](../images/ch10-pages.png)

*[Click here to play with this interaction](../assets/ch10-pages/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#47066fe5-80ba).*

The lab's cursor marks the last note of a page: its creation time, to the microsecond, and its id, which breaks ties. It's JSON in base64url (base64 with `-` and `_` instead of `+` and `/`, so it's safe in a URL). Clients must treat it as **opaque**: they send it back unchanged and never look inside. Opaque isn't secret, though: anyone can decode and edit it. That's safe here only because the owner check is in the query, so an edited cursor can move you around your own notes, and nowhere else.

This is keyset pagination: the cursor holds the sort key of the last row, and the query asks for rows that sort after it. That's why page 1,000 costs the same as page 1. The index on owner and time, from Chapter 6's migration, keeps each owner's notes in order. Postgres walks down its B-tree (Chapter 4) to the cursor's place in a few steps, and reads on from there. It can't do that for an offset, because the index stores the order of the rows, not how many come before each one.

The query asks for one row more than the page size. If that extra row exists, there's a next page. It also picks the page's notes before joining their tags. The first version of the lab's query joined first, and on 200,000 notes page 1 took 217 ms, because it gathered tags for every note before taking 21. Picking first, page 1 took about 1.5 ms, and a page 150,000 notes in about 1.3 ms.

**Adding pagination later is a breaking change.** Google's AIP-158 says so directly: "Adding pagination to an existing RPC is a backwards-incompatible change." A client that expected every note would silently get the first 20. So in this lab, paging is opt-in: `GET /notes` without `limit` or `cursor` answers exactly as before, and a new API should page from its first day.

The rest follows AIP-158 too. A missing or zero `limit` means the default, 20. Anything above 100 shrinks to 100. A negative one is an error. And a cursor works only with the filters it was made for, so the lab's cursor remembers the `tag`. The REST API uses its own names, `limit`, `cursor` and `nextCursor`, where AIP-158 says `page_size`, `page_token` and `next_page_token`; the gRPC service uses the AIP names.

One rule the lab bends: AIP-158 says page tokens "must not be user-parseable", because users who can take a token apart will, and then its format can never change. The lab's cursor is readable JSON, to keep the lab small. Hard problem 2 fixes that.

## Idempotency keys: safe retries for POST

A request times out. Did the note get created? The client can't know, so it must be able to retry safely. Chapter 3 introduced the fix and kept it in memory. Now it lives in Postgres, so it survives restarts, and so every copy of the app shares it once Chapter 13 runs several.

The client makes up a key per action, usually a UUID, and sends it as `Idempotency-Key`. Make it before the first try, for example with `crypto.randomUUID()` when the form opens, and keep it until an answer arrives. Then a double-click and every retry send the same key. A new key on each try would defeat the point, because the server would take every retry for a new request.

The server saves the first response under that key, for 24 hours, and answers every retry with it:

| The request | The answer |
| --- | --- |
| A new key | Runs it, and saves the response before sending it |
| The same key and the same body | The saved response again, with `Idempotent-Replayed: true` |
| The same key and a different body | `422`: a key means one request |
| The same key while the first is still running | `409`: retry in a moment |
| A first try that failed with a 5xx | The key is released, so a retry runs for real |

![Only the request that claims the key runs; every retry gets its saved answer](../images/ch10-idempotency-keys.png)

To claim a key is to insert its row into a table where each user's key can appear only once. It's the only step that two requests can't both win, which is why everything else hangs off it.

Four details make it correct:

- **Claim the key in one statement.** `INSERT ... ON CONFLICT DO NOTHING` lets exactly one request insert the row. A "check, then insert" leaves a gap where two requests both see no key. One statement closes the gap because the unique index on the primary key is checked as the row goes in: a second insert of the same key waits for the first to commit, then sees the conflict and does nothing. Two statements leave the gap: both requests can run their `SELECT` before either has inserted. A transaction around the two doesn't help under Postgres's default isolation level, Read Committed, because a `SELECT` there can't see a row that another request hasn't committed. Chapter 21 covers isolation levels.

  Here is that gap, in slow motion. Then pick **One INSERT**, and it closes.

  ![Looking and then inserting lets two requests both come first](../images/ch10-one-insert.png)

  *[Click here to play with this interaction](../assets/ch10-one-insert/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#47066fe5-80ba).*
- **Keys belong to one user.** Otherwise Bob could send Ada's key and receive her saved response, note and all.
- **Save before you send.** A fast retry must never find the key still "running" after the first response has gone out.
- **Store the body as `json`, not `jsonb`.** Postgres has two column types for JSON. `json` keeps the text exactly as it came. `jsonb` keeps a parsed, binary form, which is faster to query but reorders an object's keys, so the replay wouldn't be byte for byte the first response.

One gap stays open. The note and its saved response are two separate commits, so a crash or a lost connection between them can leave the key "running", or turn a note that was created into a 500, which a retry then repeats. Hard problem 1 closes it.

Old keys are removed only when the same key comes back, so a real service also purges rows older than a day on a schedule. That's a job for Chapter 9's worker.

The header is being standardized by the IETF (Internet Engineering Task Force), which publishes the RFCs behind HTTP and TLS. Stripe, the payments company, made it popular. The details differ. Stripe's v1 API replays a 500 too, and doesn't save a request that fails validation. The lab releases the key after a 5xx and saves a 400, so a corrected request needs a new key. The IETF draft writes the key in quotes, as in `Idempotency-Key: "8e03978e"`. Google APIs put the same idea in the request instead, as a `request_id` field (AIP-155).

## Contracts: OpenAPI and protobuf

A contract describes every path, parameter, request and response, in a file both sides read. **OpenAPI** is the standard format for an HTTP API's contract: one YAML or JSON file, with an entry for each path and method. It describes each body with **JSON Schema**, a standard for saying which fields a JSON value has, their types and limits, and which are required. Think of a TypeScript type that can be checked at run time. From an OpenAPI document you can generate docs, a TypeScript client for your frontend, and a mock server. The lab's contract test sends real requests and checks each response against the document, so a renamed or missing field fails a test. It checks only the requests it sends, so a contract test is a net, not a proof.

**Protocol Buffers** (protobuf) is the contract for gRPC, an RPC framework: you call a generated method, such as `client.GetNote(...)`, as if it were a local function, and gRPC sends it as an HTTP/2 request with a protobuf body. That convenience hides how different a network call is. It can time out with no answer, and a retry can run it twice unless the server deduplicates, which is the problem idempotency keys solve (Ref: DDIA: chapter 4 page 134-135). A `.proto` file defines messages and services, and code is generated or loaded from it. This is the lab's note. `repeated` marks a list, and `Timestamp` is a ready-made type for a moment in time:

```proto
message Note {
  string name = 1;  // "notes/{id}", set by the server (AIP-122)
  string title = 2;
  string body = 3;
  repeated string tags = 4;
  google.protobuf.Timestamp create_time = 5;
  google.protobuf.Timestamp update_time = 6;
}
```

On the wire, a field is sent as its number, not its name, which makes messages small and quick to parse. A note with only the title `Hi` takes 4 bytes, `12 02 48 69` in hexadecimal. The first byte holds the field number, 2, and the kind of value; the second holds the length, and the last two are the letters. The JSON `{"title":"Hi"}` takes 14 bytes. The numbers are also why you must never reuse one. Old code decodes by number, so if a new field reused number 3, old clients would read its value as the old field, or fail to parse it (Ref: DDIA: chapter 4 page 117-120). Chapter 18 is about evolving these schemas safely.

Here are both, byte by byte, with the first byte of the short one taken apart.

![Protobuf sends a field's number, never its name](../images/ch10-bytes.png)

## REST, gRPC and GraphQL

|  | REST with JSON | gRPC | GraphQL |
| --- | --- | --- | --- |
| Contract | OpenAPI, optional | `.proto`, required | A schema, required |
| On the wire | JSON over HTTP/1.1 or HTTP/2 | Binary protobuf over HTTP/2 | JSON, usually POSTed to one endpoint |
| Errors | HTTP status codes | gRPC status codes | An `errors` list, often with HTTP 200 |
| Streaming | Server-sent events, WebSockets | Built in, in both directions | Subscriptions: the server pushes a new result when the data changes |
| From a browser | Directly | Not directly: gRPC puts its status in HTTP/2 trailers, headers sent after the body, which page scripts can't read. gRPC-Web, a variant for browsers, needs a proxy that translates | Directly |
| Best fit | Public APIs, and a browser talking to its backend | Calls between services inside one organization (Ref: DDIA: chapter 4 page 135-136) | Many clients that need different shapes of one graph |

**GraphQL** looks different from the server's side. You publish a schema: types such as `Note` and `User`, their fields, and how they link, which is the graph. For each field you write a small function, a **resolver**, that fetches its value. One query can then ask for a note, its owner and the owner's other notes, which saves the browser two more round trips.

The cost moves to you. A resolver that loads one owner per note makes the N+1 queries of Chapter 1. A client can nest a query so deeply that it asks for most of your database, so servers limit a query's depth or its estimated cost. And since most queries are POSTs to one URL, browsers and CDNs can't cache answers by URL, as they do for a `GET`.

gRPC has its own status codes. Google's `google/rpc/code.proto` maps each one to the HTTP status you already know:

| HTTP | gRPC |
| --- | --- |
| 400 Bad Request | `INVALID_ARGUMENT` (3) |
| 401 Unauthorized | `UNAUTHENTICATED` (16) |
| 403 Forbidden | `PERMISSION_DENIED` (7) |
| 404 Not Found | `NOT_FOUND` (5) |
| 409 Conflict | `ALREADY_EXISTS` (6) when the thing you're creating is already there, or `ABORTED` (10) when another request got in the way, such as a transaction that lost a race |
| 429 Too Many Requests | `RESOURCE_EXHAUSTED` (8) |
| 500 Internal Server Error | `INTERNAL` (13) |
| 503 Service Unavailable | `UNAVAILABLE` (14) |

Inside Google, most services talk to each other in protobuf, and public APIs follow the AIPs: resources with names like `notes/123`, and standard methods such as Get, List and Create. The gRPC service in this lab uses those names, so its `.proto` should look familiar at work. When a change cannot be made compatible, you publish a new major version and run both. REST APIs usually put the version in the path, as in `/v1/notes`, and Google puts it in the proto package too, which is why `notes.proto` says `package notes.v1` (AIP-185). An optional new field or parameter needs no new version; removing or renaming one, or changing a default behavior, does (Ref: DDIA: chapter 4 page 136).

## Read alongside

**Core, this week:**

- **DDIA** chapter 4, section "Formats for Encoding Data", subsection "Thrift and Protocol Buffers", page 117-121; Thrift is Facebook's counterpart to protobuf and gRPC. Then section "Modes of Dataflow", subsection "Dataflow Through Services: REST and RPC", page 131-136.
- **AlgoMaster** API Design: [API Pagination](https://algomaster.io/learn/api-design/api-pagination), [Idempotency Keys](https://algomaster.io/learn/api-design/idempotency-keys), [Introduction to OpenAPI](https://algomaster.io/learn/api-design/introduction-to-openapi), [Introduction to gRPC](https://algomaster.io/learn/api-design/introduction-to-grpc) and [Protocol Buffers](https://algomaster.io/learn/api-design/protocol-buffers). If you skipped it in Chapter 3, read [Offset vs Cursor Pagination](https://algomaster.io/learn/api-design/offset-vs-cursor-pagination) too.
- **Free:** Google's [AIP-158: Pagination](https://google.aip.dev/158) and [AIP-155: Request identification](https://google.aip.dev/155), and the IETF draft [The Idempotency-Key HTTP Header Field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/).

**Go deeper:**

- **AlgoMaster** API Design: [OpenAPI Document Structure](https://algomaster.io/learn/api-design/openapi-document-structure), [gRPC Service Design](https://algomaster.io/learn/api-design/grpc-service-design), [REST vs gRPC vs Thrift for Microservices](https://algomaster.io/learn/api-design/rest-vs-grpc-vs-thrift-for-microservices), [Why GraphQL?](https://algomaster.io/learn/api-design/why-graphql), [GraphQL Pagination](https://algomaster.io/learn/api-design/graphql-pagination) and [API Versioning Strategies](https://algomaster.io/learn/api-design/api-versioning-strategies). Newsletter: [REST vs GraphQL](https://blog.algomaster.io/p/rest-vs-graphql) and [Master the Art of REST API Design](https://blog.algomaster.io/p/master-the-art-of-rest-api-design).
- **AlgoMaster** API Design: [Retries and Duplicate Requests](https://algomaster.io/learn/api-design/retries-and-duplicate-requests), the problem idempotency keys solve; [Filtering Collections](https://algomaster.io/learn/api-design/filtering-collections), for filters such as `tag` on a paged list; and [Deadlines, Cancellation, and Errors](https://algomaster.io/learn/api-design/deadlines-cancellation-and-errors), for gRPC. Newsletter: [Top 6 API Architecture Styles](https://blog.algomaster.io/p/top-6-api-architecture-styles).
- **Free:** more AIPs: [121](https://google.aip.dev/121) (resource-oriented design), [122](https://google.aip.dev/122) (resource names), [132](https://google.aip.dev/132) (List), [180](https://google.aip.dev/180) (backwards compatibility) and [193](https://google.aip.dev/193) (errors).
- **Free:** Stripe's [Idempotent requests](https://docs.stripe.com/api/idempotent_requests), and Brandur Leach's [Implementing Stripe-like Idempotency Keys in Postgres](https://brandur.org/idempotency-keys), which also handles crashes mid-request. Markus Winand's [no-offset](https://use-the-index-luke.com/no-offset) page, on why offsets get slow.
- **Free:** the [OpenAPI 3.1 specification](https://spec.openapis.org/oas/v3.1.0), gRPC's [introduction](https://grpc.io/docs/what-is-grpc/introduction/), [core concepts](https://grpc.io/docs/what-is-grpc/core-concepts/) and [status codes](https://grpc.io/docs/guides/status-codes/), the [proto3 language guide](https://protobuf.dev/programming-guides/proto3/), Google's [code.proto](https://raw.githubusercontent.com/googleapis/googleapis/master/google/rpc/code.proto) with the HTTP mapping, and GraphQL's own page on [pagination](https://graphql.org/learn/pagination/).
- **Jordan has no life** (YouTube): [Data Serialization Frameworks](https://www.youtube.com/watch?v=E7Gk8etqkgU). Chapter 18 returns to these formats, and to changing a schema safely.

## Lab

From the repo root:

```bash
cp -R starters/ch10/. notes-app/
cd notes-app
npm install @grpc/grpc-js @grpc/proto-loader
npm install --save-dev @apidevtools/swagger-parser ajv ajv-formats
DATABASE_URL=postgres://localhost/notes_dev npm run migrate
npm test
```

`@grpc/grpc-js` is gRPC for Node, and `@grpc/proto-loader` reads a `.proto` file when the program starts, so there's no code to generate. The other three serve the contract test. `swagger-parser` reads `openapi.yaml` and checks that it's valid (Swagger is OpenAPI's old name), `ajv` checks a JSON value against a JSON Schema, and `ajv-formats` teaches it formats such as `uuid` and `date-time`.

The copy adds these files and replaces none:

- `migrations/003_idempotency_keys.sql` and `notes.proto`, which are complete
- three starters: `cursor.mjs`, `idempotency.mjs` and `grpc-server.mjs`
- `openapi.yaml`, a contract that covers the notes, import, job and health routes, and is complete except for `/notes`
- three test files: `ch10.test.mjs` (9 tests), `ch10-openapi.test.mjs` (3) and `ch10-grpc.test.mjs` (3). Each uses its own Postgres database.

All 70 earlier tests still pass. Of the 15 new ones, 14 fail. The one that passes checks that `openapi.yaml` is valid OpenAPI 3.1: the partial contract already is, and your job is to keep it that way.

### Step 1: cursors and listPage

`cursor.mjs`, the starter:

```js
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message) => Object.assign(new Error(message), { status: 400, code: 'invalid_cursor' });

// A cursor marks the last note of a page: its created_at, in whole microseconds since 1970 (a string of
// digits, taken straight from Postgres, because a JS Date keeps only milliseconds), and its id, which
// breaks ties. It also remembers the tag filter it was made for. To clients it's opaque: base64url of a
// little JSON.
// TODO: return that base64url string.
export function encodeCursor({ position, id, tag = null }) {
  throw new Error('not implemented');
}

// TODO: the reverse of encodeCursor. Returns { position, id }. Throw invalid('...') for a cursor that
// isn't valid base64url JSON, whose position isn't a string of 1 to 18 digits (more can overflow
// Postgres's bigint), or whose id isn't a UUID, and for one made for a different tag filter. Opaque
// isn't secret: anyone can decode and edit a cursor. That's safe here because the owner check is in the
// query, so an edited cursor can only move you around your own notes.
export function decodeCursor(cursor, { tag = null } = {}) {
  throw new Error('not implemented');
}
```

Then add a new method to `store-pg.mjs`, beside `list`, which stays as it is:

- `listPage({ tag, limit = 20, cursor, ...scope })` takes the same scope as every other method.
- It returns `{ notes, nextCursor }`, newest first, with `nextCursor` null on the last page.
- Sort by `created_at DESC, id DESC`, and fetch `limit + 1` rows to learn whether there's a next page.
- Pick the page's notes first, then join their tags, or every page reads every note the owner has. Hint 1 shows how.

### Step 2: GET /notes pages, when asked

In `app.mjs`, change `GET /notes`:

- With neither `limit` nor `cursor`, answer exactly as before: `{ notes }`, every note.
- Otherwise read `limit`. Missing or 0 means 20, and above 100 means 100. Anything that isn't a whole number of 0 or more gets a 400 `invalid_request`.
- Answer what `store.listPage` returns. A bad cursor already carries status 400 and code `invalid_cursor`, which your error handler from Chapter 6 passes on.

### Step 3: idempotency keys

`idempotency.mjs`, the starter:

```js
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
```

Then, in `app.mjs`, `createApp` takes a sixth option, `idempotency = null`. Put it in front of the `POST /notes` handler, and skip it when it's missing:

```js
app.post('/notes', idempotency ?? ((req, res, next) => next()), async (req, res) => {
```

### Step 4: finish the contract

`openapi.yaml` documents the notes, import, job and health routes, except `/notes`. It leaves out the sign-in routes. Its comments say what's missing: `GET /notes` with its paging parameters, `POST /notes` with the `Idempotency-Key` header, and the `NoteList` and `NotePage` schemas. Copy the style of `/notes/{id}`. Under `paths`, each URL has an entry per method, with its parameters, its body and one response per status code. Under `components` sit the pieces used more than once, and a reference such as `#/components/schemas/Note` points to one of them. The contract test then sends real requests, and checks every answer against what you wrote.

### Step 5: the gRPC service

First, give `createAuth` in `auth.mjs` a function that finds the user for a session token. Move the lookup out of `requireUser` into `userForToken(token)`, which returns the user or null. Have `requireUser` call it, and return it alongside `router`, `requireUser` and `startSession`.

`notes.proto` is complete. In `grpc-server.mjs`, the loading, error mapping, sign-in check and startup are complete. The error mapping turns an error's HTTP status into the matching gRPC code, as in the table above. You write the three methods:

```js
  // TODO: the three methods. Each starts with signedIn(call) and answers with toMessage(note).
  //   CreateNote: call.request.note holds title, body and tags. Check them like POST /notes does,
  //     answering INVALID_ARGUMENT for a bad one, then store.create(...) for the signed-in user.
  //   GetNote: call.request.name is "notes/{id}"; idFrom() gives the id. Admins may read anyone's note,
  //     like GET /notes/:id. No note: NOT_FOUND, whether it's missing or someone else's.
  //   ListNotes: page_size (0 means 20, above 100 counts as 100, negative is INVALID_ARGUMENT) and
  //     page_token map onto store.listPage's limit and cursor. Answer { notes, next_page_token },
  //     with '' on the last page.
```

### Step 6: wire it in and try it

Add an optional `GRPC_PORT` to `loadConfig`, checked like `PORT`, and returned as `grpcPort` (null when it's not set). In `server.mjs`, import `createIdempotency`, `createGrpcServer` and `startGrpcServer`. Pass `idempotency: createIdempotency({ pool })` to `createApp`, and start gRPC before `startServer(...)`:

```js
let grpcServer = null;
if (config.grpcPort) {
  grpcServer = createGrpcServer({ store, authenticate: auth.userForToken });
  console.log(`gRPC listening on port ${await startGrpcServer(grpcServer, { port: config.grpcPort, host: '0.0.0.0' })}`);
}
```

Listening on `0.0.0.0` accepts connections on every network interface, so other machines can reach the port. `127.0.0.1` would accept only this one.

Then make `onShutdown` stop gRPC first: `await new Promise((resolve) => (grpcServer ? grpcServer.tryShutdown(resolve) : resolve()));`.

Start the app with `GRPC_PORT=50051`, sign in through your UI, and copy your `sid` cookie from DevTools. Save this as `list-notes.mjs` in `notes-app/`, and run `node list-notes.mjs <your sid>`:

```js
import grpc from '@grpc/grpc-js';
import { Notes } from './grpc-server.mjs';

const client = new Notes('127.0.0.1:50051', grpc.credentials.createInsecure());
const metadata = new grpc.Metadata();
metadata.set('authorization', `Bearer ${process.argv[2]}`);
client.ListNotes({ page_size: 2 }, metadata, (err, reply) => {
  console.log(err ? `${grpc.status[err.code]}: ${err.details}` : JSON.stringify(reply, null, 2));
  client.close();
});
```

`Metadata` is gRPC's name for request headers. `createInsecure()` means no TLS, which is fine on your own machine but not across a network. The same two notes that `GET /notes?limit=2` returns come back over gRPC. Run it with a wrong token, and you get `UNAUTHENTICATED: Sign in first`. Then send one `POST /notes` twice with `curl` and the same `Idempotency-Key`, and check that you get one note.

<details><summary>Hint 1: the keyset condition in SQL</summary>

Postgres compares rows left to right: `(n.created_at, n.id) < (a, b)` means "older, or the same time with a smaller id". These two expressions get a note's position out as microseconds, and turn a cursor's microseconds back into a timestamp. The epoch is midnight UTC on January 1, 1970, and `::` converts a value to another type:

```sql
(extract(epoch FROM n.created_at) * 1000000)::bigint::text AS position
'epoch'::timestamptz + $3::bigint * interval '1 microsecond'
```

A JavaScript `Date` keeps only milliseconds, so using one would skip or repeat notes created in the same millisecond.

Pick the page from `notes` alone, in a `WITH page AS (...)` that sorts and applies `LIMIT`, then join the tags onto just those rows. `WITH` names a subquery, so the rest of the statement can read `page` as if it were a table. Postgres can then turn the row comparison into an index condition: it uses the comparison to choose where in the index to start, right at the cursor, instead of checking it on every row.

</details>

<details><summary>Hint 2: saving before sending</summary>

Keep the original: `const send = res.json.bind(res)`. Replace `res.json` with a function that starts the database write, then calls `send(body)` once it has finished. Express handlers call `res.json(...)` last and ignore what it returns, so the answer can wait for the save. Restore `res.json = send` first. If the save fails, pass the error to `next`, so the error handler can still answer; a rejection nobody handles would crash the server. If releasing the key after a 5xx fails, send the 5xx anyway. The error handler has already run once, and a second `next(err)` would reach Express's own, which answers with an HTML page.

</details>

<details><summary>Hint 3: OpenAPI 3.1 and null</summary>

OpenAPI 3.1 uses JSON Schema, so "a string or null" is `type: [string, 'null']`. The older `nullable: true` belongs to 3.0. `oneOf` needs exactly one schema to match. A page has `nextCursor`, so it can match `NoteList` only if `NoteList` allows extra fields. That's why `NoteList` sets `additionalProperties: false`.

</details>

## Break it

1. **Page by offset.** Make `listPage` skip rows with `OFFSET`, using a cursor that holds only the number of rows to skip. The test "notes created between page requests are neither skipped nor repeated" fails, and so do the two that check cursors. Its second page starts with the two notes you already saw on page one, and the two oldest notes are pushed onto a fourth page that the test never reads. Offsets repeat rows when notes are added in front, and skip rows when notes in front are deleted.
2. **Check, then insert.** In the middleware, claim the key with a `SELECT`, and then a plain `INSERT` if the key wasn't there. The concurrency test fails with `every other request is a replay or a 409, got 500`. Behind each 500 is Postgres's `duplicate key value violates unique constraint "idempotency_keys_pkey"`: several requests saw no key, and all tried to insert it. The test gives every idempotency query a 20 ms delay, as a busy database would. Without that delay, each request usually finishes both steps before the next arrives, so the race hides in almost every run. That's why the claim must be one statement.
3. **Use jsonb.** Change the `body` column in the migration to `jsonb`. The retry test fails with `the replay is the first response, byte for byte`: in the replay, `"body"` now comes before `"title"`. The restart test fails for the same reason.
4. **Let the contract drift.** In `GET /notes`, rename `nextCursor` to `next_cursor` in the response. The tests that page through notes fail, and so does the contract test, with `GET /notes 200 doesn't match its schema: data must NOT have additional properties, data must have required property 'nextCursor', data must NOT have additional properties, data must match exactly one schema in oneOf`. The test tried the answer against both shapes. The first complaint is `NoteList`'s, which allows no field but `notes`, and the next two are `NotePage`'s. A generated client would have broken in exactly the same place.

## Check

**1. A note is created while you scroll. Why do you see one note twice with offset paging, but not with a cursor?**

<details><summary>Answer</summary>

An offset counts rows from the start. The new note is at the start, so every row moves one place along, and the next page begins with a row you already saw. A cursor says "start after this note", which doesn't move when new notes arrive.

</details>

**2. Adding `limit` and `nextCursor` to a list endpoint only adds fields. Why is it still a breaking change?**

<details><summary>Answer</summary>

The fields are new, but the behavior changes. A client that expected every note now silently gets only the first page, and doesn't know to ask for more. That's why AIP-158 says to paginate from the start, and why this lab made paging opt-in.

</details>

**3. Why must idempotency keys belong to one user?**

<details><summary>Answer</summary>

The server answers a repeated key with the saved response. If keys were shared, Bob could send Ada's key and receive her saved response, including her note. Scoping keys by owner is the same object-level authorization rule as Chapter 6's, applied to a new table.

</details>

**4. Why save the response before sending it, and why release the key after a 5xx?**

<details><summary>Answer</summary>

If the response went out first, a fast client could retry before the save, find the key still running, and get a 409 for a request that had already succeeded. A 5xx means the request failed, perhaps before it did anything, so keeping its key would turn every retry into a replay of the failure. It has a cost: if the note was committed and only the answer was lost, the retry makes a second one, which Hard problem 1 prevents.

</details>

**5. When would you choose gRPC over REST, and when GraphQL?**

<details><summary>Answer</summary>

gRPC fits calls between your own services: a required contract, small binary messages, streaming, and generated clients in every language. REST fits public APIs and browsers, which speak HTTP and JSON natively. GraphQL fits when many clients need different shapes of the same data, such as a web app and two mobile apps, and you're willing to guard against expensive queries.

</details>

## Hard problems

**1. Survive a crash between the note and its saved response.** If the process dies after creating the note but before saving the response, the key stays "running" until it's 24 hours old. Until then every retry gets 409, and the first one after that creates a second note. A save that fails does the same. Fix it in two parts. First, give each claim a lease: a retry may take over a claim older than 60 seconds. Second, make the takeover safe, by deriving the note's id from the owner and the key (a [name-based UUID](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.5) turns the same text into the same id every time), so a second create hits the same primary key. Done when a test that deletes the saved response but keeps the note shows a retry, after the lease, returning that same note.

**2. Page tokens that clients can't read.** AIP-158 wants page tokens that users can't take apart. Encrypt the cursor with AES-256-GCM, a standard cipher with a 256-bit key, using `createCipheriv` from `node:crypto` and a key from a new `PAGE_TOKEN_KEY` setting. Each token also needs its own IV (initialization vector), 12 fresh random bytes that travel with the token in the clear. Using one IV twice with the same key breaks the cipher. GCM also authenticates: it adds a short tag computed from the key and the contents, so a token that's been tampered with fails to decrypt. Done when a token no longer decodes to readable JSON, a token with a character in the middle changed gets `400 invalid_cursor`, and all Chapter 10 tests still pass.

**3. A generated client.** Generate TypeScript types from `openapi.yaml`, with a tool such as `openapi-typescript`, and use them in your UI. Add a "Load more" button that pages with cursors. Done when the UI pages through 50 notes, and TypeScript refuses to compile if you misspell `nextCursor`. (`GET /notes` answers a `NoteList` or a `NotePage`, so give your paging code the `NotePage` type.)

**4. GraphQL and the N+1 problem.** Add a `/graphql` endpoint, with a server library such as [GraphQL Yoga](https://the-guild.dev/graphql/yoga-server). Give it `notes(first, after)`, following the [Relay connection spec](https://relay.dev/graphql/connections.htm), the usual way a GraphQL list pages by cursor, and give each note an `owner { email }`. Count the SQL queries for one page: you'll find one for the notes plus one per note. Then batch the owner lookups with a DataLoader, from the `dataloader` package, which collects the owner ids asked for in one tick and loads them in one query. Done when a page of 20 notes takes 2 SQL queries instead of 21.

**5. What does page 5,000 cost?** A table has 1 million notes, and the API shows 20 per page. To serve page 5,000 with `OFFSET`, how many rows does Postgres read? With a cursor and an index on the sort columns?

<details><summary>Answer</summary>

Page 5,000 starts after 4,999 × 20 = 99,980 rows. With `OFFSET 99980 LIMIT 20`, Postgres reads all 99,980 and throws them away, then returns 20: about 100,000 rows of work for 20 results. With a cursor, the index lets it jump straight to the last note seen and read 20 rows, the same as page 1. The exact cost depends on the plan, but the gap grows with every page.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [API Design](https://algomaster.io/learn/system-design-interviews/api-design) and [Design Payment System](https://algomaster.io/learn/system-design-interviews/design-payment-system), where safe retries matter most.

## Write-up

In `notes/ch10.md`, review your notes API as if it were going to a design review at work. Cover pagination, retries, errors and versioning. End with the one change you'd make before letting anyone outside your team call it.

## At work

Open your team's API definitions: `.proto` files, or an OpenAPI document.

1. Pick one List method. How does it page, what's its default page size, and what's its maximum?
2. Pick one Create method. Is it safe to retry, for example with a `request_id`?
3. Compare both with AIP-158 and AIP-155, and note any difference.
4. Ask the API's owner why it differs. There's often a good reason, and it's worth knowing.

Log the work in `notes/work-log.md` in general terms, without system names.
