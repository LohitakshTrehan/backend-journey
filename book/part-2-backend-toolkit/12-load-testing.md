# 12 · Load testing and finding bottlenecks

You'll send your app the traffic of many signed-in users at once, find the request rate where it breaks, and trace the break to one query, then make two fixes that each roughly double the load the app can take. Surviving that load test, with sign-in, a cache, a background worker and metrics in place, is the Part II milestone.

## You already measure performance

Lighthouse and Web Vitals taught you two ways to measure a page. A lab test runs one page load on a machine you control. Field data, from real users, shows what they actually got. A server has the same two views, with one difference: on a server, the number of people arriving at once is what usually breaks things.

| On the frontend | On the backend |
| --- | --- |
| Lighthouse: a lab run that you control | A load test: traffic you generate, at a rate you choose |
| Web Vitals from real users | Production metrics, like Chapter 11's dashboards |
| A slow device or network | Too many requests for one resource: a CPU, a connection pool, a lock |

A server's latency rises slowly as traffic grows, until one resource runs out. From then on requests wait in a queue, and latency climbs steeply. That point is called the knee. A load test finds the knee before your users do, and tells you which resource it is.

## Open and closed load models

k6 sends requests from virtual users. How it starts them decides whether the test is honest.

| Model | How requests start | When the server slows down |
| --- | --- | --- |
| Closed (`constant-vus`) | Each virtual user sends its next request after the last one answers | The test sends fewer requests, so the queue never grows, and latency looks better than it is |
| Open (`constant-arrival-rate`) | Requests start at a fixed rate, whatever happened to earlier ones | Requests keep arriving, as real users do, and the queue shows |

So the load generator must keep sending requests independently of the response time, or the test keeps the queues artificially short (Ref: DDIA: chapter 1 page 16). Testing literature calls the error coordinated omission. In this lab's sandbox, against the unfixed app, 100 closed-model users with half a second between requests were meant to send 200 reads a second. They sent about 166, and reported a p99 of 241 ms for tag pages. The open model at 200 a second reported 306 ms. The closed test backed off exactly when the server struggled.

## What the load test does

`load/notes.js` acts like the app's users. In `setup()`, it signs in 50 users once, as browsers do, and keeps their session cookies. Then three scenarios run side by side:

- **browse**, at `RATE` requests per second: 40% first pages (`GET /notes?limit=20`), 30% tag filters (`GET /notes?tag=...&limit=20`), and 30% single notes, which go through the cache.
- **write**, at a tenth of that: new notes, each with an `Idempotency-Key`.
- **importPage**, one every 5 seconds: `POST /imports`, so the worker has jobs to run.

Tags are picked as real traffic would pick them: the k-th most popular tag in proportion to 1/k. Each request carries a `name` tag, such as `GET /notes/:id`, for the same reason Chapter 11 labels metrics by route: k6 would otherwise keep a separate series for every note id.

**Thresholds** turn the run into a test. If any is crossed, k6 prints which, and exits with code 99, so a script or CI job can fail on it:

```text
level=error msg="thresholds on metrics 'http_req_duration{name:GET /notes/:id}, http_req_duration{name:GET /notes?limit}, http_req_duration{name:GET /notes?tag}, http_req_duration{name:POST /notes}' have been crossed"
```

## Finding the bottleneck

Each tool narrows the search:

1. **The load test** says which route broke. At 200 requests a second, the unfixed app failed its latency thresholds, and tag pages were the slowest: a median of 72 ms and a p99 of 306 ms.
2. **Chapter 11's traces** say where a slow request spends its time. In a tag page's trace, nearly all of it is the `postgres.listPage` span.
3. **`pg_stat_statements`** ranks the SQL itself. It records every statement Postgres runs, with its calls and its total and mean time. In a 2-minute run at 100 requests a second, `listPage`'s query took 159.6 seconds of database time in all. The next statement on the list took 0.4 seconds.
4. **`EXPLAIN ANALYZE`**, with real parameters, shows why. For a user with 2,000 notes and the tag `work`, the query took 97 ms. Postgres read all 378,621 rows of `note_tags`, to collect every note with that tag, from every user, then kept the 22 it needed. These are lines of its plan, with the costs left out:

```text
->  Index Scan using notes_owner_created_idx on notes n  (actual time=96.222..96.307 rows=22 loops=1)
      Filter: (hashed SubPlan 1)
      SubPlan 1
        ->  Hash Join  (actual time=0.032..72.266 rows=80401 loops=1)
              ->  Seq Scan on note_tags nt_1  (actual time=0.004..32.989 rows=378621 loops=1)
```

`Filter: (hashed SubPlan 1)` is the subquery: run once, in full, and kept in a hash table that each of the user's notes is checked against. The planner expected the join inside it to return about 9,466 rows, the table's 378,621 divided by its 40 tags, and it returned 80,401. The `OR` itself is gone from the plan: Postgres dropped it once it saw a real tag, but only after it had decided to run the subquery this way.

`pg_stat_statements` groups calls by statement, with their values taken out, so tag pages and plain pages share one row: a mean of 19 ms hid tag pages near 45 ms and plain pages near 1 ms. That's why step 4 runs the query with a real tag.

There were two causes. First, no index starts with `tag_id`. The primary key, `(note_id, tag_id)`, is sorted by note, like a phone book sorted by last name: it can't find everyone named Ada without reading every page. Second, the query's shape hid the tag from the planner. The filter sat inside an `OR`, beside a test for a missing tag, and Postgres can't turn a subquery inside an `OR` into a join, so it ran the subquery once, in full, and hashed the result. The tag also arrived as a name, joined through `tags`, so the planner couldn't use that tag's own statistics. The planner chooses a plan from statistics: `ANALYZE`, which autovacuum also runs, samples each column and stores its most common values with their frequencies, and a histogram of the rest. From those it estimates how many rows each step returns, and picks the plan with the lowest estimated cost. A tag that arrives as a name, joined through `tags`, hides which tag it is, so the planner guessed with the average.

The fix takes two steps, and each helps a different case. These are `EXPLAIN ANALYZE` times for one user with 2,000 notes, over a few runs each:

| Version | Popular tag `work`, on 80,401 notes | Rare tag `astronomy`, on 2,343 notes |
| --- | --- | --- |
| Before | 97 ms | 66 ms |
| With an index on `note_tags (tag_id, note_id)` | 43–52 ms | 3–4 ms |
| With the index, and the query rewritten | 0.5–0.7 ms | 2–3 ms |

The index lets Postgres find a tag's notes without reading the whole table, which fixes rare tags. A popular tag still had to hash 80,401 notes. The rewrite looks the tag's id up first, and adds the filter only when there is a tag, so Postgres plans with that tag's own statistics. For a popular tag, it walks the user's newest notes and stops after 21; for a rare one, it reads the tag's few links from the new index.

## Each fix moved the knee

![Each fix roughly doubled the load the app could take](../images/ch12-knee.png)

Before the fixes, the app failed its thresholds from 200 requests a second. With the index, it passed at 300 and failed at 400. With both fixes it passed at 600, and failed at 800: k6 could send only 771 requests a second, and dropped 494 iterations. Finding what ran out there is Hard problem 4.

Two things in this picture are worth knowing for any service:

- **One slow query slows every route.** At 200 a second, before the fixes, single-note reads had a p99 of 173 ms, though they're cache hits taking about 2 ms. The tag query held Postgres's CPU and the pool's 10 connections, and everything else waited behind it. This is head-of-line blocking: a few slow requests hold the limited connections and CPU, and fast ones queue behind them (Ref: DDIA: chapter 1 page 15).
- **Near the knee, results swing.** Two runs at 250 a second gave tag-page p99s of 212 ms and 707 ms. When a queue is barely keeping up, small differences decide how long it grows. Run the test more than once, and quote the range.

## The Part II milestone

The milestone run used the fixed app at 200 requests a second for 2 minutes, with everything in place. Users signed in, the cache served 94% of single-note reads, the worker ran an import every 5 seconds, and the metrics went to Grafana. Every threshold passed: p99s of 6.1 ms for first pages, 8.9 ms for tag pages, 5.3 ms for single notes and 14.8 ms for creates. When it ended, the queue's depth gauge showed nothing waiting, pending or retrying.

Production services plan capacity from numbers like these: how much traffic one copy can take, measured by a load test, and how many copies the expected peak needs, with headroom. Chapter 13 starts running several copies of the app.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, section "Scalability", subsections "Describing Load", page 11-13, and "Describing Performance", page 13-17. The second includes the point about load generators that keep sending whatever the response time.
- **AlgoMaster** System Design: [Latency vs Throughput vs Bandwidth](https://algomaster.io/learn/system-design/latency-vs-throughput) and [Scalability](https://algomaster.io/learn/system-design/scalability). SQL: [EXPLAIN and Reading Execution Plans](https://algomaster.io/learn/sql-interview/explain-and-execution-plans) and [How Indexes Work](https://algomaster.io/learn/sql-interview/how-indexes-work).
- **Free:** k6's pages on [open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/) and [thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/), and Postgres's [Using EXPLAIN](https://www.postgresql.org/docs/16/using-explain.html).

**Go deeper:**

- **AlgoMaster** SQL: [Composite, Partial, and Covering Indexes](https://algomaster.io/learn/sql-interview/composite-partial-covering-indexes), [Query Optimization and Anti-Patterns](https://algomaster.io/learn/sql-interview/query-optimization-anti-patterns) and [Subquery Fundamentals](https://algomaster.io/learn/sql-interview/subquery-fundamentals). System Design: [Query Optimization](https://algomaster.io/learn/system-design/query-optimization). Newsletter: [The Hidden Cost of Database Indexes](https://blog.algomaster.io/p/the-hidden-cost-of-database-indexes) and [Top 15 Strategies to Reduce Latency](https://blog.algomaster.io/p/top-15-strategies-to-reduce-latency).
- **Free:** Postgres on [pg\_stat\_statements](https://www.postgresql.org/docs/16/pgstatstatements.html). Brendan Gregg's [USE method](https://www.brendangregg.com/usemethod.html), a checklist for finding the saturated resource. Markus Winand's [Use The Index, Luke](https://use-the-index-luke.com/), on how indexes work in every SQL database.

## Lab

Install k6 (`brew install k6`; on Linux, from k6's own package repository). From the repo root:

```bash
cp -R starters/ch12/. notes-app/
cd notes-app
npm test
```

The copy adds these files and replaces none:

- `load/tags.js` and `load/seed.mjs`, which seed a database with realistic data, and are complete
- `load/notes.js`, the k6 script, complete except for its options
- `test/ch12.test.mjs`, the 4 new tests, in their own Postgres database

All 96 earlier tests still pass. Three of the 4 new ones fail. The fourth checks that tag pages return the right notes, in order, through every cursor. It passes now, and your fix must keep it passing.

### Step 1: a database worth loading

The tests make their own small data set. The load test needs a big one, in a database of its own:

```bash
createdb notes_load
DATABASE_URL=postgres://localhost/notes_load npm run migrate
DATABASE_URL=postgres://localhost/notes_load node load/seed.mjs
```

The seed takes about a minute. It makes 50 users who can sign in, `load-1@example.com` to `load-50@example.com`, with 2,000 notes each, and 1,000 more users with 100 notes each: 200,000 notes in all, with about 380,000 tag links.

### Step 2: finish the load test

In `load/notes.js`, everything is written except the options:

```js
// TODO: replace these options with an open model and thresholds.
//   Scenarios, each with executor 'constant-arrival-rate', which starts iterations at a fixed rate
//   whether or not earlier ones have finished, as real users do:
//   - browse (exec: 'browse'): RATE iterations per second (rate: RATE, timeUnit: '1s'), for DURATION.
//   - write (exec: 'write'): a tenth of RATE, at least 1.
//   - importPage (exec: 'importPage'): one every 5 seconds (rate: 1, timeUnit: '5s').
//   Give each preAllocatedVUs and a larger maxVUs, so k6 can add users while responses are slow.
//   Thresholds make k6 fail the run, with exit code 99, when one is crossed:
//   - http_req_failed below 1%, and checks above 99%
//   - p(99) under 100 ms for GET /notes?limit, GET /notes?tag and GET /notes/:id, and under 200 ms for
//     POST /notes. Pick out one route by its name tag: 'http_req_duration{name:GET /notes?tag}'.
export const options = {
  scenarios: {
    browse: { executor: 'constant-vus', exec: 'browse', vus: 10, duration: DURATION }, // a closed model: replace it
  },
};
```

### Step 3: run it, and watch it break

Start the app and the worker against `notes_load`, as in Chapter 11, with `OTEL_EXPORTER_OTLP_ENDPOINT` set so Grafana gets the metrics. Then run the test, first at its default 100 requests a second, then at 200:

```bash
k6 run load/notes.js
RATE=200 DURATION=1m k6 run load/notes.js
echo $?
```

Look at the summary's THRESHOLDS section, and at the exit code that `echo` prints. Then open Grafana while a run is going, and look at Chapter 11's p99-by-route query and a slow tag page's trace.

### Step 4: find the slow query

Turn on `pg_stat_statements`, which needs a restart of Postgres:

```bash
psql -d notes_load -c "ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements'"
brew services restart postgresql@16
psql -d notes_load -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements"
```

Reset its counts, run a 1-minute test, then rank the statements by their total time:

```sql
SELECT pg_stat_statements_reset();
-- run k6 here
SELECT calls, round(total_exec_time) AS total_ms, round(mean_exec_time::numeric, 2) AS mean_ms,
       left(regexp_replace(query, '\s+', ' ', 'g'), 80) AS query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 5;
```

To see the plan with real values, `PREPARE` the query, and `EXPLAIN` an `EXECUTE` of it. Postgres works out each parameter's type from how the query uses it. Copy the SQL from your own `listPage`, and use the id of `load-1@example.com`:

```sql
PREPARE page AS
  -- your listPage query, with its $1 to $5 as they are
  ;
EXPLAIN (ANALYZE, BUFFERS) EXECUTE page('work', '<the user id>', NULL, NULL, 21);
```

Your `listPage` may not be the same as the reference's, and your slowest query may be another one. Follow the evidence, not this chapter's numbers.

### Step 5: fix it, and measure again

Add `migrations/004_note_tags_by_tag.sql`, with an index on `note_tags` that starts with `tag_id`. Include `note_id` too, so Postgres can answer from the index alone. Run `npm run migrate` against `notes_load`, then the tests, then the load test at 200 and at 400 requests a second.

Then change `listPage` in `store-pg.mjs`. Its results and its signature stay exactly the same, and every Chapter 10 test must still pass:

- When there's a tag, look its id up first, in `tags` by name. No such tag means an empty page: `{ notes: [], nextCursor: null }`.
- Add the tag filter to the query only when there's a tag, as `n.id IN (SELECT nt.note_id FROM note_tags nt WHERE nt.tag_id = ...)`, with the id as a parameter. No `OR` around the tag filter, and no join to `tags`.

Run the tests and the load test again. With both fixes, the reference passed at 400 requests a second, with a p99 of 8 ms for tag pages.

### Step 6: the milestone

Run the whole thing at 200 requests a second for 2 minutes, with the worker running and Grafana open:

```bash
RATE=200 DURATION=2m k6 run load/notes.js
```

Every threshold passes. In Grafana, check the cache hit rate, and that the queue's depth is back to 0 after the run. Copy the k6 summary into your write-up.

<details><summary>Hint 1: reading a plan</summary>

Read a plan from the inside out, and look for two things. A `Seq Scan` on a big table, especially inside a loop or a `SubPlan`, reads every row. And `rows=` in `actual time=... rows=...` against the estimate before it: a big gap means the planner guessed wrong, and chose its plan for a different query from the one that ran.

</details>

<details><summary>Hint 2: a condition that's only sometimes there</summary>

Build the SQL text from fixed strings, and keep every value a parameter. A piece like this, placed in the query's template literal, is safe, because its text comes from your code, never from the request:

```js
const tagFilter = tagId === null ? '' : 'AND n.id IN (SELECT nt.note_id FROM note_tags nt WHERE nt.tag_id = $5)';
```

Push the tag's id onto the parameter list only when you use it: Postgres refuses a parameter that the text never mentions. Give it the last number, after the four parameters every page has, so theirs stay the same with or without a tag.

</details>

<details><summary>Hint 3: when the test can't start</summary>

`load-1@example.com could not sign in` means the seed didn't run against the database the app uses. `dropped_iterations` in the summary means k6 ran out of virtual users: the server was so slow that `maxVUs` users were all waiting. That's a result too: the app couldn't keep up.

</details>

## Break it

1. **Close the model.** In a copy of `load/notes.js`, make `browse` a closed model, with `executor: 'constant-vus'`, `vus: 100`, and a `sleep(0.5)`, imported from `'k6'`, at the end of `browse()`, and run it with `RATE=200`. On paper that's 200 reads a second. Against the unfixed app, the reference sent about 166 a second, and reported a p99 of 241 ms for tag pages, against 306 ms from the open model. Writes looked better still: 251 ms against 492. The test backed off just as the server struggled, which is coordinated omission.
2. **Sign in on every request.** Make `browse()` sign in before each read. At 20 sign-ins a second, they took 96 ms at the median. At 50 a second, the median was 4.4 seconds and the p99 7.4 seconds, and k6 dropped 273 iterations. The scrypt hash runs on Node's thread pool, which has 4 threads, and no sign-in took less than 84 ms, so the app could hash at most about 47 passwords a second. Above that, the queue grows without limit. Real users sign in once and keep a session, so a load test should too.
3. **Rewrite without the index.** Leave `listPage` rewritten, and delete migration 004. The tests fail with `no index on note_tags starts with tag_id, so "which notes have this tag?" reads the whole table`, and with `a page examined 37883 of the 37838 rows in note_tags`. That's more rows than the table holds, because the plan read all of it, then each page note's own tags.
4. **Index without the rewrite.** Restore the migration, and put the old query back. Now the rare tag passes, and the popular one fails with `a page of 20 examined 8872 rows of note_tags; it needs a few hundred at most`. That's every note tagged `work`, from every user, hashed for a page of 20.

## Check

**1. Why does a closed-model test report better latency than users would see?**

<details><summary>Answer</summary>

Each virtual user waits for its answer before sending the next request. When the server slows down, fewer requests arrive, so queues stay short and the measured latency stays low. Real users keep arriving whatever the server is doing. An open model, such as `constant-arrival-rate`, keeps sending at the rate you chose, so the queue it measures is the one users would meet.

</details>

**2. `pg_stat_statements` showed a mean of 19 ms for `listPage`'s query, yet tag pages took about 45 ms. How?**

<details><summary>Answer</summary>

It groups calls by statement, and pages with and without a tag sent the same statement, with different parameters. The mean mixed tag pages, near 45 ms, with plain pages, near 1 ms. The total time still pointed at the right statement; the plan for one real tag showed why it was slow.

</details>

**3. Before the fix, single-note reads came from the cache, yet their p99 rose to 173 ms at 200 requests a second. Why?**

<details><summary>Answer</summary>

They share everything with the slow query: the Node process, the pool of 10 Postgres connections, and the machine's CPU. Each read still checks the session in Postgres, so it waited for a connection behind tag queries that each held one for tens of milliseconds. One saturated resource makes every request that touches it slow.

</details>

**4. Why did the index fix rare tags, but not popular ones?**

<details><summary>Answer</summary>

With the index, Postgres found a tag's notes without reading the whole table, but the query's shape still made it collect every note with that tag, from every user, before picking a page. That's about 2,300 rows for `astronomy`, but 80,401 for `work`. Only the rewrite let it walk one user's newest notes and stop after a page.

</details>

**5. Two runs at 250 requests a second gave p99s of 212 ms and 707 ms. What do you report?**

<details><summary>Answer</summary>

Both, as a range, and the fact that the rate is past the knee. Near saturation, a queue's length depends on small timing differences, so latency varies widely between runs. Below the knee, runs agree closely. Report capacity as the highest rate whose runs all pass, with headroom below it.

</details>

## Hard problems

**1. Find the knee automatically.** Add a scenario with the `ramping-arrival-rate` executor that raises the rate from 50 to 1,000 requests a second over 5 minutes. Record the rate at which tag pages' p99 first crosses 100 ms, from Grafana or from k6's output. Done when your write-up gives the knee for the app before and after each fix, measured twice each.

**2. A load test in CI.** Add a job to your GitHub Actions workflow that seeds a small database, starts the app, and runs a 30-second k6 test at a low rate, with thresholds. A small seed hides a missing index, so test the job itself. Done when a pull request that adds a 150 ms delay to `listPage` passes `npm test` but fails CI at the k6 step, and the same pull request without the delay passes.

**3. More sign-ins per second.** scrypt hashes run on libuv's thread pool, which has 4 threads unless `UV_THREADPOOL_SIZE` says otherwise. Measure sign-ins per second, and their p99, with 4 and with 8 threads on your laptop. Done when your write-up shows both, and explains why threads beyond your number of cores don't help.

**4. The next bottleneck.** With both fixes, the app failed at 800 requests a second. Find what ran out first, using Chapter 11's metrics, `top`, and the pool's waiting count. Then raise the knee with one change. Done when your write-up names the resource, the change, and the new knee, measured twice.

**5. Little's law.** A system's average number of requests in progress equals its arrival rate times the average time each one takes. Before the fix, tag pages arrived 60 times a second at 200 requests a second, and each held a Postgres connection for about 45 ms. How many of the pool's 10 connections did tag pages hold on average? And at 250 requests a second, if each took 70 ms?

<details><summary>Answer</summary>

60 a second × 0.045 seconds ≈ 2.7 connections, on average. At 250 requests a second, 75 tag pages a second × 0.07 seconds ≈ 5.3. Averages hide bursts: a moment with twice the average uses all 10, and every other query waits. The same law applies to CPU: the table was in memory, so each query kept a core busy while it ran, and 5.3 queries at once is more work than 4 cores can do. These numbers are approximate; the shape is the point.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [Capacity Estimation for System Design Interviews](https://algomaster.io/learn/system-design-interviews/estimation-cheatsheet).

## Write-up

In `notes/ch12.md`, tell the story of the bottleneck as a design review would hear it: the symptom, the evidence at each step, the cause, the fix, and the measurements before and after. Include your k6 summaries and your knee for each version.

## At work

For the service behind the request you traced in Chapter 1:

1. Find how much traffic one copy of it is expected to take, and where that number came from.
2. Find out whether anyone load-tests it, how, and when it last happened.
3. Find its slowest query or slowest dependency call, from its traces or its database's statistics.
4. Ask its owner what ran out first the last time it was overloaded.

Log what you found, without system names or numbers that aren't public.
