# 8 · Caching

Your notes app gets a Redis cache in front of Postgres. You'll measure what it buys in hit rate, the share of reads it answers, and in p99 latency (Chapter 1). Then you'll guard against the three ways caches go wrong: stale data, leaked data, and a stampede, when many requests miss at once and all hit the database.

## You already cache

A server cache is the same idea as the caches you use every day, one layer further down. It keeps a copy of an expensive answer close to the code that needs it. This chapter's cache is Redis, a separate server that keeps keys and values in memory. Every copy of your app talks to the same Redis over the network, which makes the cache shared. Looking up one key in memory skips the parsing, planning and page reads behind a Postgres query, so Redis's `GET` command, which isn't HTTP's, usually answers in well under a millisecond.

Redis has no tables and no SQL. You name a key, which is a plain string, and send a short command about it. By convention, colons split a key into parts, as in `notes:note:<id>`. The values in this chapter are strings too, so a note goes in as JSON text. The lab needs three commands: `SET`, `GET` and `DEL`. Here they are in `redis-cli`, Redis's command-line client, with `TTL`, which says how many seconds a key has left:

```text
> SET greeting "hello" EX 60
OK
> GET greeting
"hello"
> TTL greeting
(integer) 57
> DEL greeting
(integer) 1
> GET greeting
(nil)
```

`EX 60` makes the key expire after 60 seconds. `(nil)` is Redis's `null`: the key was deleted, it expired, or it was never set. Redis runs commands one at a time, so no command ever sees another one half done. Try these yourself once the lab's first step has installed Redis.

| You know | The server-side version | Who shares the copy |
| --- | --- | --- |
| `useMemo`, or a memoized function | A `Map` inside one server process | One process |
| React Query or SWR, with `invalidateQueries` after a mutation | Redis cache-aside, deleting the key on every write | Every server process |
| `Cache-Control: max-age=300` | A TTL on the Redis key: it expires after 300 seconds | Everyone who reads that key |

The difference is that a server cache is shared by every user. In the browser, a stale or wrong entry hurts one person. On the server, it hurts everyone who reads that key, and it can show one user's data to another.

## Cache-aside, step by step

**Cache-aside** keeps the database as the source of truth, and the app manages the cache beside it:

1. **Read:** look in Redis. On a hit, you're done.
2. **Miss:** read Postgres, store a copy in Redis with a TTL, and return it.
3. **Write:** change Postgres first, then delete the Redis key, which is called **invalidating** it. The next read loads the new version.

![Reads try Redis first; writes change Postgres, then delete the key](../images/ch08-cache-aside.png)

Only the read path ever fills the cache; a write only empties it. The order of a write's two steps matters. If you deleted the key first, a read could land before Postgres changed and put the old note straight back, and it would stay until its TTL ended or the next write.

Delete rather than overwrite. Two writers can race: A writes the database, B writes the database, B updates the cache, then A updates the cache. The cache now holds A's older version until its TTL ends or the next write (Ref: DDIA: chapter 11 page 452-453). Deleting avoids that race: whichever write lands last, the next read loads it from Postgres. One rarer race remains, between a reader and a writer. The reader misses and loads the old note, the writer saves a new one and deletes the key, and only then does the reader store its old copy. It stays until its TTL ends or the next write. Hard problem 1 closes this race.

Go through the four orders, and compare the two stores at the end of each. The picture opens on two writers that overwrite. **Save, then delete** is what the lab does, and **The rare race** is the one that's left.

![The order of a write decides whether the cache ends up right](../images/ch08-write-order.png)

*[Click here to play with this interaction](../assets/ch08-write-order/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#112a4618-f6b4).*

| Pattern | Who fills the cache | On a write | The risk |
| --- | --- | --- | --- |
| Cache-aside (this lab) | The app, after a miss | Write the database, delete the key | Stale reads for up to one TTL, in a rare race (Hard problem 1) |
| Read-through | A cache library, after a miss | As cache-aside | The same, hidden inside a library |
| Write-through | Every write | Write the cache and the database together | Slower writes, and a cache full of data nobody reads |
| Write-behind | Every write | Write the cache now, the database later | Lost writes if the cache dies first |

In the last three, your code talks only to the cache, and the cache or its library talks to the database. Read-through works like React Query: you hand the library a loading function once, and it calls that function on a miss. Write-through suits data that's read right after it's written: a user saves their profile, and the next page finds it already cached. Write-behind suits writes you can afford to lose. Count a note's views in Redis and save the total to Postgres once a minute, and 1,000 views cost one `UPDATE`. If Redis dies within that minute, those views are gone.

## TTLs, jitter and stampedes

A **TTL** (time to live) caps how stale an entry can get. If an invalidation is ever missed, the entry still heals when its TTL runs out. Choose the TTL by asking how old an answer your users can tolerate. A longer one means more hits, but a longer wait when an invalidation is missed. The lab uses 5 minutes, because its writes delete the key and the TTL is only the safety net. When nothing tells you the data changed, as with another company's exchange rates, the TTL is all that keeps the copy fresh, so make it shorter.

Memory is the other limit. `maxmemory` sets how much of it Redis may use, and `maxmemory-policy` says what happens at that limit. With the default policy, `noeviction`, Redis answers every new `SET` with an error. A cache usually wants `allkeys-lru`, which **evicts** keys, or throws them out early, to make room. LRU stands for least recently used: the keys nobody has read for longest go first (Chapter 14 builds such a cache). On a 64-bit machine Redis has no limit until you set one, so set one in production.

**Jitter** spreads expiry out. Notes cached in the same second would otherwise expire in the same second, and every one of those reads would miss at once. The lab adds a random 0 to 10% to each TTL.

A **stampede**, or thundering herd, happens when a popular key expires. A thousand concurrent requests all miss, and all run the same query. The fix inside one process is a **single flight**: the first miss starts the database read, and every other miss for that key waits for the same promise. React Query does this too, when two components ask for the same query key at once. Chapter 13 runs several copies of the app, and each copy has its own guard, so a few loads can still happen at once. Guarding across processes needs a lock or a lease in Redis. A lease is a lock that expires. The first process to miss runs `SET lock:note:<id> 1 NX EX 5`: `NX` makes it succeed only if the key doesn't exist yet, and `EX 5` makes the lock expire after 5 seconds. Then it loads the note and fills the cache. The others see the lock, wait briefly and read the cache again, and the expiry stops a process that crashed mid-load from blocking the key forever. Chapters 22 and 23 build these properly.

Here is that burst inside one process, without the guard and with it.

![The same burst of misses: a thousand queries, or one](../images/ch08-stampede.png)

## Hit rate and p99: what the cache buys

**Hit rate** is hits divided by all reads. Every key's first read is a miss, so a cold cache, one with nothing in it yet, starts at 0% and warms up as reads fill it.

**p99** is the 99th percentile latency: 99% of requests are at least this fast. Averages hide the slow tail, and the tail is what users feel. A page that makes 100 backend calls waits for the slowest one. If each call has a 1% chance of being slow, all 100 are fast only 0.99^100 ≈ 37% of the time. So about 63% of page loads include at least one slow call (Ref: DDIA: chapter 1 page 14-16).

The lab's bench reads 1,000 notes 20,000 times, with skewed popularity: the k-th most popular note gets reads in proportion to 1/k, like real traffic. The second note gets half as many reads as the first, and the tenth a tenth, so the first takes 13% of all reads and the top ten 39%. That skew is why a small cache can answer most reads. These are three runs on a 4-core Linux sandbox, a cloud machine used to test this book's code. Your laptop will give different numbers, but the same shape:

| Reads at a time | Measure | Postgres only | Redis cache-aside |
| --- | --- | --- | --- |
| 1 | p50 | 0.23–0.27 ms | 0.05 ms |
| 1 | p99 | 0.55–0.63 ms | 0.55–0.68 ms |
| 50 | p50 | 3.6–3.8 ms | 0.30–0.39 ms |
| 50 | p99 | 8.0–10.2 ms | 3.5–4.2 ms |
| 50 | Reads per second | 11,500–12,900 | 75,000–96,000 |

The hit rate was 95% in every run. About 985 of the 1,000 notes get read at least once, and each first read is a miss.

Look at the p99 with one read at a time: the cache didn't improve it. About 5% of the reads are misses, and misses are the slowest reads, so nearly all of the slowest 1% are misses. A miss costs more than no cache at all: a Redis GET, the Postgres read, then a Redis SET. With 50 reads at a time, the app's pool of 10 Postgres connections, pg's default, makes requests queue: a query that finds all 10 busy waits for one to free up. The cache takes 95% of reads off that queue, so the tail improves too.

Here are 100 of those single reads, sorted from fastest to slowest, each at the typical cost of a hit or a miss. Real reads vary, so both p99s in the table are higher. Find the 99th bar.

![With 5 misses in 100 reads, the 99th read is a miss](../images/ch08-p99.png)

## When the cache is down, or wrong

A cache is an optimization, so it **fails open**: when it breaks, requests carry on without it. On any Redis error, or after 50 ms without an answer, the read goes to Postgres. Three settings in the Redis client decide whether that really works:

- **An `error` listener.** The client reports a lost connection as an `error` event. In the browser, an event nobody listens for does nothing. In Node, an `error` event with no listener is thrown as an exception, so one lost connection crashes the whole process.
- **`disableOfflineQueue: true`.** While reconnecting, the client normally queues commands until Redis is back. A queued GET then waits out your full timeout on every read.
- **Connect in the background.** If startup waits for Redis, a Redis outage keeps your app from starting at all.

Three failures are quieter:

- **One note, two keys.** Postgres accepts a UUID in upper or lower case. If the key used the id exactly as it arrived, a write would delete one spelling while the other kept serving the old note. The lab lowercases ids in its keys.
- **Leaked data.** One cached copy of a note serves every reader. So the owner check from Chapter 6 must run on every read, hit or miss. The cache is part of your authorization, whether you planned it or not.
- **Stale data after an outage.** If Redis is unreachable during a write, the delete fails. When Redis answers again, it may still hold the old copy until the TTL ends or the next write. That's why a TTL is never optional.

At Google, caches sit in most serving paths, and dashboards show p50, p99 and hit rate side by side. Google's own paper on why the tail matters, The Tail at Scale, is in the reading below.

## Read alongside

DDIA has no chapter on caching. Its first chapter explains percentiles (Ref: DDIA: chapter 1 page 13-17), and its stream-processing chapter explains why keeping a copy in step with a database is hard (Ref: DDIA: chapter 11 page 452-453).

**Core, this week:**

- **DDIA** chapter 1, section "Scalability", subsection "Describing Performance", page 13-17: percentiles, p99, and why the tail gets amplified when one request fans out to many.
- **AlgoMaster** System Design: [What is Caching?](https://algomaster.io/learn/system-design/what-is-caching), [Caching Strategies](https://algomaster.io/learn/system-design/caching-strategies), [Cache Invalidation](https://algomaster.io/learn/system-design/cache-invalidation) and [Cache Stampede](https://algomaster.io/learn/system-design/cache-stampede). API Design: [Latency Budgets and Tail Latency](https://algomaster.io/learn/api-design/latency-budgets-and-tail-latency).
- **Free:** the Redis docs for [EXPIRE](https://redis.io/docs/latest/commands/expire/), and node-redis's [Production usage](https://redis.io/docs/latest/develop/clients/nodejs/produsage/) page, which covers the error listener and the offline queue.

**Go deeper:**

- **DDIA** chapter 11, section "Databases and Streams", subsection "Keeping Systems in Sync", page 452-453: the race when one change has to reach two systems.
- **AlgoMaster** System Design: [Cache Eviction Policies](https://algomaster.io/learn/system-design/cache-eviction-policies) and [Cache Warming](https://algomaster.io/learn/system-design/cache-warming). API Design: [Production API Caching Strategies](https://algomaster.io/learn/api-design/production-api-caching-strategies). Newsletter: [Top 5 Caching Strategies Explained](https://blog.algomaster.io/p/top-5-caching-strategies-explained) and [Why is Redis so Fast and Efficient?](https://blog.algomaster.io/p/why-is-redis-so-fast-and-efficient)
- **AlgoMaster** System Design Interviews: [Redis](https://algomaster.io/learn/system-design-interviews/redis). API Design: [CDN and Edge Caching for APIs](https://algomaster.io/learn/api-design/cdn-and-edge-caching-for-apis), the cache layer in front of your server. Newsletter: [What is Distributed Caching?](https://blog.algomaster.io/p/distributed-caching)
- **Free:** [The Tail at Scale](https://research.google/pubs/the-tail-at-scale/), by Jeff Dean and Luiz André Barroso of Google. [Scaling Memcache at Facebook](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala) (NSDI 2013), whose "leases" fix both stampedes and stale sets, which are Hard problem 1's race. Memcached is another in-memory cache server, simpler than Redis. Redis on [key eviction](https://redis.io/docs/latest/develop/reference/eviction/), and MDN on [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching), the browser side you know.
- **Jordan has no life** (YouTube): [Introduction to Distributed Caching](https://www.youtube.com/watch?v=crPoHnhkjFE), [Distributed Cache Writes](https://www.youtube.com/watch?v=ULgXBImWVWQ), [Cache Evictions](https://www.youtube.com/watch?v=4wEQ9_tkqvE) and [Redis vs. Memcached](https://www.youtube.com/watch?v=Gyy1SiE8avE). Two longer deep dives: [Redis in Practice](https://www.youtube.com/watch?v=k8_qxgoZ4bg), and [Facebook Memcache](https://www.youtube.com/watch?v=Y8StDey3_6Q), a walk through the memcache paper above.

## Lab

Install Redis 7 or later first (`brew install redis && brew services start redis`). Check it with `redis-cli ping`, which should answer `PONG`. If the new tests all fail with `connect ECONNREFUSED`, Redis isn't running. Then, from the repo root:

```bash
cp -R starters/ch08/. notes-app/
cd notes-app
npm install redis
npm test
```

The copy adds five files and replaces none:

- `cache.mjs`, the starter for the cache
- `bench/percentile.mjs`, a one-function starter
- `bench/cache-bench.mjs`, the benchmark, which is complete
- `test/ch08.test.mjs`, the 7 new tests
- `test/redis.mjs`, which gives each test file its own random key prefix, so test files can run in parallel

All 55 earlier tests still pass. Five of the 7 new tests fail. The other two already pass, because an app with no cache is trivially fresh and private. They're there to catch the cache breaking those promises. Run only this chapter's tests with `node --test test/ch08.test.mjs`. Step 1 makes the percentile test pass, and Step 2 the other four. Steps 3 to 5 have no tests of their own. The tests use `TEST_REDIS_URL`, which defaults to `redis://localhost:6379`, and delete their own keys when they finish.

### Step 1: percentiles

`bench/percentile.mjs`, the starter:

```js
// Nearest-rank percentile: the smallest value that at least p% of the values are at or below.
// percentile([15, 20, 35, 40, 50], 30) is 20. Throw a RangeError for an empty list, or for
// p outside (0, 100]. Don't reorder the caller's array.
export function percentile(values, p) {
  throw new Error('not implemented');
}
```

### Step 2: cache-aside

`cache.mjs`, the starter. It already passes every method straight through to the store, so the app works while you build it. `ownerOf` comes from Chapter 6's `store-memory.mjs`. It returns the owner's id for `{ ownerId }` and `undefined` for `{ allOwners: true }`, and throws for anything else.

```js
import { ownerOf } from './store-memory.mjs';

// Cache-aside in front of any notes store. It has the same methods as the store it wraps,
// so createApp can't tell the difference, plus stats() for the hit rate.
export function createCachedStore(store, { redis, prefix = 'notes:', ttlSeconds = 300, timeoutMs = 50, log = () => {} } = {}) {
  const key = (id) => `${prefix}note:${String(id).toLowerCase()}`; // one key per note, whatever case its id arrives in

  // Gives up on a Redis call after timeoutMs, so a slow cache can't slow the app down.
  async function withTimeout(promise) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`cache call timed out after ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  // TODO: get(id, scope)
  //   - Check the scope first with ownerOf(scope), so a call without one still throws.
  //   - Look in Redis under key(id). On a hit, parse the JSON. A value that isn't valid JSON counts as
  //     an error, like a failed call: read the store instead.
  //   - On a miss, read the store with { allOwners: true }, so one cached copy serves every
  //     owner, and SET it with a TTL of ttlSeconds plus a random extra of up to 10%.
  //     Don't cache a missing note: it may be created a moment later.
  //   - Hit or miss, return the note only if the scope may see it; otherwise null.
  //   - Concurrent misses for the same note must share ONE store read (keep a Map of promises,
  //     keyed by key(id)). Each of them still counts as a miss.
  // TODO: update and remove: change the store first, then delete key(id) if anything changed.
  // TODO: use only redis.get, redis.set and redis.del. Every Redis call goes through withTimeout.
  //   If it fails or times out, count an error, call log(), and carry on as if the cache weren't there.
  // TODO: stats() -> { hits, misses, errors, hitRate }, where hitRate = hits / (hits + misses), or 0.
  return {
    ...store, // list, create and anything else pass straight through
    stats: () => ({ hits: 0, misses: 0, errors: 0, hitRate: 0 }),
  };
}
```

### Step 3: wire it in

Add `REDIS_URL` to `loadConfig` in `config.mjs`. It's optional: without it, the app runs with no cache, as before. `rediss://`, with two s's, is Redis over TLS, as `https://` is HTTP over TLS.

```js
const redisUrl = env.REDIS_URL ?? null;
if (redisUrl && !/^rediss?:\/\//.test(redisUrl)) problems.push('REDIS_URL must start with redis:// or rediss://');
// ...and add redisUrl to the object loadConfig returns
```

In `server.mjs`, add two imports, and build the store just before `startServer(...)`:

```js
import { createClient } from 'redis';
import { createCachedStore } from './cache.mjs';

let store = createPgStore(pool);
let redis = null;
if (config.redisUrl) {
  redis = createClient({ url: config.redisUrl, disableOfflineQueue: true }); // fail fast while disconnected
  redis.on('error', (err) => console.log(`redis: ${err.message || err.code}`)); // without a listener, one Redis error crashes the process
  redis.connect().catch((err) => console.log(`redis: ${err.message || err.code}`)); // don't wait: the app runs without its cache until Redis answers
  store = createCachedStore(store, { redis, log: console.log });
}
```

The log lines fall back to `err.code` because `localhost` can stand for two addresses, `::1` and `127.0.0.1`. When both refuse the connection, Node reports one error with an empty message, and only its code, `ECONNREFUSED`, says what happened.

Then change three things in the `startServer(...)` call:

- pass `store` to `createApp` instead of `createPgStore(pool)`
- make `onShutdown` an `async` function
- make it run `await redis?.close();` after `await pool.end();`

Start the app with `DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 npm start`, and sign in. The list, `GET /notes`, isn't cached, so read one note by itself. Copy an id from the list's response in the Network tab, and open `http://localhost:8080/notes/<id>` in the same browser. Then run `redis-cli keys 'notes:*'`. Your note is there, under a key like `notes:note:<id>`, and `redis-cli ttl notes:note:<id>` shows its seconds counting down from between 300 and 329. Use `keys` only on your laptop: it reads through every key while all other commands wait.

### Step 4: Redis in CI

Your workflow from Chapter 5 needs a Redis server too. In `.github/workflows/ci.yml`, add this under `services:`, beside `postgres:`:

```yaml
      redis:
        image: redis:7
        ports: ["6379:6379"]
        options: >-
          --health-cmd "redis-cli ping" --health-interval 5s --health-timeout 5s --health-retries 10
```

Then add `TEST_REDIS_URL: redis://localhost:6379` to the `env:` of the `npm test` step.

### Step 5: measure

With Postgres and Redis running, from `notes-app/`:

```bash
CONCURRENCY=1 DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 node bench/cache-bench.mjs
CONCURRENCY=50 DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 node bench/cache-bench.mjs
```

The bench creates a throwaway user with 1,000 notes, runs the same reads with and without your cache, and deletes everything it made. Copy both tables into your write-up.

<details><summary>Hint 1: one read for many misses</summary>

Keep a `Map` from the note's cache key to the promise of its store read. A miss that finds a promise there awaits it instead of starting another read. Delete the entry in `.finally()`, so the next miss after the read finishes starts fresh.

</details>

<details><summary>Hint 2: why the miss reads with allOwners</summary>

The cached copy is shared by everyone who reads that note: the owner, and an admin. So it must be the whole note, loaded without an owner filter. That's the one deliberate `{ allOwners: true }` in the file, and it's safe only because every return checks the scope afterwards.

</details>

<details><summary>Hint 3: rounding in percentile</summary>

Multiply before you divide: `Math.ceil((p * n) / 100)`. Written as `(p / 100) * n`, p = 7 and n = 100 give 7.000000000000001, which `Math.ceil` rounds up to 8.

</details>

<details><summary>Hint 4: a TTL with jitter</summary>

`ttlSeconds + Math.floor(Math.random() * Math.ceil(ttlSeconds / 10))` gives 300 to 329 for a TTL of 300. node-redis 6 sets it with `redis.set(key, value, { expiration: { type: 'EX', value: seconds } })`.

</details>

## Break it

1. **Skip the owner check on a hit.** In `get`, return the parsed copy straight away on a hit. The privacy test fails with `a cache hit must check the owner`. Bob now reads Ada's note whenever she has read it in the last 5 minutes. This is Chapter 6's number one API bug again, in a layer nobody thinks of as authorization. Restore the check.
2. **Sort without a comparator.** In `percentile`, write `[...values].sort()`. The percentile test fails with `98 !== 99`. JavaScript's default sort compares values as strings, so 100 sorts before 11, and every p99 you computed would be wrong.
3. **Drop the error listener.** Remove the `redis.on('error', ...)` line, start the app, and stop Redis (`brew services stop redis`). The app crashes with `Unhandled 'error' event` and `SocketClosedUnexpectedlyError: Socket closed unexpectedly`. Restore the line, and start Redis again.
4. **Turn the offline queue back on.** Remove `disableOfflineQueue: true`, start the app, stop Redis, and read a note. Every read now takes about 104 ms, and the log shows `cache error: cache call timed out after 50 ms` twice per request: once for the GET and once for the SET. With the option back, reads take a few milliseconds even while Redis is down. Start Redis again.

## Check

**1. Why delete the cached note after a write, instead of writing the new version into the cache?**

<details><summary>Answer</summary>

Two writers can race and leave the older version in the cache. Writer A saves to Postgres, writer B saves to Postgres, B updates the cache, then A updates the cache with its older version. Deleting avoids that: whichever write lands last, the next read loads it from Postgres. A rarer race between a reader and a writer remains, which is Hard problem 1.

</details>

**2. Your cache has a 95% hit rate, but at one read at a time its p99 didn't improve. Why not?**

<details><summary>Answer</summary>

Nearly all of the slowest 1% of reads are misses, and a miss costs a Redis GET, the Postgres read and a Redis SET. That's more than reading Postgres alone. The p99 drops only when misses fall well below 1%, or when the cache removes queueing, as it did at 50 reads at a time.

</details>

**3. Why must the cache check the owner on every hit, when the store already checks it?**

<details><summary>Answer</summary>

On a hit the store never runs, so its check never runs either. One cached copy of a note serves every reader, so without a check in the cache, anyone who asks for that id after the owner gets the note. That's broken object-level authorization through the cache.

</details>

**4. A popular note's key expires while 500 requests want it. What happens without the single-flight guard? Why doesn't the guard fully fix it once Chapter 13 runs three copies of the app?**

<details><summary>Answer</summary>

Without the guard, all 500 requests miss and all 500 query Postgres for the same row. With it, each process makes one read and the rest wait for it. The guard lives in one process's memory, so three processes still make up to three reads. Guarding across processes needs a shared lock or lease, such as one in Redis.

</details>

**5. Redis goes down for a minute, and comes back. Why did reads keep working, and what can be wrong afterwards?**

<details><summary>Answer</summary>

The cache fails open: each Redis call errors or times out, and the read goes to Postgres. But deletes failed too, so a note changed during the outage may still have its old copy in Redis if Redis kept its data. That copy is served until its TTL ends or the next write. If Redis restarted empty, every read misses at first, and Postgres takes the full load until the cache warms up.

</details>

## Hard problems

**1. Close the stale-set race.** Cache-aside has one race left. A reader misses and reads the old note from Postgres. A writer saves a new version and deletes the key. Then the reader stores its old copy, which stays until the TTL ends or the next write. The single flight widens the window: a read that starts just after the write can join a load that began before it. Reproduce it with a fake store whose `get` waits until the test releases it. Then fix it with a version number per note: every write increments it, a reader notes the version before loading, and it stores only if the version hasn't changed. The check and the store must happen as one step, and Redis offers two ways. One is a script in Lua, a small programming language built into Redis, which finishes the whole script before it runs any other command. The other is a Redis transaction: `MULTI` starts a list of commands, and `EXEC` runs them together. If you `WATCH` a key first, `EXEC` runs none of them when that key has changed since. A watch belongs to its connection, and any `EXEC` there ends it. So with `WATCH`, each load needs a connection of its own, from a client pool, instead of the one client the app shares. The Lua script has no such trap. Done when your deterministic test never leaves a stale copy, and all 7 tests still pass. The Facebook memcache paper's "leases" are the production version.

**2. Cache the list.** Cache `GET /notes` per user. Keep a generation number per owner and put it in the key, as in `notes:list:<owner>:<generation>`. Every write to that owner's notes increments the generation, so old list keys are never read again and their TTL cleans them up. Done when tests show a list read straight after a create includes the new note, and a second identical read skips Postgres.

**3. A circuit breaker.** When Redis is down, every read still pays for a failed call. After 5 cache errors within 10 seconds, skip Redis for 30 seconds, then let one call through to test it. Skip the reads and the stores, but still try every delete: a skipped delete leaves a stale copy behind. Pass the clock in as a `now` function, so a test can move time forward. Done when tests with a failing fake Redis and that clock show calls stop after the fifth error, and resume after the cool-down.

**4. A hot key.** When one note goes viral, every read lands on one Redis key, and in a Redis cluster, which splits keys across servers by hashing them (Chapter 20), on one of those servers, called a shard. Add a tiny in-process cache in front of Redis: at most 100 notes, each kept for 1 second. Done when a test shows 1,000 reads of one note within a second make at most one Redis `GET` per process. In your write-up, explain what staleness this adds, and why an extra second is acceptable here.

**5. When does a cache make reads slower?** From the single-request bench, take these approximate costs: a hit takes 0.05 ms, Postgres alone 0.25 ms, and a miss 0.35 ms (a GET, the Postgres read and a SET). What's the average read time at a 95% hit rate, and at 50%? Below what hit rate is the cache slower on average than no cache?

<details><summary>Answer</summary>

The average is 0.05h + 0.35(1 − h) ms for a hit rate h. At 95% that's 0.065 ms, about 4 times faster than Postgres alone. At 50% it's 0.2 ms, barely faster. It equals Postgres's 0.25 ms when 0.35 − 0.3h = 0.25, so h = 1/3. Below a hit rate of about 33%, the cache makes the average read slower. These costs are approximate; the shape is the point.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [Design Distributed Cache](https://algomaster.io/learn/system-design-interviews/design-distributed-cache), [Scaling Read Traffic](https://algomaster.io/learn/system-design-interviews/high-read-traffic) and [Handling Hot Keys](https://algomaster.io/learn/system-design-interviews/hot-keys).

## Write-up

In `notes/ch08.md`, explain your two bench tables to a frontend colleague. Why did the cache speed up the median at once, but the p99 only under load? What hit rate would you need before the cache helped the p99 at one read at a time?

## At work

Take the request you traced in Chapter 1:

1. Find every cache it passes through: an in-memory cache in a server, a shared cache service, or a CDN.
2. Find a dashboard that shows its hit rate, and its p50 and p99.
3. For one cache, answer four questions: what is the key, what is the TTL, what removes an entry early, and is the caller's access checked on a hit?
4. Ask your backend contact what happens to the request when that cache is down.

Log the work in `notes/work-log.md` in general terms, without system names or dashboard links.
