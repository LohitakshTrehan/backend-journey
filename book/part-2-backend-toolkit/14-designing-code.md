# 14 · Designing code: interfaces, patterns and async concurrency

Low-level design is how one program's code is split into parts, where system design is about the servers and databases around it. Done well, the code is easy to change and hard to misuse: small parts with clear contracts, put together in one place. You'll name the patterns you already used in Parts I and II, build two machine-coding classics against tests, and see where Node's one thread runs out.

## You already design components

A React component takes its dependencies as props, wraps other components, and calls back through events. Backend code uses the same moves, under older names. They're **design patterns**: known ways to arrange code for problems that keep coming up. The notes app has used most of these since Chapter 3:

| On the frontend | In the notes app | Its name |
| --- | --- | --- |
| A component gets what it needs as props | `createApp({ store, auth, queue })` takes its parts as arguments | Dependency injection |
| A higher-order component wraps another and adds a behavior | `createCachedStore(store)` wraps any store and adds a cache (Chapter 8) | Decorator |
| A data hook hides where data comes from | `store-memory.mjs` and `store-pg.mjs` offer the same core methods: `list`, `get`, `create`, `update` and `remove` | Repository |
| Redux middleware, each step passing to the next | `securityHeaders`, `csrfGuard`, `requireUser`, each calling `next()` | Chain of responsibility |
| `addEventListener` | `res.on('close', ...)`, `pool.on('error', ...)` | Observer |
| A comparator you pass to `sort` | `supervise({ backoffMs })` takes the backoff rule as a function (Chapter 13) | Strategy |

The names matter in a design review. "Decorate the store with a cache" says in six words what would otherwise take a paragraph, and everyone in the room knows the trade-offs that come with it. For this decorator, the gain is that neither the store nor its callers change. The cost is a rule to remember: when the store gets a new method that writes, the wrapper must delete the cached copy there too, or readers see stale notes.

## The principles that earn their keep

Lists of principles are long. The best known is SOLID, five principles for object-oriented code, one for each letter. The four below, two of them from SOLID, explain most of the design decisions in this book. An interface here is the set of methods a caller relies on: TypeScript would write it down, and JavaScript leaves it unsaid.

| Principle | In plain words | Where you've seen it |
| --- | --- | --- |
| Depend on interfaces, not on implementations (dependency inversion, the D in SOLID) | Code asks for "a store", not for Postgres | Tests pass `createMemoryStore()` or `fakeAuth()` where production passes the real ones |
| One reason to change (single responsibility, the S in SOLID) | A module does one job | `cursor.mjs` only encodes cursors; changing the format touches nothing else |
| Compose, don't inherit | Build behavior by wrapping, not by subclassing | The cache wraps any store; a `CachedPgStore` subclass would work for Postgres alone |
| Make the wrong thing hard | Refuse bad input at the boundary, with a clear error | `createApp` throws without `auth`; stores refuse calls without an owner scope |

Two words sum the table up. **Coupling** is how much one part has to know about another, and you want little of it. **Cohesion** is how well the things inside one part belong together, and you want a lot. `cursor.mjs` does well on both: everything in it is about cursors, and only the Postgres store uses it, through two functions.

The other three letters of SOLID matter too. O, open/closed: add behavior by adding code, such as a new store, rather than by editing code that works. L, Liskov substitution, after the computer scientist Barbara Liskov: anything that claims to be a store must behave like one; the memory store lacks `listPage`, which is why the Chapter 10 tests need Postgres. I, interface segregation: ask only for what you use, as `createGrpcServer` takes `authenticate`, not the whole auth object. Chapter 56 covers all five, but the four in the table come up in nearly every review. The place where one implementation can replace another, such as the `store` that `createApp` takes, is called a **seam**. Each seam is an abstraction: it hides an implementation behind a small interface, which removes accidental complexity, the kind that comes from how the code is built rather than from the problem itself (Ref: DDIA: chapter 1 page 20-21). When you write a design doc at work, naming the seam is often the most useful sentence in it.

## Machine coding: design under a clock

Some companies test low-level design with a machine-coding round: build something small and correct in 60 to 90 minutes. Where interviews don't, the same skills show in every code review you write. Interviewers watch for the same few things:

1. **The interface first.** Write the methods and their contracts before any logic, and say the complexity you're aiming for.
2. **Clear entities.** Each class or function has one job, and its name says what it is.
3. **Working code with tests.** An edge case you tested is worth more than three you mention.
4. **Concurrency.** What happens when two callers arrive at once? Say it before they ask.

This chapter's lab is two such rounds. Try them against the clock first, then finish them properly.

## One thread, many requests

Node runs all your JavaScript on one thread. It still serves thousands of requests at once, because almost all of a request's time is spent waiting, and waiting happens elsewhere. A socket read waits in the kernel, which watches thousands of sockets at once and tells Node which ones have data. (That service is called `epoll` on Linux and `kqueue` on macOS.) A file read, a DNS lookup or a password hash runs on the thread pool of libuv (the C library under Node that runs its event loop), which has 4 threads unless `UV_THREADPOOL_SIZE` says otherwise. When the work is done, its callback joins a queue, and the event loop runs it when the thread is free.

Take a handler that makes one Postgres query. When the request's bytes arrive, a callback parses them, runs your handler up to its `await`, and sends the query. That holds the thread for less than a millisecond. Postgres then takes 2 ms, and in that time the thread runs other requests' callbacks. When the answer arrives, a second callback sends the response.

![One thread runs your JavaScript; slow work must leave it](../images/ch14-event-loop.png)

The thread runs one callback at a time, to the end. The event loop goes round in phases, and each phase runs the callbacks that are ready for it. Three of them matter here, in Node 22's order (the diagram draws all three as one task queue):

| Phase | What it runs | For example |
| --- | --- | --- |
| Poll | Callbacks for I/O that has finished. When there's nothing to run, the loop waits here | A request arrives, or Postgres answers |
| Check | `setImmediate` callbacks, Node's way to say "right after this round of I/O" | A long job done in pieces, so I/O gets a turn after each piece |
| Timers | `setTimeout` and `setInterval` callbacks whose time has come | A timeout, or the wait before a retry |

Two queues don't wait for a phase. After each callback, Node first runs every queued `process.nextTick` callback, which is Node's own way to say "as soon as this callback ends". Then it runs every promise callback, and only then the next callback of the phase. Hard problem 5 shows the order, and its one exception. So a callback is never interrupted, but every other one waits for it. That gives Node two kinds of trouble, and neither looks like a thread bug.

**Blocking.** Any callback that keeps the thread busy delays every other request. This chapter's lab includes `event-loop-demo.mjs`, which signs in 40 users 5 ms apart and measures how late the event loop runs: it asks for a timer every 1 ms, and records how long each one really took to come round. In this book's sandbox, runs with `crypto.scrypt`, which runs on the thread pool, gave an event-loop delay of about 2 ms at p99: 1.5 to 5.6 ms over 21 runs, where an idle loop reads about 1.1 ms. With `crypto.scryptSync`, which runs on the main thread, the p99 was 182 to 421 ms, and the 40 sign-ins took 1.0 to 1.7 s instead of 0.3 to 0.5 s. One hash takes only 25 to 42 ms of that. But while it runs, the timers of five or more later sign-ins come due, and the loop then runs their hashes back to back, before anything else gets a turn. Chapter 12's sign-in queue was the async version hitting the thread pool's limit; this is worse, because nothing else runs at all.

Here are those 40 sign-ins, both ways. It's the same work on the same machine: look at how much of each main thread is free.

![The same hashes: on the pool they overlap, on the main thread they line up](../images/ch14-hashes.png)

*[Click here to play with this interaction](../assets/ch14-hashes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#8eec59cd-71a2).*

**Interleaving.** At every `await`, other callbacks may run before your function resumes. So "check, then act" across an `await` is a race, even on one thread. Chapter 10's Break it 2 raced exactly this way: several requests checked for an idempotency key, found none, and all tried to insert it, so all but one failed on the primary key. Chapter 8's single flight is the fix pattern: decide and record in the same synchronous step, before anything can await.

|  | Threads (Java, Go, C++) | Node's event loop |
| --- | --- | --- |
| When can other code run? | At any instruction | Only at an `await` or between callbacks |
| A shared counter `n++` | A data race: `n++` reads, adds and writes, and two threads can interleave those steps, so it needs a lock, which lets in one thread at a time, or an atomic operation, one step that no other thread can split | Safe: no other code runs in the middle |
| Check, then act across a wait | A race | A race |
| CPU-heavy work | Uses one core, others keep serving | Stalls every request: move it to `worker_threads` |
| Limiting work in flight | A semaphore, a counter of free slots: take one before you start, wait while none is left, and give it back at the end | The same idea, with promises: this chapter's task pool |

Two more details complete the picture. Promise callbacks are microtasks: they all run before the loop picks its next task, so a long chain of them can starve I/O too. And `worker_threads` is Node's version of Web Workers: real threads for CPU work, each with its own event loop, talking to the main thread by messages. They're separate from libuv's pool, which runs compiled code such as scrypt's, and never your JavaScript.

## The LRU cache, and a surprise inside Map

An LRU cache keeps the most recently used entries and drops the least recently used one when it's full. The interview answer is a hash map for lookups and a doubly linked list for order, in which each entry points to the one before it and the one after it. A get moves its entry to the tail, and eviction drops the head. Both are constant time, the same cost at any size, because they touch only that entry and its neighbors.

JavaScript offers a shortcut. A `Map` keeps keys in insertion order, so deleting a key and setting it again moves it to the end, and `map.keys().next()` is the oldest key. Many solutions stop there. This chapter measured it, on Node 22 in the sandbox, with 50,000 sets and gets on a full cache:

| Entries | `Map` alone | `Map` and a linked list |
| --- | --- | --- |
| 100 | 12 to 17 ms | 8 to 11 ms |
| 1,000 | 19 to 26 ms | 5 to 8 ms |
| 10,000 | 170 to 186 ms | 8 to 12 ms |
| 100,000 | 424 to 443 ms | 28 to 30 ms |

The `Map` alone gets slower as it grows. A second measurement shows why: after deleting 10,000 keys from the front of a 100,000-key `Map`, one call to `keys().next()` took about 4.7 µs instead of 0.05 µs. V8, the engine in Node and Chrome, leaves a hole where each deleted entry was, until adding a key finds the table full and rebuilds it, and finding the first live key walks past the holes. The lesson for a review is broader than `Map`: when someone says "that's constant time", a measurement settles it.

Press **Get the oldest entry** a few times, and watch the bottom row look for its next oldest key. This table has 12 slots, so it fills and gets rebuilt soon.

![The list knows its oldest entry; the Map walks past holes to find it](../images/ch14-lru.png)

*[Click here to play with this interaction](../assets/ch14-lru/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#8eec59cd-71a2).*

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, section "Maintainability", subsections "Simplicity: Managing Complexity", page 20-21, and "Evolvability: Making Change Easy", page 21-22: abstraction as one of the best tools against accidental complexity.
- **AlgoMaster** Low Level Design: [How to Approach Machine Coding Interviews](https://algomaster.io/learn/low-level-design/machine-coding-approach), [Dependency Injection Pattern](https://algomaster.io/learn/low-level-design/dependency-injection), [Decorator Design Pattern](https://algomaster.io/learn/low-level-design/decorator), [Strategy Design Pattern](https://algomaster.io/learn/low-level-design/strategy), [Observer Design Pattern](https://algomaster.io/learn/low-level-design/observer) and [Design LRU Cache](https://algomaster.io/learn/low-level-design/design-lru-cache). Operating Systems: [Mutexes, Semaphores, and Condition Variables](https://algomaster.io/learn/operating-systems/mutexes-semaphores-and-condition-variables).
- **Free:** Node's [The Node.js Event Loop](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick) and [Don't Block the Event Loop (or the Worker Pool)](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop), which lists what runs on the thread pool. Jake Archibald's [Tasks, microtasks, queues and schedules](https://jakearchibald.com/2015/tasks-microtasks-queues-and-schedules/), the browser side you know.

**Go deeper:**

- **AlgoMaster** Low Level Design: [Single Responsibility Principle (SRP)](https://algomaster.io/learn/low-level-design/srp), [Dependency Inversion Principle (DIP)](https://algomaster.io/learn/low-level-design/dip), [Coupling and Cohesion](https://algomaster.io/learn/low-level-design/coupling-and-cohesion), [Composing Objects Principle](https://algomaster.io/learn/low-level-design/composing-objects), [Repository Pattern](https://algomaster.io/learn/low-level-design/repository), [Chain of Responsibility Design Pattern](https://algomaster.io/learn/low-level-design/chain-of-responsibility), [Producer-Consumer Pattern](https://algomaster.io/learn/low-level-design/producer-consumer) and [How to Handle Concurrency in LLD Interviews](https://algomaster.io/learn/low-level-design/handling-concurrency). Operating Systems: [Race Conditions and Hardware Atomicity](https://algomaster.io/learn/operating-systems/race-conditions-and-atomicity) and [How Language Runtimes Map to Kernel Threads](https://algomaster.io/learn/operating-systems/runtime-threading-models). Newsletter: [Every Important Design Pattern Explained in 18 Minutes](https://blog.algomaster.io/p/every-important-design-pattern-explained), [S.O.L.I.D Principles Explained With Code](https://blog.algomaster.io/p/solid-principles-explained-with-code) and [Concurrency vs Parallelism](https://blog.algomaster.io/p/concurrency-vs-parallelism).
- **Jordan has no life** (YouTube): [Cache](https://www.youtube.com/watch?v=9wJgeze4esA), episode 2 of the channel's Low Level Design series.
- **Free:** Refactoring.Guru's catalog of [Design Patterns](https://refactoring.guru/design-patterns). Martin Fowler's [Inversion of Control Containers and the Dependency Injection pattern](https://martinfowler.com/articles/injection.html). Node's docs on [worker threads](https://nodejs.org/docs/latest-v22.x/api/worker_threads.html) and [performance measurement](https://nodejs.org/docs/latest-v22.x/api/perf_hooks.html), which covers `monitorEventLoopDelay`. MDN's [guide to microtasks](https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide).

## Lab

This lab stands alone, like Chapters 1 and 2. From the repo root:

```bash
cd labs/ch14-machine-coding
node --test
```

The folder holds two starters, `lru-cache.mjs` and `task-pool.mjs`, their tests, and `event-loop-demo.mjs`, which is complete. All 22 tests fail. Treat the first pass as a machine-coding round: give yourself 90 minutes for both parts, note where you got to, then finish.

### Step 1: the LRU cache

`lru-cache.mjs`, the starter:

```js
// A least-recently-used cache with optional expiry: the classic machine-coding question.
// Build it so every test in lru-cache.test.mjs passes. The last test checks that get and set take
// constant time, whatever the size: with 100,000 entries, each operation must cost about what it
// costs with 100.
export class LruCache {
  // maxEntries: a whole number, 1 or more; anything else throws a RangeError.
  // ttlMs: how long an entry lives, unless set() gives its own. An entry set at time t is gone once
  //   now() >= t + ttlMs. Infinity means forever.
  // now: the clock, in milliseconds. Tests pass a fake one, so always read the time through it.
  // onEvict(key, value, reason): called when an entry leaves because the cache is full
  //   (reason 'capacity') or because it expired (reason 'expired'). Not for delete() or a replaced value.
  constructor({ maxEntries, ttlMs = Infinity, now = () => performance.now(), onEvict = () => {} } = {}) {
    throw new Error('not implemented');
  }

  // How many entries the cache holds. An expired entry counts, here and in delete(), until get() or
  // has() finds it.
  get size() {
    throw new Error('not implemented');
  }

  // The value for key, or undefined. A hit makes key the most recently used entry. An expired entry
  // counts as a miss: remove it then and there, and report it to onEvict.
  get(key) {
    throw new Error('not implemented');
  }

  // Whether key is there and not expired. A peek: it is not a use, and counts as neither hit nor miss.
  // Like get(), it removes an expired entry and reports it to onEvict.
  has(key) {
    throw new Error('not implemented');
  }

  // Stores value under key, as the most recently used entry, and returns this. Setting an existing
  // key replaces its value and restarts its ttl. When the cache then holds more than maxEntries, the
  // least recently used entry leaves. The option ttlMs overrides the cache's default for this entry.
  set(key, value, { ttlMs } = {}) {
    throw new Error('not implemented');
  }

  // Removes key. Returns true if it was there.
  delete(key) {
    throw new Error('not implemented');
  }

  // A copy of { hits, misses, evictions, expirations }, counted since the cache was made. evictions
  // counts entries that left because the cache was full; expirations counts the expired ones.
  stats() {
    throw new Error('not implemented');
  }
}
```

Write the constructor's checks first, then `set` and `get` without expiry, then expiry, reading the time only through `now`. Run one file's tests at a time with `node --test lru-cache.test.mjs`. The last test compares 50,000 sets and 50,000 gets on a cache of 100 entries with the same on 100,000 entries. A `Map` alone fails it.

### Step 2: the task pool

`task-pool.mjs`, the starter:

```js
// Runs async tasks with at most `concurrency` of them in flight: a semaphore for promises.
// Use it when you call something that can only take so much at once, such as an API with a limit
// on parallel requests, or a database pool. Build it so every test in task-pool.test.mjs passes.
//
// createTaskPool({ concurrency }) returns { run, running, waiting, onIdle }:
//   - concurrency must be a whole number, 1 or more; anything else throws a RangeError.
//   - run(task, { signal }) returns a promise of task's result. task is a function, called as
//     task(signal) once a slot is free. Tasks start in the order run() was called.
//     task may return a promise or a plain value, and it may throw before it returns anything:
//     every one of those settles run()'s promise, and frees the slot.
//   - A failing task rejects only its own run(). The others carry on.
//   - signal is an optional AbortSignal. If it's already aborted, run() rejects with signal.reason
//     at once, even when every slot is taken. If it's aborted while the task waits for a slot, the
//     task leaves the queue, never starts, and run() rejects with signal.reason. A running task gets
//     the signal, and stopping is up to the task: run() settles with what the task returns or throws.
//     Once the task has settled, run() leaves no listener on signal.
//   - running and waiting are how many tasks are in flight and how many wait for a slot.
//   - onIdle() resolves once nothing is running or waiting: at once if the pool is idle already. To
//     use the results, await the promises run() returned.
export function createTaskPool({ concurrency } = {}) {
  throw new Error('not implemented');
}
```

The pool is a semaphore for promises: a count of running tasks, and a queue of tasks waiting for a slot. When a task settles, its slot goes to the oldest waiting task. You'll use this pattern whenever you call something that can only take so much at once: an API with a limit on parallel requests, or a pool of database connections.

### Step 3: watch the event loop stall

Run the demo both ways, and compare the delays it prints:

```bash
node event-loop-demo.mjs
node event-loop-demo.mjs sync
```

Then open `event-loop-demo.mjs` and find the one line that differs between the two runs.

<details><summary>Hint 1: moving an entry in constant time</summary>

Give each node `prev` and `next` pointers, and keep two sentinel nodes, a head and a tail, that never hold data. Then unlinking a node is two assignments, and appending before the tail is four, with no special case for an empty list. The `Map` goes from key to node, so a get finds the node at once.

</details>

<details><summary>Hint 2: when to count a running task</summary>

Increment the running count in the same synchronous step that decides the task may start. If anything awaits between the check and the count, other calls to `run()` see the old count, and all of them start.

</details>

<details><summary>Hint 3: a task that throws before it returns a promise</summary>

`task()` may throw during the call itself, before there's any promise to catch. Call it inside `try`, and turn a throw into a rejected promise, so that one code path settles `run()`'s promise and frees the slot. When a task starts, remove its `abort` listener, or a later abort would settle the task's promise early, while the task still runs and holds its slot.

</details>

## Break it

1. **A `Map` alone.** Write the LRU cache with only a `Map`, moving keys by deleting and setting them again. Every test passes but the last. In this book's sandbox it took 389 to 422 ms with 100,000 entries, against 11 to 13 ms with 100, and failed with `50,000 sets and 50,000 gets took 406 ms with 100,000 entries, and 12 ms with 100: some operation grows with the cache. Finding or removing the oldest entry must not walk past the others`.
2. **An `await` between the check and the count.** In `run()`, wait for a free slot, then `await` anything, such as a log call, before incrementing the count. Four or five pool tests fail, depending on how you wrote it, the first with `ran 60 tasks at once with concurrency 3`: every waiting task saw a free slot before any of them took it.
3. **A synchronous throw.** Call `task(signal)` without catching what it throws. The pool test for it fails with `a task that throws synchronously never gave its slot back, so the pool is stuck`. With a limit of 1, the pool never runs another task.
4. **Block the event loop.** Run `node event-loop-demo.mjs sync`. In this book's sandbox, the event loop's p99 delay went from about 2 ms with `scrypt` to 182 to 421 ms with `scryptSync`. Every other request on that server would have waited that long, whatever it was doing.

## Check

**1. `createCachedStore` wraps a store and offers the same methods. Which pattern is it, and why is it better than a subclass of the Postgres store?**

<details><summary>Answer</summary>

It's a decorator. It works with any object that has the store's methods: the memory store in tests, the Postgres store in production, or a future one. A subclass would tie caching to Postgres, need a second class for every other store, and mix two jobs, storage and caching, in one class.

</details>

**2. Node runs your JavaScript on one thread. How can two requests still race?**

<details><summary>Answer</summary>

Each request's code pauses at every `await`, and other requests' callbacks run in between. If a request checks something, awaits, and then acts on what it checked, another request can change the answer in that gap. Chapter 10's check-then-insert on idempotency keys failed exactly this way. A shared counter incremented without an `await` in the middle is safe, which is not true with threads.

</details>

**3. Why does `has()` not count as a use, when `get()` does?**

<details><summary>Answer</summary>

`has()` answers a question about the cache, such as "is this warm?", for code like a health check, a debug page or a metric. If asking changed which entry is evicted next, observing the cache would change its behavior. Only reading a value is a use of it.

</details>

**4. Your pool allows 3 tasks at once, and 3 running tasks hang forever. What happens, and what would you change?**

<details><summary>Answer</summary>

Every slot is taken, so every later task waits forever: the pool is stuck, even though the process is healthy. Add a time limit that aborts the task through its signal, and make tasks honor the signal. Don't free the slot when the timer fires while the task keeps running: the limit exists to protect what the task calls, and that work would still be running.

</details>

**5. Why measure event-loop delay, and not CPU usage, to find blocking code?**

<details><summary>Answer</summary>

CPU usage can be high with no blocking at all. In the demo, `scrypt` kept the thread pool busy while the event loop's p99 delay stayed at about 2 ms, close to the 1.1 ms an idle loop reads. Event-loop delay measures what users feel: how late every callback runs. A high delay means some callback held the thread, whatever the CPU graph shows.

</details>

## Hard problems

**1. A lock per key.** A mutex, short for mutual exclusion, is a lock that one caller holds at a time. Write `createKeyedMutex()`, whose `lock(key)` resolves to a `release` function, so that callers asking for the same key take turns, and callers asking for different keys don't wait for each other. Use it to make a read-modify-write of one note's counter safe within one process. Done when 50 concurrent increments of one key end at exactly 50, and a test shows that a slow holder of key `a` doesn't delay key `b`. Across several processes, this needs a lock in a shared store, which Chapters 22 and 23 cover with leases and with fencing tokens, numbers that let the store refuse a holder whose lease has run out.

**2. CPU work off the main thread.** Some work has no async version: parsing a 50 MB JSON export, rendering a large document. Build a pool of `worker_threads` that runs such a job and returns its result, using your task pool to cap how many run at once. Results come back as copies, which the main thread has to unpack, so return a summary, or transfer an `ArrayBuffer`, which moves its memory to the other thread without copying, and leaves the sender without it. Done when `monitorEventLoopDelay` shows a max under 50 ms, not only a low p99, while 8 large parses run on workers, and your write-up compares it with the same 8 parses on the main thread.

**3. Evict by size.** Change the LRU cache to limit total bytes instead of entries: each `set` takes a size, and eviction drops least recently used entries until the total fits. Done when tests show that one large entry can evict several small ones, an entry larger than the whole limit is refused, and the constant-time test still passes.

**4. A machine-coding round of your choice.** Pick one problem from AlgoMaster's machine-coding list, such as a parking lot or Splitwise, an app that tracks who owes whom, and give yourself 90 minutes. Write the interface first, with four rules it must always keep, such as "no two cars share a spot", then the code and a test for each rule. Done when all four tests pass, and your write-up lists what you'd change with another hour.

**5. Predict the order.** Put this in `order.mjs` and predict what it prints before you run it. Then copy it to `order.cjs`, and predict again.

```js
console.log('1 sync');
setTimeout(() => console.log('2 setTimeout 0'), 0);
setImmediate(() => console.log('3 setImmediate'));
Promise.resolve().then(() => console.log('4 promise then'));
queueMicrotask(() => console.log('5 queueMicrotask'));
process.nextTick(() => console.log('6 nextTick'));
(async () => {
  console.log('7 async function body');
  await null;
  console.log('8 after await');
})();
console.log('9 sync end');
```

<details><summary>Answer</summary>

Both start with 1, 7 and 9: the synchronous code runs first, and an async function runs synchronously until its first `await`. In the ES module, `order.mjs`, the promise callbacks come next, 4, 5 and 8, and only then 6, the `nextTick`. In CommonJS, `order.cjs`, 6 comes before 4, 5 and 8. The difference is that an ES module's body itself runs as a promise job, so Node empties the promise queue before it gets to `nextTick`'s. Last come 2 and 3, in either order: from the main module, whether the timer or the immediate fires first depends on how long the process took to get there. Node turns a timeout of 0 into 1 ms, and runs any timers that are due once before the loop's first round. If that millisecond has already passed, the timer wins. In this book's sandbox, both orders came up in 6 runs of the CommonJS file and in 20 of the ES module. Code that depends on these orders is fragile; code that awaits what it needs is not.

</details>

**Interview practice:** AlgoMaster Low Level Design: [Design a Task Scheduler](https://algomaster.io/learn/low-level-design/design-task-scheduler) and [Design Logging Framework](https://algomaster.io/learn/low-level-design/design-logging-framework).

## Write-up

In `notes/ch14.md`, draw the notes app's main parts as boxes, and label each seam where one implementation replaces another, with the pattern's name. Then explain, with your own measurements, why a `Map` alone isn't a constant-time LRU cache, and what blocking the event loop did to the demo's delays.

## At work

In a codebase you work in:

1. Find one decorator, one place that injects its dependencies, and one chain of middleware, which gRPC calls interceptors. Note what each makes easy to change.
2. Find one place that runs many async calls at once with no limit, such as a `Promise.all` over a list that can grow. Note what it calls, and what a limit would protect.
3. Find out how the service measures blocking or saturation: event-loop delay, a thread pool's queue length, or something else.
4. In your next code review, name a pattern where it makes the comment shorter.

Log what you found, without system names.
