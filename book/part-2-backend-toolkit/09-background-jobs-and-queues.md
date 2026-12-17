# 9 · Background jobs and queues

Slow work moves off the request path, into a worker process that takes jobs from a queue. You'll build that queue on Redis Streams, and make it survive retries, crashes and duplicate deliveries.

## You already defer work

The browser taught you to keep slow work off the main thread: `setTimeout`, Web Workers, and service-worker Background Sync, which queues a request while offline and retries it later. A server's job queue is the same move. The request answers at once, and a separate worker process does the slow part.

Use a queue when work is slow, flaky or bursty (Ref: DDIA: chapter 4 page 136-137). Chapter 7's import is all three: it fetches someone else's page, which can take seconds or fail. Here are the two versions of the import, timed against the same page on this lab's sandbox:

| Route | What the client waits for | Measured |
| --- | --- | --- |
| `POST /notes/import` (Chapter 7) | The fetch, then the new note | 276 ms the first time, then 46–47 ms |
| `POST /imports` (this chapter) | A job id, with `202 Accepted` | 3–5 ms |

The client then asks `GET /jobs/:id` how the job is going. Google's API rules call this a long-running operation (AIP-151), and you've seen it in any upload that shows "processing".

## At most once, at least once, exactly once

A worker takes a job, does it, and then tells the queue it's done. This is called acknowledging, or "acking" (Ref: DDIA: chapter 11 page 445-446). When it acks decides what a crash costs:

| Delivery | The worker acks | A crash in the middle |
| --- | --- | --- |
| At most once | Before doing the work | Loses the job |
| At least once | After doing the work | Runs the job again, so it may run twice |
| Exactly-once effect | After, with a handler that's safe to repeat | Runs it again, and the second run changes nothing |

Across a network, no queue can promise that a job is delivered exactly once. A crash can always land after the work but before the ack. What you can get is an exactly-once **effect**: deliver at least once, and make a repeat harmless (Ref: DDIA: chapter 11 page 476-478). A handler that's safe to repeat is called **idempotent**.

The lab's import job makes itself idempotent with one trick: the new note's id is the job's id. A second run tries to insert the same primary key, Postgres refuses, and the handler knows the work is done. The check and the effect are one atomic step, in the same database. A separate "done" flag in Redis would leave a gap: a crash between creating the note and setting the flag would still make two notes.

## Redis Streams in five commands

A Redis stream is an append-only log of entries. A **consumer group** shares one stream among workers like a team shares an inbox: each entry goes to one worker, and stays assigned to that worker until it's acked (Ref: DDIA: chapter 11 page 444-445).

| Command | What it does |
| --- | --- |
| `XADD jobs * id <job id>` | Appends an entry. The web server does this. |
| `XGROUP CREATE jobs workers 0 MKSTREAM` | Creates the consumer group, reading from the start of the stream |
| `XREADGROUP GROUP workers <me> COUNT 1 STREAMS jobs >` | Takes the next new entry. It goes on the group's pending list, assigned to this worker. |
| `XACK jobs workers <entry id>` | Done: removes the entry from the pending list |
| `XAUTOCLAIM jobs workers <me> 60000 0-0` | Takes over entries that another worker has held for 60 s without acking: it probably crashed |

Three pieces sit beside the stream:

- **Each job's record**, in a hash, one key holding a small map of fields to values, like a JS object: its type, payload, owner, status and attempts. The stream carries only the job's id.
- **Retries**, in a sorted set, which keeps its members ordered by a number, the score. The score here is when each retry is due, so "every retry due by now" is one range query. Streams can't delay an entry, so a short Lua script moves due retries back onto the stream. Lua runs atomically inside Redis, so two workers can't both move one job.
- **Dead letters**, in a second stream. A job lands there after its last attempt, or at once for an error that a retry can't fix, such as a 404. Someone has to look at it.

Retries wait longer each time, with randomness, which is called **exponential backoff with jitter**. The lab waits a random time up to 2^(n−1) seconds before retry n, capped at 5 minutes. Without the randomness, every job that failed in the same second retries in the same second, and hits the recovering service all at once.

![A job is acknowledged only after it finishes, so a crash means a retry](../images/ch09-job-lifecycle.png)

Every path out of the worker ends in an ack, except a crash, and a crash is exactly what XAUTOCLAIM recovers from.

## Fail closed, and what Redis can lose

In Chapter 8 the cache **failed open**: with Redis down, reads went to Postgres. The queue has no such fallback, so `POST /imports` **fails closed**: it answers `503` with `Retry-After: 5`. An error the client can see and retry beats a job that silently vanishes. With Redis stopped, the lab's server answered `POST /imports` with 503, while `GET /notes/:id` still answered 200 in 4 ms.

Redis keeps everything in memory. By default it also writes a snapshot to disk every few minutes, so a crash loses the jobs queued since the last snapshot. With persistence off, as it was while this lab was being tested, a restart loses every queued job, and that happened to three jobs. It also loses the consumer group, so the lab's worker watches for Redis's NOGROUP error and creates the group again. Append-only-file persistence, which appends every write to a file on disk, with `appendfsync everysec`, which forces that file to disk once a second, loses at most about one second of writes. Brokers built for queues, such as Kafka, Pub/Sub or SQS, store messages on disk, and copies of them on other machines.

Two more limits to know:

- **One write, two systems.** If a request had to save a Postgres row and queue a job, a crash between the two would lose one of them (Ref: DDIA: chapter 11 page 452-453). The usual fix is the **outbox pattern**: write the job into a Postgres table in the same transaction, and let a relay move it to the queue. That's Hard problem 1.
- **Shutdown.** On SIGTERM, the worker finishes the job in hand, then exits (Chapter 5). An idle worker exits when its blocking read times out: 2.17 s after SIGTERM in this lab.

Google Cloud offers this as Cloud Tasks and Pub/Sub. Pub/Sub even offers exactly-once delivery, with conditions. Once an ack succeeds, it won't redeliver the message, and it tells a pull subscriber whether each ack succeeded. A handler that crashes before acking still runs again, so it must still be idempotent. The guarantee also holds only within one cloud region, and not for push subscriptions, which ack through their HTTP response.

## Read alongside

**Core, this week:**

- **DDIA** chapter 11, section "Transmitting Event Streams", subsection "Messaging Systems", page 441-446, especially "Acknowledgments and redelivery", page 445-446. Then section "Processing Streams", subsection "Fault Tolerance", page 476-479, the part on idempotence, page 478.
- **AlgoMaster** System Design: [Message Queues](https://algomaster.io/learn/system-design/message-queues), [Delivery Semantics](https://algomaster.io/learn/system-design/delivery-semantics), [Dead Letter Queues](https://algomaster.io/learn/system-design/dead-letter-queues) and [Idempotency](https://algomaster.io/learn/system-design/idempotency). API Design: [Asynchronous API Patterns](https://algomaster.io/learn/api-design/asynchronous-api-patterns) and [Long-Running Operations](https://algomaster.io/learn/api-design/long-running-operations).
- **Free:** Redis's [introduction to streams](https://redis.io/docs/latest/develop/data-types/streams/) and its page on [XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/). Marc Brooker's [Exponential Backoff And Jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/), on the AWS Architecture Blog.

**Go deeper:**

- **DDIA** chapter 4, section "Modes of Dataflow", subsection "Message-Passing Dataflow", page 136-139, and chapter 11's "Partitioned Logs", page 446-451, the design behind Kafka.
- **AlgoMaster** System Design: [Outbox Pattern](https://algomaster.io/learn/system-design/outbox-pattern). Kafka: [Message Delivery Guarantees](https://algomaster.io/learn/kafka/message-delivery-guarantees) and [Designing Idempotent Consumers](https://algomaster.io/learn/kafka/designing-idempotent-consumers). API Design: [Retryable vs Non-Retryable Errors](https://algomaster.io/learn/api-design/retryable-vs-non-retryable-errors) and [Timeouts, Retries, and Exponential Backoff](https://algomaster.io/learn/api-design/timeouts-retries-and-exponential-backoff). Newsletter: [What are Message Queues and When to Use Them?](https://blog.algomaster.io/p/message-queues) and [What is Idempotency in Distributed Systems?](https://blog.algomaster.io/p/idempotency-in-distributed-systems)
- **AlgoMaster** System Design Interviews: [Preventing Duplicate Processing](https://algomaster.io/learn/system-design-interviews/deduplicating-data) and [Scheduling Delayed and Recurring Jobs](https://algomaster.io/learn/system-design-interviews/scheduling-delayed-and-recurring-jobs), the problems behind this chapter's idempotent handler and delayed retries. API Design: [Webhooks](https://algomaster.io/learn/api-design/webhooks), the push alternative to polling `GET /jobs/:id`. Newsletter: [Kafka vs RabbitMQ vs SQS](https://blog.algomaster.io/p/kafka-vs-rabbitmq-vs-sqs).
- **Free:** Redis on [persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/). Google Cloud on [Pub/Sub's exactly-once delivery](https://cloud.google.com/pubsub/docs/exactly-once-delivery) and on [choosing Cloud Tasks or Pub/Sub](https://cloud.google.com/tasks/docs/comp-pub-sub). The SRE book's [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/), on how retries can turn a slowdown into an outage. Brandur Leach's [Transactionally Staged Job Drains in Postgres](https://brandur.org/job-drain), the outbox pattern in practice.
- **Jordan has no life** (YouTube): [Kafka vs. RabbitMQ](https://www.youtube.com/watch?v=_5mu7lZz5X4), [Kafka Consumer Groups](https://www.youtube.com/watch?v=ouVAhSpEdUM), the idea Kafka popularized and Redis Streams named theirs after, and [Durable Execution (Temporal/Inngest)](https://www.youtube.com/watch?v=GT9k8OSjzX8).

## Lab

From the repo root:

```bash
cp -R starters/ch09/. notes-app/
cd notes-app
npm pkg set scripts.worker='node worker.mjs'
npm test
```

The copy adds four files and replaces none:

- `queue.mjs`, the queue. The plumbing is done; you write the part that runs jobs.
- `jobs.mjs`, the import job. Its safe page fetch is done; you write the handler.
- `worker.mjs`, the worker process, which is complete. Its Redis client fails fast while Redis is down, so a SIGTERM isn't stuck behind a queued command.
- `test/ch09.test.mjs`, the 8 new tests. They use Redis, and Postgres in their own `notes_test_ch09` database.

All 62 earlier tests still pass, and the 8 new ones fail.

### Step 1: run jobs

In `queue.mjs`, these parts are complete: `backoff`, `PermanentError`, the `PROMOTE_DUE` Lua script, and the queue's `setup`, `enqueue` and `status`. You write `processOnce` and `work`:

```js
  // TODO: processOnce(handlers, { blockMs = 0 }) runs at most one job and returns how many it ran (0 or 1).
  //   1. Move due retries onto the stream:
  //        redis.eval(PROMOTE_DUE, { keys: [keys.delayed, keys.stream], arguments: [String(now())] })
  //   2. Take over a job another worker has left idle for claimIdleMs:
  //        redis.xAutoClaim(keys.stream, group, consumer, claimIdleMs, claimFrom, { COUNT: 1 })
  //      It answers { nextId, messages, deletedMessages }. Each call looks at only a few pending entries,
  //      so save nextId in claimFrom for the next call: it comes back '0-0' after a full pass.
  //   3. Otherwise read one new job:
  //        redis.xReadGroup(group, consumer, { key: keys.stream, id: '>' }, { COUNT: 1 })
  //      Add BLOCK: blockMs only when blockMs > 0 (to Redis, BLOCK 0 means "wait forever").
  //   An entry looks like { id: '1712...-0', message: { id: <job id> } }. Then, for that job:
  //   - Already succeeded or dead (a duplicate delivery)? Just XACK the entry.
  //   - Count the attempt FIRST (hIncrBy attempts). Past maxAttempts? Bury it without running:
  //     a job that crashes its worker every time must still run out of attempts.
  //   - Set status 'running' and call handlers[job.type]({ id, type, payload, ownerId, attempt }).
  //     No handler for that type is a permanent error.
  //   - Success: status 'succeeded' and result = JSON of what the handler returned, then XACK.
  //   - A failure that may pass: status 'retrying' and lastError, ZADD the id to keys.delayed with
  //     score now() + retryDelayMs(attempt), then XACK.
  //   - A PermanentError (err.permanent), or the last attempt: bury it. Status 'dead', lastError,
  //     XADD { id, error } to keys.dead, then XACK.
  //   Group each set of writes into one redis.multi()...exec(), so none can happen without the others.
  //   XACK only after the work is done. That's what makes delivery at-least-once.
  async function processOnce(handlers, { blockMs = 0 } = {}) {
    throw new Error('not implemented');
  }

  // TODO: work(handlers, { signal, blockMs = 2000 }) calls processOnce in a loop until signal is
  // aborted. Check the signal only between jobs, so the job in hand always finishes. If processOnce
  // throws, log it. For an error that mentions NOGROUP, Redis has lost the consumer group (a restart
  // without persistence does that): call setup() and carry on. For anything else (Redis down?),
  // wait a second and carry on.
  async function work(handlers, { signal, blockMs = 2000 } = {}) {
    throw new Error('not implemented');
  }
```

### Step 2: an import that's safe to run twice

First, let `store-pg.mjs` create a note with an id you choose. In `create`, accept an optional `id`:

- Insert the given id, or a fresh one when there isn't one, so calls without an id work as before:

  ```sql
  INSERT INTO notes (id, title, body, owner_id) VALUES (COALESCE($4::uuid, gen_random_uuid()), $1, $2, $3) RETURNING id
  ```
- Throw if the id isn't a UUID.
- Turn Postgres's duplicate-key error into one the job can recognize. That's `err.code === '23505'` with `err.constraint === 'notes_pkey'`. Throw an error with `code: 'already_exists'` and `status: 409`.

Then write the handler in `jobs.mjs`. `fetchTitle` is complete (the handler receives it as `fetchPage`, so tests can pass a fake): it runs Chapter 7's URL check again, because a DNS answer can change between queuing and running, and it marks errors that a retry can't fix as permanent.

```js
    // TODO: import({ id, payload, ownerId }) saves the page at payload.url as a note:
    //   - Get { url, title } from fetchPage(payload.url).
    //   - Create the note with id: the job's own id, title, body: the URL as a string, tags: ['imported'],
    //     and ownerId. Reusing the job's id is what makes this safe to run twice: a second run
    //     gets an error with code 'already_exists', which means the work is already done.
    //   - Return { noteId: id }.
    async import(job) {
      throw new Error('not implemented');
    },
```

### Step 3: the routes

In `app.mjs`, `createApp` takes a fifth option, `queue = null`. Then add two routes. Chapter 7's `POST /notes/import` stays as it is.

- Put both new routes behind sign-in, with `app.use(['/imports', '/jobs'], auth.requireUser)`.
- **`POST /imports`** with `{ url }`:
  - Run `checkUrl` first, so a bad URL gets its 400 now, not later in the worker.
  - With no queue, or if `queue.enqueue` throws, answer `503` with `Retry-After: 5` and the code `unavailable`.
  - Otherwise enqueue `{ type: 'import', payload: { url }, ownerId }`, and answer `202` with `Location: /jobs/<id>` and `{ id, status: 'queued' }`.
- **`GET /jobs/:id`**: the job's `{ id, type, status, attempts }`, plus `result` or `error` when it has one. Someone else's job, or a missing one, is a 404.

### Step 4: run it for real

In `server.mjs`, import `createQueue` from `./queue.mjs`. After the cache block from Chapter 8, add:

```js
const queue = redis ? createQueue({ redis }) : null; // the web server only adds jobs; worker.mjs runs them
```

Then pass `queue` to `createApp`. Start the app and the worker in two terminals, both with `DATABASE_URL` and `REDIS_URL` set:

```bash
npm start
npm run worker
```

Sign in through your UI, then queue an import with `fetch('/imports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com/' }) })` in the browser console. Follow the `Location` to watch the job succeed, then open the note whose id is the job's id. Stop the worker with Ctrl-C while it's idle: it exits within about 2 seconds.

<details><summary>Hint 1: one MULTI per outcome</summary>

`redis.multi().hSet(...).zAdd(...).xAck(...).exec()` sends the commands as one transaction: Redis runs them back to back with nothing in between, and runs none of them if the client dies before `EXEC`. Without it, a crash between the `ZADD` and the `XACK` could schedule a retry and also leave the entry pending, so the job would run twice.

</details>

<details><summary>Hint 2: entries from XAUTOCLAIM</summary>

`xAutoClaim` answers `{ nextId, messages, deletedMessages }`. On Redis 7 and later, entries deleted from the stream come back in `deletedMessages`, and older versions put `null` in `messages` instead, so `messages.find(Boolean)` covers both. Keep `nextId` for the next call: one call scans only a few pending entries, so starting at `0-0` every time could miss a crashed job behind busy ones. `xReadGroup` answers `null` when there's nothing new, or a list of streams, each with its own `messages`.

</details>

<details><summary>Hint 3: why the worker has its own Redis connection</summary>

`XREADGROUP` with `BLOCK` holds its connection while it waits, and every other command on that connection waits behind it. That's why `worker.mjs` makes its own client, and why the web server never blocks.

</details>

## Break it

1. **Acknowledge first.** In `processOnce`, call `XACK` before running the handler. The test "a job that crashes its worker every time is dead-lettered" fails with `0 !== 1`: the crashed job was already acknowledged, so no worker can take it over. That's at-most-once delivery, and a crash just lost a job. Restore the order.
2. **Forget the job's id.** In the import handler, create the note without `id`. The test "running the same import job twice creates exactly one note" fails: the database holds two notes, with random ids instead of the job's. The API test fails too, because `GET /notes/<job id>` finds nothing.
3. **Start the group at the end.** In `setup`, create the group so that it reads only entries added from now on:

   ```js
   await redis.xGroupCreate(keys.stream, group, '$', { MKSTREAM: true });
   ```

   Stop the worker, and run `redis-cli del jobs` so the group gets created again. Queue an import, then start the worker. The job stays at `"status":"queued","attempts":0` forever, and `redis-cli xinfo groups jobs` shows a `lag` of 0: the group started after your job. Put `'0'` back, run `redis-cli xgroup destroy jobs workers`, and restart the worker. The job runs.
4. **Stop Redis.** With the app running, stop Redis and queue an import. It answers `503` with `Retry-After: 5`, while reading a note still answers `200`. The cache failed open; the queue failed closed.

## Check

**1. Why does the worker acknowledge a job only after doing it, and what does that cost?**

<details><summary>Answer</summary>

If it acked first, a crash during the work would lose the job, because nothing would be left to retry. Acking after makes delivery at-least-once. The cost is that a crash after the work but before the ack runs the job twice, so every handler must be idempotent.

</details>

**2. Why does the import give the note the job's id, instead of checking a "done" flag in Redis first?**

<details><summary>Answer</summary>

Checking a flag in Redis, then creating the note in Postgres, is two steps in two systems. A crash between them repeats the work. With the job's id as the note's primary key, the duplicate check and the write are one atomic step inside Postgres: the second insert fails, and that failure means the work is done.

</details>

**3. Why count an attempt before running the handler, not after it fails?**

<details><summary>Answer</summary>

A job that crashes the worker never reaches the "after it fails" code. If attempts were counted there, it would be claimed, crash the next worker, and repeat forever. Counting first means each crash still uses up an attempt, so the job reaches the dead-letter stream.

</details>

**4. Why add randomness to the retry delay?**

<details><summary>Answer</summary>

Jobs that failed together, say during a 10-second outage, would otherwise retry together, and hit the service in synchronized waves just as it recovers. Random delays spread the retries out, so the load comes back gradually.

</details>

**5. With Redis down, reads keep working but imports get a 503. Why the difference?**

<details><summary>Answer</summary>

The cache holds copies: Postgres has the truth, so skipping the cache only costs speed. The queue holds the only copy of the work. Accepting a job you can't store would lose it silently, while a 503 with Retry-After tells the client to try again.

</details>

## Hard problems

**1. The outbox.** Add a store method, `createWithJob`, that saves a note and queues a "suggest tags" job for it, so a note never exists without its job, or a job without its note. Use it from a new route, so `POST /notes` stays as it is. Write the job into an `outbox` table in the same transaction as the note. A relay loop moves rows to the stream, then deletes them. Done when a test that kills the relay between its `XADD` and its delete still ends with the job handled exactly once, thanks to an idempotent handler.

**2. Trim the stream.** Acknowledged entries stay in the stream forever. Add trimming that never removes an entry still pending, using `XTRIM` with `MINID` set to the oldest pending id or, when nothing is pending, just past the group's last-delivered id. Done when a test runs 1,000 jobs and the stream ends below 100 entries, with no job lost.

**3. Keep a long job's claim.** With `claimIdleMs` at 60 seconds, an import that takes 90 seconds gets taken over while it's still running. Make the worker renew its claim while a job runs: `XCLAIM` with `JUSTID` resets the idle time. Renewed jobs stay on the pending list, so this is where carrying `claimFrom` between calls matters: without it, a crashed job behind them is never reached. Done when a test with a handler that runs for three times `claimIdleMs` runs it exactly once with two workers.

**4. Fair shares.** Ada queues 10,000 imports, and Bob's one import waits behind all of them. Give each owner a fair turn, for example a stream per owner and workers that take turns across them. Done when a test with 1,000 jobs from Ada and 1 from Bob runs Bob's among the first 2 jobs.

**5. How many workers?** An import takes 200 ms of a worker's time, and imports arrive at 20 per second on average. How many workers do you need? What happens with 3?

<details><summary>Answer</summary>

One worker finishes 5 imports per second, so 20 per second needs 4 workers running flat out. At 100% busy, any burst makes the queue grow, and it never catches up, so run about 6 for headroom (about 67% busy). With 3 workers, capacity is 15 per second against 20 arriving. The backlog grows by 5 jobs every second, which is 18,000 an hour, and waits grow without limit.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [Design Messaging Queue](https://algomaster.io/learn/system-design-interviews/design-messaging-queue), [Design Job Scheduler](https://algomaster.io/learn/system-design-interviews/design-job-scheduler) and [Handling Long-Running Tasks](https://algomaster.io/learn/system-design-interviews/handling-long-running-tasks). Jordan has no life: [Distributed Job Scheduler](https://www.youtube.com/watch?v=pzDwYHRzEnk).

## Write-up

In `notes/ch09.md`, draw the life of one import, from `POST /imports` to the finished note. Mark every point where a crash could happen. For each one, say what happens after the restart, and which line of your code makes that safe.

## At work

Find a background job system your team uses, such as Cloud Tasks, Pub/Sub or an internal workflow system. For one job type, answer:

1. What starts the job, and what does the user see meanwhile?
2. Is delivery at-most-once or at-least-once, and what makes the handler safe to repeat?
3. What happens after the last retry: a dead-letter queue, an alert, or nothing?
4. Who looks at failed jobs, and how often?

Log the work in `notes/work-log.md` in general terms, without system names, and ask about any answer that's "nothing".
