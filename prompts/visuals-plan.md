# Plan: the visuals of Parts I and II

**All 44 are built** (2026-12-25). Two kinds changed on the way: 13.1 (where `SIGTERM` stops) is static, because its three trees teach it side by side, and Part II's map is interactive, so the app grows a chapter at a time. The widget ids are in `AGENTS.md`'s tab list.

Written 2026-12-25, from two reading reviews. Each row's number points to its full spec: steps, controls, first frame, facts with line numbers, placement, the sentence beside it, and what would spoil the lab or a Check. Part I's specs are in [visuals-report-part-1.md](visuals-report-part-1.md), Part II's in [visuals-report-part-2.md](visuals-report-part-2.md). Line numbers are the book's on 2026-12-25, before any visual went in.

Rank: 3 = a learner would have stalled without it, 2 = clearly faster with it. Size: S (a shape), M (a stepper or slider), L (a simulation with real logic).

## Totals

| | Interactive | Static | Image | All |
| --- | --- | --- | --- | --- |
| Part I | 13 | 5 | 0 | 18 |
| Part II | 19 | 6 | 1 | 26 |
| Both | 32 | 11 | 1 | 44 |

Two of the 32 interactive ones, 3.2 and 6.1, turn a chapter's existing picture into an interactive one, in place. The other 42 are new. Eight of the ten existing pictures need a small fix.

Order: Part I by chapter (1, 3, 4, 5, then what's left of 2 and the part page), then Part II by chapter. The owner starts reading on 2027-01-04.

## Part I

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 1.1 | Lab Part A, "Each number counts from the start of the request" | Static | One bar cut into stages, with curl's five timers above it and DevTools' labels below | Ch 1; curl's man page; Chrome's network reference | 2 | S |
| 1.2 | "Where the time goes", "One request's time also says little on its own" | Interactive | A slider for how many of 1,000 requests are slow; the average drifts, p99 jumps | Ch 1's own example (980 at 50 ms, 20 at 2 s) | 2 | M |
| 1.3 | Lab Part B, "Frameworks hide the fact that HTTP/1.1 is just text" | Static | A request and a response as raw text, every line end visible | Ch 1; RFC 9112 section 2.1 | 2 | S |
| 2.2 | HTTP versions table, last row | Interactive | The handshakes message by message, for a new, an HTTP/3 and an open connection | RFC 9293, 8446, 9000; timed on a 100 ms link | 3 | M |
| 2.1 | "A stream is one request and its response" | Interactive, animated | One lost packet over HTTP/2 and HTTP/3: arrived against handed over | RFC 9114 section 1.1, 9000 section 2.2 | 3 | M |
| 2.4 | "Slow start" | Interactive | Packets per round trip, with sliders for the response and the connection's age | RFC 6928; measured on a 100 ms link | 2 | M |
| 2.5 | "When no cache has the answer" | Static | The resolver asks a root, a .com and an example.com server in turn | RFC 1034 section 5.3.3 | 2 | S |
| 2.3 | TLS, "In TLS 1.3 the two sides agree on keys first" | Interactive | Both sides make the same key from public values, in toy numbers, and what the wire shows | RFC 8446 sections 2, 4.2.8 and 4.4.3 | 2 | M |
| 3.1 | "Retries matter because a network call isn't a function call" | Interactive | The request or the reply is lost: the client sees the same thing, the server doesn't | Ch 3's table and store; RFC 9110 section 9.2.2 | 2 | M |
| 3.2 | Errors, "That's middleware with four parameters" | Interactive, in the existing picture | Pick a request and see which functions it meets | `app.mjs`'s TODOs and tests | 2 | M |
| 4.1 | Indexes, "Read it from the inside out" | Interactive | A query plan, field by field, and why a found row prints as `rows=0` | The quoted plan; PostgreSQL 16's "Using EXPLAIN" | 3 | M |
| 4.2 | Indexes, "Without an index, finding rows means reading every row" | Interactive | A B-tree lookup: four pages against 8,000 | The lab's data, measured first with `pageinspect` | 3 | M |
| 4.3 | "A `JOIN` combines rows from two tables" | Interactive | Where each result row comes from, `JOIN` against `LEFT JOIN` | Ch 4's query and result | 2 | M |
| 4.4 | Transactions, "Opening a Postgres connection costs" | Interactive | Ten pool slots and a queue: borrow, return, forget to return | Ch 4; node-postgres's docs | 2 | M |
| 5.1 | "use **expand and contract**" | Interactive | Renaming a column while two versions run, and what an early copy loses | Ch 5 lines 32 to 54, after its fix | 3 | L |
| 5.2 | "Say `SIGTERM` arrives 200 ms into a request" | Interactive | The same signal with no handler, a graceful one, and a stuck request | Ch 5; Cloud Run's container contract | 2 | M |
| 5.3 | Step 5, "This uses two hosted services" | Static | What the deploy commands set in motion, numbered as the lab's items | Ch 5 Step 5 | 2 | M |
| Map | The part page | Static | The request's path, and which chapter covers which stretch | The chapters | 1 | S |

Left out: 1.4 (the table's "if 1 ns were 1 second" column does it better), 2.6 (the numbered list does it; drawn, then dropped), 3.3 and 5.5 (the text is clear), 4.5 (words do most of it, and Chapter 7 returns to injection), 5.4 (three clear sentences; the first to add if there's room).

## Part II

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 6.1 | "Your server makes three random values" | Interactive, in the existing picture | Who holds `state`, `nonce` and the verifier at each step of Sign in with Google | `starters/ch06`; RFC 7636; OpenID Connect Core 3.1.3.7 | 3 | M |
| 6.2 | "Find users by Google's permanent id (`sub`)" | Static | Google sign-in meets an email that already has an account | `starters/ch06/google.mjs` | 2 | S |
| 6.3 | "Sessions or JWTs?", the row "Revoking it now" | Interactive | Sign out, then send a stolen copy: a session against a JWT | Ch 6's lines and its logout test | 2 | M |
| 7.1 | "Check `Origin`" | Interactive | What the browser sends, by whose page asks: your site, a sibling, another site | `starters/ch07/security.mjs` and its tests | 3 | M |
| 7.2 | "Any feature that fetches a URL for the user is a door" | Interactive | What your server can reach that the attacker can't | Ch 7's list, route and tests | 3 | M |
| 7.3 | "The ranges to refuse are wider than they look" | Interactive | Which bits a `/12` fixes, and which addresses it covers | Computed; checked against Ch 7's test addresses | 2 | M |
| 8.1 | "Delete rather than overwrite" | Interactive | Two clients and one key: each order of the writes, and what Redis holds at the end | Ch 8; DDIA chapter 11 page 452-453 | 3 | M |
| 8.2 | "Look at the p99 with one read at a time" | Static | A hundred reads in order: the 99th is always a miss | Ch 8's hit rate and costs | 3 | S |
| 8.3 | "A **stampede**, or thundering herd" | Static | A thousand misses, with and without the shared promise | Ch 8 and its starter's TODO | 2 | S |
| 9.1 | "A Redis stream is an append-only log" | Interactive | A stream, a group and its pending list as workers read, crash and claim | Ch 9's real transcript; Redis's docs | 3 | L |
| 9.2 | "Retries wait longer each time" | Interactive | Retries in waves, then spread by jitter | `backoff` in `starters/ch09/queue.mjs` | 2 | M |
| 10.1 | "Claim the key in one statement" | Interactive | Two requests, one key: check-then-insert against one `INSERT` | Ch 10's migration; PostgreSQL's docs | 3 | M |
| 10.2 | Pagination, "A note added while you scroll" | Interactive | A list that moves under you: offset against cursor | Ch 10's table and test | 2 | M |
| 10.3 | "On the wire, a field is sent as its number" | Static | The four bytes of a protobuf title | Ch 10; protobuf's encoding guide | 2 | S |
| 11.1 | The p99 query | Interactive | `histogram_quantile` read from the inside out | Ch 11's buckets; Prometheus's docs | 3 | M |
| 11.2 | "knowing which span is current" | Interactive | One thread, two requests, and whose span each call gets | Ch 11; Node's `AsyncLocalStorage` docs | 3 | M |
| 11.3 | "Histograms estimate percentiles" | Interactive | What a histogram keeps, and what it guesses | Ch 11's counts | 2 | M |
| 11.4 | Step 6, "**A trace:** open Explore" | Image | A real Grafana trace, as the learner will see it | A run in the sandbox | 2 | M |
| 12.1 | "Say a server answers every request in 10 ms" | Interactive | One freeze, seen by a closed and an open load test | Ch 12, after its fix | 3 | M |
| 12.2 | "The `Seq Scan` read every tag link" | Interactive | What Postgres reads for one page, before and after each fix | Ch 12's plan, counts and times | 3 | M |
| 13.1 | PID 1 and signals, the table | Static | Where `SIGTERM` stops, for three ways to write `CMD` | Ch 13's measurements; `pid_namespaces(7)` | 3 | M |
| 13.2 | "A Dockerfile is a list of steps" | Interactive | Which layers rebuild when a line of code changes | Ch 13's sizes and times | 2 | M |
| 13.3 | "A running container is an ordinary Linux process" | Static | Containers share a kernel; on a Mac it's the virtual machine's | Ch 13 | 2 | S |
| 14.1 | "Take a handler that makes one Postgres query" | Interactive | One thread's timeline: waiting overlaps, working doesn't | Ch 14 and its `event-loop-demo.mjs` | 3 | M |
| 14.2 | "An LRU cache keeps the most recently used" | Interactive | The cache's order as you use it, and the holes in `Map` | Ch 14's text and measurement | 2 | M |
| Map | The part page | Interactive | The app at the end of Chapter 13, each part marked with the chapter that adds it | The chapters | 2 | S |

Left out: 9.3 (the table before it says it), 12.3 (one clear bullet), 14.3 (the fix to Chapter 14's picture covers most of it).

## Existing pictures to fix, in place

Read on 2026-12-25: nothing overlaps or is cut off in any of the ten. The rest match their chapters.

| Chapter | Problem | Fix |
| --- | --- | --- |
| 1 | The response comes out of "Services, DB", and nothing returns to the browser | A two-way arrow between 7 and 8, and the response from 7 to the browser |
| 3 | "memory, then SQL" almost touches its box; the 400s from validation come from the handler, not the error handler | With 3.2 |
| 6 | Only the ID token check is drawn, though the text says "each check in it stops a specific attack" | With 6.1 |
| 9 | Only Succeeded mentions an ack, though every path but a crash ends in one | Say so on the other two paths |
| 11 | The title says three signals share one trace id, but metrics carry none | A title that says two share it |
| 12 | The x-axis says "requests per second the test sent", but `RATE` counts only the reads | "Reads per second (`RATE`)" |
| 13 | "compose.yaml as it runs", without Grafana's container | Draw it |
| 14 | The task queue leaves out `setImmediate`, and no arrow goes from the call stack to the kernel | Add both |

## Text to fix, found by the reviewers and confirmed

Each goes in with its chapter's visuals, with an ERRATA row.

- **Chapter 5, expand and contract:** "one deploy per step", but step 5 is "Stop writing the old column, then drop it." Migrations run before the new code takes traffic, so one deploy would drop the column while old instances still write to it. It needs two deploys. Check 4's answer repeats it.
- **Chapter 12, the freeze:** "The 100 that arrive during the freeze all wait, so the p99 is about 900 ms" holds only if the server answers many requests at once, and the chapter has just used the same numbers for one at a time. One clause settles it.
- **Chapter 4, one lookup, two times:** 17.5 ms in the text and 18.640 ms in the plan. Say they're two runs.
- **Chapter 3:** "It leaves early only through the 404 handler ... or through the error handler" is true of this app, not of Express, as the chapter says later; and `fetch` interceptors see the response on its way back, which Express middleware doesn't.
