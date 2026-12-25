# 9 · Background jobs and queues

Slow work moves off the request path, into a worker process that takes jobs from a queue. You'll build that queue on Redis Streams, and make it survive retries, crashes and duplicate deliveries.

## You already defer work

The browser taught you to keep slow work off the main thread: `setTimeout`, Web Workers, and service-worker Background Sync, which queues a request while offline and retries it later. A server's job queue is the same move. The request answers at once, and a separate worker process does the slow part.

Use a queue when work is slow, flaky or bursty (Ref: DDIA: chapter 4 page 136-137). Chapter 7's import is all three: it fetches someone else's page, which can take seconds or fail, and a user may paste 500 links at once. A queue holds that burst, and the workers take jobs at their own pace, instead of 500 fetches starting together. The cost is that the work isn't done when the request answers, so your UI has to show "in progress" and "failed" too. Here are the two versions of the import, timed against the same page on this lab's sandbox:

| Route | What the client waits for | Measured |
| --- | --- | --- |
| `POST /notes/import` (Chapter 7) | The fetch, then the new note | 276 ms on a new connection, then 46–47 ms on the same one |
| `POST /imports` (this chapter) | A job id, with `202 Accepted` | 3–5 ms |

The client then asks `GET /jobs/:id` how the job is going. Google's API rules call this a long-running operation ([AIP-151](https://google.aip.dev/151)), and you've seen it in any upload that shows "processing".

## At most once, at least once, exactly once

A worker takes a job, does it, and then tells the queue it's done. This is called acknowledging, or "acking" (Ref: DDIA: chapter 11 page 445-446). When it acks decides what a crash costs:

| Delivery | The worker acks | A crash in the middle |
| --- | --- | --- |
| At most once | Before doing the work | Loses the job |
| At least once | After doing the work | Runs the job again, so it may run twice |
| Exactly-once effect | After, with a handler that's safe to repeat | Runs it again, and the second run changes nothing |

Across a network, no queue can promise that a job is delivered exactly once. A crash can always land after the work but before the ack. What you can get is an exactly-once **effect**: deliver at least once, and make a repeat harmless (Ref: DDIA: chapter 11 page 476-478). A handler that's safe to repeat is **idempotent**, Chapter 3's word for a request you can send twice. Setting a note's title to "Done" is idempotent. Adding 1 to a counter isn't, and neither is sending an email, unless the handler can tell that it already did the work.

The lab's import job makes itself idempotent with one trick: the new note's id is the job's id. A second run finds that note and stops. If two workers run the job at the same moment, both try to insert the same primary key, Postgres refuses one of them, and its handler knows the work is done. The check and the effect are one atomic step, in the same database. A separate "done" flag in Redis would leave a gap: a crash between creating the note and setting the flag would still make two notes.

## Redis Streams in five commands

A Redis stream is an append-only log: not log messages, but a list of entries that only grows at the end. Reading an entry doesn't remove it. A **consumer group** shares one stream among workers like a team shares an inbox: each entry goes to one worker, and stays assigned to that worker until it's acked (Ref: DDIA: chapter 11 page 444-445). Redis calls each worker a consumer, and each has a name of its own.

| Command | What it does |
| --- | --- |
| `XADD jobs * id <job id>` | Appends an entry. The web server does this. |
| `XGROUP CREATE jobs workers 0 MKSTREAM` | Creates the consumer group, reading from the start of the stream |
| `XREADGROUP GROUP workers <me> COUNT 1 STREAMS jobs >` | Takes the next new entry. It goes on the group's pending list, assigned to this worker. |
| `XACK jobs workers <entry id>` | Done: removes the entry from the pending list |
| `XAUTOCLAIM jobs workers <me> 60000 0-0` | Takes over entries that another worker has held for 60 s without acking: it probably crashed |

Here `jobs` is the stream's key, `workers` the group's name, and `<me>` this worker's own name, such as `worker-4711`. `*` asks Redis to make the entry's id: the time in milliseconds, a dash and a counter. `id <job id>` is a field and its value, as in a JS object. `MKSTREAM` creates the stream if it isn't there yet. `>` means entries that no worker in the group has been given. In `XAUTOCLAIM`, `60000` is the idle time in milliseconds, and `0-0` is the entry id to start looking from, the very first.

Watch one job pass between two workers, `anna` and `bob`. You can type this into `redis-cli`; `demo` keeps it away from the lab's stream, and `DEL demo` cleans up:

```text
> XGROUP CREATE demo workers 0 MKSTREAM
OK
> XADD demo * id 7f3a
"1798123523779-0"
> XREADGROUP GROUP workers anna COUNT 1 STREAMS demo >
1) 1) "demo"
   2) 1) 1) "1798123523779-0"
         2) 1) "id"
            2) "7f3a"
> XREADGROUP GROUP workers bob COUNT 1 STREAMS demo >
(nil)
> XPENDING demo workers - + 10
1) 1) "1798123523779-0"
   2) "anna"
   3) (integer) 1203
   4) (integer) 1
> XACK demo workers 1798123523779-0
(integer) 1
```

`bob` gets nothing, because the only entry went to `anna`. `XPENDING` prints the pending list, from the lowest id (`-`) to the highest (`+`), at most 10 entries. Each one shows its id, who holds it, for how many milliseconds, and how many times it was handed out. If `anna` crashed now, the entry would stay on that list, and once it had been idle for long enough, `bob` could take it with `XAUTOCLAIM`. After the `XACK`, the list is empty.

Now work one by hand. Press **anna crashes**, **Wait 60 s** and **bob claims**, and watch whose name is on the pending list. Then look at the stream itself: nothing ever left it.

![Nothing leaves the stream; the pending list is what changes](../images/ch09-stream.png)

*[Click here to play with this interaction](../assets/ch09-stream/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#20c43646-50ca).*

An idle worker shouldn't ask for new entries in a tight loop. With `BLOCK 2000` added, `XREADGROUP` waits inside Redis for up to 2 seconds and answers as soon as an entry arrives, like a long poll.

Three pieces sit beside the stream:

- **Each job's record**, in a hash, one key holding a small map of fields to values, like a JS object: its type, payload, owner, status and attempts. It expires after 7 days. `HSET` writes fields, `HGETALL` reads them all, and `HINCRBY` adds to a number. The stream carries only the job's id.
- **Retries**, in a sorted set, which keeps its members ordered by a number, the score. `ZADD` adds a member with its score. The score here is when each retry is due, so "every retry due by now" is one range query. Streams can't delay an entry, so a short script moves due retries back onto the stream. It's written in Lua, a small programming language built into Redis. Redis finishes a whole script before it runs any other command, so two workers can't both move one job.
- **Dead letters**, in a second stream, which most systems call a dead-letter queue. A job lands there after its last attempt, or at once for an error that a retry can't fix, such as a 404. Someone has to look at it.

Retries wait longer each time, with randomness, which is called **exponential backoff with jitter**. The lab waits a random time up to 2^(n−1) seconds before retry n, capped at 5 minutes. That's up to 1 second, then 2, 4 and 8, and by then the job has had its 5 attempts. So the lab rides out about 15 seconds of trouble at most, and an outage of a minute sends its jobs to the dead letters. A production queue allows more attempts, spread over hours. The wait grows because a short failure is over by the first retry, while a site that's still down after three tries won't be helped by a request every second. Without the randomness, every job that failed in the same second retries in the same second, and hits the recovering service all at once.

Here are 50 jobs that failed together, and the four retries of each, with that randomness and without it.

![Without randomness, every retry is a crowd of its own](../images/ch09-backoff.png)

*[Click here to play with this interaction](../assets/ch09-backoff/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#20c43646-50ca).*

All of it together is the life of one job:

![A job is acknowledged only after its run ends, so a crash means a retry](../images/ch09-job-lifecycle.png)

Every path out of the worker ends in an ack, except a crash, and a crash is exactly what XAUTOCLAIM recovers from.

## Fail closed, and what Redis can lose

In Chapter 8 the cache **failed open**: with Redis down, reads went to Postgres. The queue has no such fallback, so `POST /imports` **fails closed**: it answers `503` with `Retry-After: 5`. `GET /jobs/:id` does the same. An error the client can see and retry beats a job that silently vanishes. With Redis stopped, the lab's server answered `POST /imports` with 503, while `GET /notes/:id` still answered 200 in 4 ms.

A Redis that hangs is worse than one that's down, because no call ever fails. So `enqueue` gives up after 1 second without an answer, and the route answers `503` then too. That `503` doesn't prove the job wasn't queued: Redis may run the command after the client stopped waiting. A client that tries again can then import the page twice.

Redis keeps everything in memory. Saving that memory to disk is called **persistence**. By default Redis writes a snapshot, a copy of all its data: a minute after the last one if 10,000 changes have come in, five minutes after if 100 have, and an hour after if even one has. A crash loses every job queued since the last snapshot, so a quiet app can lose an hour of them. With persistence off, as it was while this lab was being tested, a restart loses every queued job, and that happened to three jobs. It also loses the consumer group, so the lab's worker watches for Redis's NOGROUP error and creates the group again.

Redis can also append every write to a file, the append-only file. The operating system keeps recent writes to a file in memory for a while, so `appendfsync everysec` makes Redis force them onto the disk once a second. A crash then loses at most about one second of writes.

A **broker** is a server that holds messages between the programs that send them and the programs that handle them, as Redis does here. Brokers built for that job, such as Kafka, Google Cloud's Pub/Sub or Amazon's SQS (Simple Queue Service), store messages on disk, and copies of them on other machines.

Three more limits to know:

- **A shared Redis.** The lab keeps the queue beside Chapter 8's cache. A Redis set to evict, as a cache's usually is, can throw out your jobs when memory runs low. A managed Redis may do that by default: Google's Memorystore uses `volatile-lru`, which evicts keys that have a TTL, and each job's record has one. The stream still holds the job's id, so the lab's worker leaves a dead letter when the record is gone. In production, give the queue its own Redis, with `noeviction`.
- **One write, two systems.** If a request had to save a Postgres row and queue a job, a crash between the two would lose one of them (Ref: DDIA: chapter 11 page 452-453). The usual fix is the **outbox pattern**: write the job into a Postgres table in the same transaction as the row, so both exist or neither does. A relay, a small loop that reads that table, then adds each job to the queue. If it crashes, it starts again from the rows still there. That's Hard problem 1.
- **Shutdown.** On SIGTERM, the worker finishes the job in hand, then exits (Chapter 5). An idle worker exits when its blocking read times out: 2.17 s after SIGTERM in this lab.

Google Cloud offers this as two products. With Cloud Tasks, you give each task the URL that should handle it, and it calls that URL, with the retries and the rate you set. With Pub/Sub, you publish a message to a topic without knowing who listens, and every subscription to that topic gets a copy. A pull subscriber asks for messages, as this lab's worker does. A push subscription sends each message to your URL. Pub/Sub even offers exactly-once delivery, with conditions. Once an ack succeeds, it won't redeliver the message, and it tells a pull subscriber whether each ack succeeded. A handler that crashes before acking still runs again, so it must still be idempotent. The guarantee also holds only within one cloud region, and not for push subscriptions, which ack through their HTTP response.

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
- **Jordan has no life** (YouTube): [Kafka vs. RabbitMQ](https://www.youtube.com/watch?v=_5mu7lZz5X4), [Kafka Consumer Groups](https://www.youtube.com/watch?v=ouVAhSpEdUM), the idea Kafka popularized and Redis Streams named theirs after, and [Durable Execution (Temporal/Inngest)](https://www.youtube.com/watch?v=GT9k8OSjzX8), about engines that record each finished step of a job, so after a crash it goes on from the next one.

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

All 62 earlier tests still pass, and the 8 new ones fail. Run only the new ones with `node --test test/ch09.test.mjs`. Step 1 makes the first six pass, Step 2 the seventh and Step 3 the last.

### Step 1: run jobs

In `queue.mjs`, these parts are complete: `backoff`, `PermanentError`, the `PROMOTE_DUE` Lua script, and the queue's `setup`, `enqueue` and `status`. node-redis writes each command in camel case: `XACK` is `redis.xAck`, and `ZADD` is `redis.zAdd`, which takes `{ score, value }`. `redis.multi()` collects commands, and `.exec()` runs them as one group with nothing in between (Hint 1 says why that matters). In `PROMOTE_DUE`, `KEYS` and `ARGV` hold what `redis.eval` passes. `ZRANGEBYSCORE` lists up to 100 ids whose score is now or earlier, and the loop moves each one with `ZREM`, which removes it from the set, and `XADD`. You write `processOnce` and `work`:

```js
  // TODO: processOnce(handlers, { blockMs = 0 }) runs at most one job. It returns 1 if it took an entry,
  // even one it only acknowledged or buried, and 0 if there was nothing to do.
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
  //   - No record under that id (it expired, or Redis evicted it)? Leave a trace: XADD { id, error } to
  //     keys.dead, then XACK.
  //   - Already succeeded or dead (a duplicate delivery)? Just XACK the entry.
  //   - Count the attempt FIRST (hIncrBy attempts). Past maxAttempts? Bury it, as described below, without
  //     running it, with the error `gave up after ${maxAttempts} attempts`: a job that crashes its worker
  //     every time must still run out of attempts.
  //   - Set status 'running' and call handlers[job.type]({ id, type, payload, ownerId, attempt }).
  //     No handler for that type is a permanent error.
  //   - Success: status 'succeeded' and result = JSON of what the handler returned, then XACK.
  //   - When the handler throws, read the record again first. If this job ran past claimIdleMs, another
  //     worker may have taken it over and finished it. Its success stands: just XACK.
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
  // or if setup() fails too, wait a second and carry on.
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
- Turn Postgres's duplicate-key error into one the job can recognize. That's `err.code === '23505'` with `err.constraint === 'notes_pkey'`: 23505 is Postgres's code for a unique value that's already taken, and `notes_pkey` is the name it gave the primary key of `notes`. Throw an error with `code: 'already_exists'` and `status: 409`.

Then write the handler in `jobs.mjs`. `fetchTitle` is complete (the handler receives it as `fetchPage`, so tests can pass a fake): it runs Chapter 7's URL check again, because a DNS answer can change between queuing and running, and it marks errors that a retry can't fix as permanent. A failed DNS lookup isn't one of those: the name resolved when the job was queued, so the trouble will probably pass.

```js
    // TODO: import({ id, payload, ownerId }) saves the page at payload.url as a note:
    //   - If store.get finds a note with the job's own id already, an earlier run made it, and its worker
    //     died before the ack. Return { noteId: id } without fetching: the page may be gone by now.
    //   - Get { url, title } from fetchPage(payload.url).
    //   - Create the note with id: the job's own id, title, body: the URL as a string, tags: ['imported'],
    //     and ownerId. Reusing the job's id is what makes this safe to run twice: when two workers run
    //     it at once, one gets an error with code 'already_exists', which means the work is already done.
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
- **`GET /jobs/:id`**: the job's `{ id, type, status, attempts }`, plus `result` once it has succeeded, or `error` when its last attempt failed. Someone else's job, or a missing one, is a 404. If `queue.status` throws, answer the same `503` as above.

`error` is the message your handler threw, and the user reads it, so write those messages for them.

### Step 4: run it for real

In `server.mjs`, import `createQueue` from `./queue.mjs`. After the cache block from Chapter 8, add:

```js
const queue = redis ? createQueue({ redis }) : null; // the web server only adds jobs; worker.mjs runs them
```

Then pass `queue` to `createApp`. Start the app in one terminal and the worker in another. The worker prints `worker <pid> waiting for jobs`:

```bash
DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 npm start
DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 npm run worker
```

Sign in through your UI, then queue an import with `fetch('/imports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com/' }) })` in the browser console. The response's `Location` header, in the Network tab, is `/jobs/<id>`. Open that path in the same browser: once the worker has run the job, it shows `"status":"succeeded"`, with a `noteId` under `result`. Then open `/notes/<id>`, with the same id. Stop the worker with Ctrl-C while it's idle: it exits within about 2 seconds.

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

1. **Acknowledge first.** In `processOnce`, call `XACK` before running the handler. Two tests fail. One is "a job that crashes its worker every time is dead-lettered", with `0 !== 1`: the crashed job was already acknowledged, so no worker can take it over. The other, "another worker takes over a job whose worker crashed", fails for the same reason. That's at-most-once delivery, and a crash just lost a job. Restore the order.
2. **Forget the job's id.** In the import handler, create the note without `id`. The test "running the same import job twice creates exactly one note" fails: the database holds two notes, with random ids instead of the job's. The API test fails too, because `GET /notes/<job id>` finds nothing.
3. **Start the group at the end.** In `setup`, create the group so that it reads only entries added from now on:

   ```js
   await redis.xGroupCreate(keys.stream, group, '$', { MKSTREAM: true });
   ```

   Stop the worker, and run `redis-cli del jobs` so the group gets created again. Queue an import, then start the worker. The job stays at `"status":"queued","attempts":0` forever, and `redis-cli xinfo groups jobs` shows a `lag` of 0. The lag is how many entries are still waiting to be given to the group, and there are none, because the group started after your job. Stop the worker, put `'0'` back, run `redis-cli xgroup destroy jobs workers`, and start the worker again. The job runs. Stop it first, because a running worker whose group disappears makes it again at once, still starting at the end.
4. **Stop Redis.** With the app running, stop Redis and queue an import. It answers `503` with `Retry-After: 5`, while reading a note still answers `200`. The cache failed open; the queue failed closed. Start Redis again.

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

**1. The outbox.** Add a store method, `createWithJob`, that saves a note and queues a "suggest tags" job for it, so a note never exists without its job, or a job without its note. The job can follow any simple rule, such as adding the tag `link` when the body holds a URL. Use it from a new route, so `POST /notes` stays as it is. Write the job into an `outbox` table in the same transaction as the note. A relay loop moves rows to the stream, then deletes them. Done when a test that kills the relay between its `XADD` and its delete still ends with the job handled exactly once, thanks to an idempotent handler.

**2. Trim the stream.** Acknowledged entries stay in the stream forever. Add trimming that never removes an entry still pending, using `XTRIM` with `MINID`, which removes every entry whose id is lower than the one you give. Set it to the oldest pending id or, when nothing is pending, just past the group's last-delivered id. Done when a test runs 1,000 jobs and the stream ends below 100 entries, with no job lost.

**3. Keep a long job's claim.** With `claimIdleMs` at 60 seconds, an import that takes 90 seconds gets taken over while it's still running. Make the worker renew its claim while a job runs: `XCLAIM` assigns a pending entry to a worker, here to the one that already holds it, and that resets its idle time to 0. `JUSTID` makes it return only the id and leaves the entry's delivery count alone. Renewed jobs stay on the pending list, so this is where carrying `claimFrom` between calls matters: without it, a crashed job behind them is never reached. Done when a test with a handler that runs for three times `claimIdleMs` runs it exactly once with two workers.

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
