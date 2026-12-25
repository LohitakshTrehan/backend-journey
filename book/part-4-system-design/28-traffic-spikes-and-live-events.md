# 28 · Traffic spikes and live events: shedding, limits and scaling ahead

When a match turns or a sale opens, traffic can jump several times over in seconds, faster than any fleet can grow. You'll spike-test Chapter 13's stack, shed low-priority work with a concurrency limit, make clients back off with jitter, and build a scaler that scales up before a scheduled match and comes down slowly after it.

## You already know spikes

A product launch taught you most of this from the client's side. The static bundle on a CDN survived; the API behind it didn't. Your skeleton screens and "try again" buttons decided whether users saw a broken page or a slow one. And when the API came back, every open tab retried at once.

| On the frontend | On the server |
| --- | --- |
| A launch, or a viral post | A spike: several times the usual traffic within seconds |
| Skeletons and fallbacks when data is slow | Graceful degradation: drop the expensive extras, keep the core |
| A "try again" button users press over and over | A retry storm: refused requests come back at once, and add to the load |
| Prefetching the next page before the user clicks | Scaling ahead: adding capacity before the traffic arrives |
| Debouncing a search box | Clients that back off, so a struggling server gets room to recover |

Live sport makes the extreme case. Hotstar, then India's leading streaming service, served 25.3 million viewers at once during an India v New Zealand World Cup match in July 2019. Its cloud architect told AWS re:Invent that the number watching could grow by more than a million a minute, that a new server took about a minute to boot, and that a match left no time to fix things by hand. The notes app is far smaller, but the same physics applies to it.

## What a spike does to a server

Chapter 25's Little's law says that, in a stable system, requests in flight equal the arrival rate times the time each one spends inside. While a server keeps up, that's small. Once requests arrive faster than it can finish them, the system is no longer stable: the difference waits in a queue, and the queue grows every second the spike lasts. Every queued request is still in flight, so the number in flight grows with the queue, and each new request waits behind all the ones ahead, so latency grows too (Ref: DDIA: chapter 1 page 15-16). A busy system builds long queues very quickly, and a quiet one drains them easily (Ref: DDIA: chapter 8 page 282-284).

The picture uses made-up round numbers, not the lab's: one copy that can finish 400 requests a second, with 100 a second arriving before and after the spike, evenly spaced. The blue line is the same copy with a limit, the first defense below: at most 16 requests at once, and the rest refused. The picture starts at 500 a second. Slide **The spike** back to 400, and the queue is gone: a little over is all it takes.

![Past 400 a second, every second of the spike makes the next request slower](../images/ch28-spike-wait.png)

*[Click here to play with this interaction](../assets/ch28-spike-wait/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a8452eef-ddb4).*

Those queues sit everywhere at once: in nginx's connections, in Node's event loop, in the pool of Postgres connections. This chapter's lab measured it. It ran Chapter 13's stack with three copies of the app, each limited to half a CPU core, and sent reads at 100 a second, then 1,600 a second for 30 seconds, with 20 writes a second throughout.

- **Writes**, which users care most about, took 7.7 to 9.8 seconds at the 99th percentile, in two runs.
- **17% to 23% of all requests failed.** nginx, which the spike config gives 4,096 connections instead of its default 512, ran out of them, logged `4096 worker_connections are not enough`, and closed the rest without an answer. With Chapter 13's `nginx.conf`, which keeps nginx's default of 512, 27% failed.
- **Six copies did no better** (writes at 8.75 seconds at the 99th percentile, and 30% of requests failed). During the spike, Postgres used about 1.3 cores, and each copy only 0.15 to 0.25 of a core, under its limit of half. The copies weren't the bottleneck: they all shared one database and the sandbox's 4 cores. Adding copies of a stateless service is easy, and helps only when that service is what's full (Ref: DDIA: chapter 1 page 17-18).

The lesson: under a spike, a server that accepts everything serves almost everyone badly. The rest of this chapter is four defenses, from fastest to slowest:

| Defense | Takes effect in | What it does |
| --- | --- | --- |
| Shed load | Milliseconds | Refuse what you can't serve, cheaply and at once, starting with the least important |
| Degrade | Seconds | Turn off expensive extras, so the core keeps working |
| Clients back off | Seconds | Refused clients wait, at random, before trying again |
| Add capacity | Tens of seconds to minutes | More copies, ideally before the spike arrives |

## Shed load, by priority

Load shedding refuses requests the server can't serve in time, as early and cheaply as it can. Chapter 15's Go service already did it with an in-flight limit. This chapter's limit, in Node, adds priorities, because not every request matters equally. Google's SRE book describes four levels of criticality, from requests whose failure users feel at once, through batch jobs that can retry minutes or hours later, to traffic that's expected to fail often; its example of highly sheddable requests is the suggestions shown while someone types a search.

The lab uses three levels for the notes app:

| Priority | Requests | Why |
| --- | --- | --- |
| Critical | Signing up, in and out, and every write to a note | Someone is waiting to get in, or to save their work |
| Normal | Reading one note, and every `GET` or `HEAD` under `/auth/`, such as who you're signed in as | Someone is waiting to read it, but a retry costs them little |
| Low | Lists, searches by tag, imports (Chapter 7's and Chapter 9's), job status, static files | They can be retried, or wait for a quieter moment. Imports are writes too, but slow, and can wait |

At most `limit` requests run at once in each copy. A request over the limit either waits in its priority's queue or is shed at once with 503 and `Retry-After`. When a slot frees, it goes to the oldest waiter of the highest priority. Low-priority requests never wait: their queue holds 0. And `reserved` slots are kept for critical requests, so a flood of cheap reads can't take every slot. Stripe does the same across its fleet: its fleet usage load shedder keeps a fraction of capacity for critical requests, such as creating charges, and refuses other requests over their share. A sign-in costs about 90 ms of CPU for its password hash (Chapter 25), far more than any read, so a burst of sign-ins, or of password guesses, can fill the reserved slots. The limit runs before Chapter 27's sign-in limit, which refuses a guesser after one Redis round trip, so a refused guess gives its slot back quickly.

The picture shows one copy with the lab's numbers: a limit of 16, with 4 reserved. A list stands for low priority, a note for normal, and a save for critical. The line after 12 is a count, not four particular slots: whatever is running, a list or a note may start only while fewer than 12 run. Press **Start empty**, send **A list** 12 times, then try **A note** and **A save**. **One finishes** shows who is next.

![Once 12 requests run, only saves and sign-ins may start](../images/ch28-slots.png)

*[Click here to play with this interaction](../assets/ch28-slots/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a8452eef-ddb4).*

How long should a request wait? Not long: a queue only helps if the slot it waits for comes soon. The lab waits at most 100 ms. Three ways to order the waiters:

- **First in, first out**, the lab's choice. Example: under steady overload, each request waits its turn. Pros: fair, and easy to reason about. Cons: the oldest waiters are the likeliest to have been abandoned by their users.
- **Last in, first out.** Example: the newest request runs first, because its user is surely still there. Pros: more of the work done is work someone still wants. Cons: unfair under long overload, because old requests may never run. The SRE book names it as an option for shedding.
- **Controlled delay (CoDel).** Example: when requests have queued longer than a target for a while, drop them sooner. Pros: keeps queues short automatically. Cons: more to tune and explain. The lab's `maxWaitMs` is a much simpler cousin.

In the lab's spike, with a limit of 16 per copy and 4 of them reserved, writes took 235 to 299 ms at the 99th percentile instead of 7.7 to 9.8 seconds. Between 7,785 and 10,503 low-priority requests were shed, 0 to 12 normal ones, and no writes, in two runs. Nothing else failed.

## Fixed or adaptive limits

How big should the limit be? By Little's law, the work a server can have in flight before queueing starts is its throughput times its latency when it's comfortable. Netflix's concurrency-limits library puts it as limit = average requests a second × average latency.

**A fixed limit** is a number you measure and set, as the lab does.

- Example: if a load test shows one copy answering 400 requests a second in 40 ms each before latency climbs, the limit is 400 × 0.04 = 16 requests in flight.
- Pros: simple, predictable, easy to test and to explain during an incident.
- Cons: right only while the bottleneck stays put. In the lab, the runs that went to six copies at 16 each, 96 requests in flight instead of 48, saw writes at 550 to 625 ms at the 99th percentile, against 235 to 299 ms with three: more copies only let more requests queue at the same database. Speed up the database, and the same limit wastes capacity.

**An adaptive limit** measures latency and adjusts itself, borrowing from how TCP avoids congesting a network. AIMD (additive increase, multiplicative decrease) adds one to the limit while requests succeed quickly, and halves it when latency rises or requests time out. Netflix's library also offers Vegas, which compares current latency with the lowest seen, and Gradient2, which compares a short-term average of latency with a long-term one; it recommends a latency-based limit on servers. Vegas reacts at the first sign of a queue, but rests on that lowest latency, which one unusually fast reading can skew, or time can leave out of date. Gradient2 compares averages, so outliers and bursty traffic don't throw it, but it cuts the limit only once the divergence lasts, so a sudden queue takes it longer to notice.

- Example: a limit might start at 20 and creep up one at a time to 31 while answers stay fast; when Postgres slows and latency jumps, it halves to 15, then creeps up again once latency recovers.
- Pros: follows the real bottleneck, wherever it moves, with nothing to retune when hardware or copy counts change.
- Cons: harder to reason about, it can oscillate, and it needs a latency signal you trust; with little traffic, its measurements are noisy. Hard problem 1 builds one.

## The load balancer must agree

The lab's first spike with the limit on gave a worse result than no limit at all: 91% of requests failed with 502, writes included. nginx's log said `no live upstreams while connecting to upstream`.

Chapter 13's `nginx.conf` says `proxy_next_upstream error timeout http_502 http_503`: when a copy answers 503, try the next copy. nginx's documentation says the 5xx and 429 codes listed there also count as failed attempts, and by default one failure (`max_fails=1`) takes a copy out of rotation for 10 seconds (`fail_timeout`). So each 503 that nginx passed on to another copy told it a copy was broken. Once it had counted one against all three, it had nowhere to send anything for 10 seconds, and the next shed requests started it again.

The picture follows two lists, a save a second later, and the moment ten seconds after that. It takes two lists to put every copy out, because nginx counts a 503 only when it tries the request somewhere else, and by its third 503 the first list had tried every copy. Step through **503 listed** with **Back** and **Next**, then through the same three moments with **503 not listed**. **Listed, max\_fails=0** is the second fix below.

![nginx's configuration decides whether a refusal counts as a broken copy](../images/ch28-refused-copy.png)

*[Click here to play with this interaction](../assets/ch28-refused-copy/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a8452eef-ddb4).*

Two ways to make them agree:

- **Don't list `http_503`**, the lab's choice for its spike config. Example: a shed request goes straight back to the client, with its `Retry-After`. Pros: shedding stays cheap, and clients learn the server is busy. Cons: if only one copy is busy and another is idle, the client is refused anyway.
- **Keep `http_503`, and set `max_fails=0`** on the upstream. Example: a `GET` shed by a busy copy is retried on the next one. A `POST` isn't, unless `proxy_next_upstream` also lists `non_idempotent`. Pros: an uneven load evens out. Cons: when every copy is busy, each refused request costs every copy a little work, and `max_fails=0` also stops nginx from noticing a copy that has really died.

The same spike found nginx's own limit: 512 connections per worker by default, and Chapter 13's config keeps it. Each proxied request holds two connections, one from the client and one to a copy. The spike config raises it to 4,096. Whatever the load balancer, check its connection limits and what it counts as a failure before a spike does it for you.

## Clients back off

A refused request is only half the story: what the client does next decides whether the spike ends. Chapter 27 sent `Retry-After` with every 429; this chapter's shedding sends it with every 503. Four ways a client can retry:

- **At once.** Example: a "try again" button, or a loop with no wait. Pros: none worth having. Cons: a refused crowd returns immediately, and a server at its limit gets more load the harder it struggles: a retry storm.
- **After a fixed delay.** Example: wait 1 second, every time. Pros: simple. Cons: everyone refused in the same second retries in the same second, so the spike comes back as waves.
- **Exponential backoff.** Example: wait 0.2, then 0.4, then 0.8 seconds. Pros: a long outage gets ever fewer retries. Cons: a crowd refused together still retries together, only later.
- **Exponential backoff with jitter**, the lab's choice. Example: wait a random time between 0 and 0.2, then 0.4, then 0.8 seconds. Pros: the crowd spreads out. AWS's study of the variants found that "full jitter" (a random wait from 0 to the exponential ceiling) did the least work: slightly less than "equal jitter", which also took much longer, and less than "decorrelated jitter", which finished slightly sooner. Cons: an unlucky client waits longer than it had to.

The lab's `fetchWithRetry` waits for the server's `Retry-After`, if it sent one, plus jitter, and the server's shedding middleware picks `Retry-After` at random from 1 to 3 seconds. Jitter spreads a crowd only across its own range, and a first retry's exponential ceiling is only 0.2 seconds. So when `Retry-After` is longer, the jitter is spread over it instead: a client told to wait 1 second waits 1 to 2 seconds. In a simulation of a thousand clients refused at once, the busiest 200 ms of their retries held about 80, against about 350 with jitter of 0 to 200 ms. It takes at most `capMs` (20 seconds) of any `Retry-After`, whatever the server asks, so with its jitter one wait lasts at most 40 seconds. It stops at once when its caller aborts. When `Retry-After` asks for longer than `capMs`, a retry before then is likely to be refused again, so a client that can't wait that long should give up and tell its user. Two more rules keep retries safe. Retry only what's safe to repeat: methods that HTTP defines as idempotent (`GET`, `HEAD`, `OPTIONS`, `PUT`, `DELETE`, and `TRACE`, which `fetch` won't send), or a `POST` with Chapter 10's `Idempotency-Key`. And limit how much a client retries at all. Google's SRE book describes a retry budget of three attempts per request, the helper's default of 2 retries, which alone can still grow the load to almost 3 times in the worst case. A second limit, retries for at most 10% of each client's requests, brings that down to about 1.1 times.

## Degrade: the panic switch

When shedding isn't enough, do less work for each request. Hotstar called its switch "panic mode": during a match it turned off recommendations and personalization to keep video streaming and payments working, because, in its architect's words, there are no 15 or 20 minutes to fix a problem while the game is on.

- Example in the notes app: a flag in Redis that every copy checks; when it's on, searches by tag answer with a cached page or a friendly 503, and lists of recent notes come from cache instead of the database.
- Pros: each request gets cheaper, so the same machines serve more users the part they came for.
- Cons: users notice what's missing, and every switch is a code path that runs only on bad days, so it needs testing before one. Hard problem 2 builds it.

Caching is a cheaper relative. During a live event, thousands of people ask for the same score at once. Chapter 8's cache, with its stampede guard, turns those into one database query per copy; a CDN in front can serve the same answer to everyone for a second or two, which Chapter 36 covers.

## Three ways to scale

Shedding protects the server you have. Scaling gives you a bigger one, and the question is when.

The picture is the lab's scaler on a made-up match, with the load above and its copies below. The floor is the fewest copies it may run, and the grace keeps that floor for 15 minutes after the scheduled end. The cooldown is how long it waits after a drop before it removes a copy.

![A scheduled match, a sudden drop, and a slow way down](../images/ch28-scaling.png)

**Scheduled scaling.** You know when the match starts, so you scale before it does, and hold that size until it's over.

- Example: the final starts at 14:00 and ends around 17:30. At 13:30, the scaler runs 12 copies whatever the load, and keeps at least 12 until 17:45. The diagram shows the lab's scaler doing exactly that.
- Pros: the capacity is warm before the users arrive: processes booted, connections open, caches filled. Hotstar's strategy was this: pre-warm before match time, then scale up proactively from the number of viewers.
- Cons: it needs a forecast, and pays for capacity that may sit idle; a forecast can be wrong, such as a rain delay or a closer match than expected.

**Reactive scaling.** Measure the load, and add capacity when it rises.

- Example: Kubernetes' Horizontal Pod Autoscaler checks every 15 seconds, and scales up at once, by up to 4 pods or double the count every 15 seconds. The lab's scaler ran the same way against Docker Compose, checking every 15 seconds. In the spike, it saw the rise about 15 seconds after it began, and its new copies answered their first request 11 seconds after that. The container had started after 1 second and Node was listening after 2; the rest was waiting for nginx, which looks up the copies in Docker's DNS every 10 seconds. The spike rises over 5 seconds and then holds its peak for 30, so the new copies arrived with about 9 seconds of the peak left.
- Pros: no forecast needed, and quiet days cost less.
- Cons: always late, and the first minutes of a spike hit the old fleet. Hotstar measured about a minute to boot a server and 90 seconds to react, while viewers arrived at over a million a minute. It didn't use AWS's auto scaling groups for matches, citing errors when the cloud had no spare capacity, one instance type per group, and the size of each step.

**Seconds of warning.** Something tells you a surge is coming a few seconds early: a wicket in the score feed, or a push notification you're about to send to millions of phones.

- Example: the lab's scaler takes a warning, `POST /warn?copies=6&seconds=300`. Sent about 9 seconds before the spike began, it had the new copies serving 2 seconds into the rise, before the peak.
- Pros: much earlier than reactive scaling, with no forecast of the whole day.
- Cons: it needs a signal, and seconds aren't enough to boot servers that take a minute, as Hotstar's did.

The picture puts the three ways on the lab's spike, with 0 where the load starts to rise. The two lower rows are one run each, and scheduled copies would have been there all along. Compare where each bar turns blue with where the load reaches its peak.

![Reacting took about 26 of the spike's 40 seconds](../images/ch28-copies-arrive.png)

## Five to ten seconds of warning

Say you learn of a surge 5 to 10 seconds before it hits, as when a match turns: what can you do in that time? Not boot servers that take a minute. Use the warning for what's fast, and have prepared the rest:

1. **Headroom for the whole event.** Scheduled scaling sets the floor to the biggest surge you expect during the match, not the average. That's what absorbs a surge you hear about 10 seconds early.
2. **Shed and degrade on cue.** Flip the panic switch for expensive extras, and shed sooner, by shortening the queue for normal requests or reserving more slots for critical ones, before the wave arrives instead of after.
3. **Serve the hot answer from cache.** Refresh the scorecard, or whatever everyone is about to ask for, and let a CDN serve it for a second or two.
4. **Spread the herd you control.** If you're the one sending the push notification, send it in batches over 30 seconds instead of all at once.
5. **Make clients wait politely.** Jitter, `Retry-After` and retry budgets turn the refused part of the surge into a slope instead of a wall.

## The sudden drop

When the match ends, most viewers leave within minutes. Scaling straight down is tempting, and wrong: a post-match show, an awards ceremony or a close finish can bring them back, and copies removed now take time to come back: 11 seconds in the lab, a minute or more for Hotstar's servers. The lab's scaler does three things on the way down:

- **A cooldown.** No copy goes until the load hasn't needed all of them for 10 minutes. Kubernetes does the same: before scaling down, it takes the highest size recommended over the last 300 seconds.
- **Steps.** It removes one copy every 2 minutes, so each step is small enough to reverse.
- **A floor until the scheduled end.** It keeps the match's copies until the scheduled end plus a grace period, whatever the load.

A surge during the step-down gets every copy back at once, because scaling up never waits. And removing a copy needs care: take it out of the load balancer, let its requests finish, then stop it. Chapter 13's graceful shutdown does the last two. In the lab, scaling from 6 copies to 3 under 300 requests a second failed none of 25,898 requests: when a connection to a copy fails, nginx tries the next one (`proxy_next_upstream error timeout`).

## What the lab builds

`concurrency-limit.mjs` holds the priority limit and its middleware, which `createApp` takes as a new `concurrency` option, before any route but `/health`. `backoff.mjs` holds the client's backoff with full jitter and `fetchWithRetry`. `scaler.mjs` decides how many copies to run from a schedule, the load and warnings; its tests run on simulated time, so a 5-hour match takes milliseconds. `scale.mjs` runs it against Chapter 13's stack, and `load/spike.js` is the k6 spike, both complete. `compose.spike.yaml` gives each copy half a core and turns telemetry off, and `deploy/nginx-spike.conf` raises nginx's connections to 4,096 and stops it counting a 503 as a broken copy; without the limit, even 4,096 connections fill up.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, "Describing Performance", page 13-17, and "Approaches for Coping with Load", page 17-18.
- **AlgoMaster** System Design Interviews: [Absorbing Traffic Spikes](https://algomaster.io/learn/system-design-interviews/traffic-spikes). Microservices: [Timeouts, Retries, and Exponential Backoff](https://algomaster.io/learn/microservices/timeouts-retries-backoff) and [Graceful Degradation and Fallbacks](https://algomaster.io/learn/microservices/graceful-degradation).
- **Jordan has no life** (YouTube): [25: Live Streaming (Twitch)](https://www.youtube.com/watch?v=MWjQs9I7clo).
- **Free:** *Site Reliability Engineering*, chapters 21 and 22, [Handling Overload](https://sre.google/sre-book/handling-overload/) and [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/). AWS's [Exponential Backoff and Jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/), the study the lesson cites. Hotstar's talk [Scaling hotstar.com for 25 million concurrent viewers](https://hasgeek.com/rootconf/2019-pune/sub/scaling-hotstar-com-for-25-million-concurrent-view-MjkchhLMLRkf2E64gJgUGT), and a [summary of its re:Invent version](https://dev.classmethod.jp/articles/reinvent-2019-cmy302/).

**Go deeper:**

- **DDIA** chapter 8, "Timeouts and Unbounded Delays", page 281-284. Chapter 11, "Messaging Systems", page 441-446, on what to do when producers outrun consumers: drop, buffer or push back.
- **AlgoMaster** System Design Interviews: [Design Live Comments](https://algomaster.io/learn/system-design-interviews/design-live-comments). Microservices: [Bulkhead Pattern](https://algomaster.io/learn/microservices/bulkhead-pattern). System Design: [Cache Warming](https://algomaster.io/learn/system-design/cache-warming) and [Cache Stampede](https://algomaster.io/learn/system-design/cache-stampede).
- **Jordan has no life:** [Content Delivery Networks - You Need Them](https://www.youtube.com/watch?v=h5YK640kwXY).
- **Free:** AWS Builders' Library, [Using load shedding to avoid overload](https://builder.aws.com/content/3Eun1EEyX6p2e3VYNyRLSJzLuMV/using-load-shedding-to-avoid-overload) and [Timeouts, retries, and backoff with jitter](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter). Kubernetes' [Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/). Netflix's [concurrency-limits](https://github.com/Netflix/concurrency-limits). nginx's [ngx\_http\_upstream\_module](https://nginx.org/en/docs/http/ngx_http_upstream_module.html), for `max_fails` and `fail_timeout`.

## Lab

You'll write the limit, the backoff and the scaler, then spike-test the stack with and without them. From the repo root:

```bash
cp -R starters/ch28/. notes-app/
```

The copy adds these files and replaces none:

- `concurrency-limit.mjs`: `acquire`, `admitNext` and the `concurrencyLimit` middleware, which you write; `defaultPriority` and the rest, complete
- `backoff.mjs`: `backoffDelay`, `retryAfterMs` and `fetchWithRetry`, which you write, and `pause`, a wait that ends early when its caller aborts, complete
- `scaler.mjs`: `decide`, which you write; `floorAt` and `warn`, complete
- `scale.mjs`, `load/spike.js`, `compose.spike.yaml` and `deploy/nginx-spike.conf`, complete
- `test/ch28.test.mjs`, 19 tests. They need neither Postgres nor Redis, and the scaler's run on simulated time

All 131 earlier tests still pass. Of the 19 new ones, 17 fail; the two that pass check `defaultPriority` and that an app without the option limits nothing.

### Step 1: the limit

Write `admitNext`, which hands a freed slot on:

```js
  function admitNext() {
    // TODO (Chapter 28): while a slot is free, hand it to the oldest waiter of the highest priority:
    // go through PRIORITIES in order, and for each, while its queue has waiters and hasSlot(priority),
    // take the first waiter, call waiter.settle() (it stops its timer), then waiter.resolve(slot(priority)).
  }
```

Then `acquire`, which every request calls:

```js
  function acquire(priority = 'normal', { signal } = {}) {
    if (!PRIORITIES.includes(priority)) throw new TypeError(`unknown priority ${priority}`);
    // TODO (Chapter 28):
    // 1. If hasSlot(priority), resolve at once with slot(priority). (A release hands a slot straight to
    //    a waiter, so a free slot means nobody who could use it is waiting.)
    // 2. If this priority's queue already holds queueLimits[priority] waiters, count it in shed and
    //    reject with new Overloaded(priority, 'queue full').
    // 3. Otherwise return a promise and push a waiter { resolve, settle } onto queues[priority]:
    //    - after maxWaitMs, take it out of the queue, count it in shed, and reject with
    //      new Overloaded(priority, 'waited too long');
    //    - if `signal` aborts first (or already has), take it out of the queue and reject with
    //      new DOMException('The client went away', 'AbortError');
    //    - settle() clears the timer and removes the abort listener: admitNext calls it.
    return Promise.reject(new Error('TODO: acquire'));
  }
```

```bash
node --test --test-name-pattern="at most|a freed slot|reserved slots|is shed at once|goes away" test/ch28.test.mjs
```

<details><summary>Hint 1: one waiter, three endings</summary>

A waiter ends in exactly one of three ways: `admitNext` gives it a slot, its timer sheds it, or its signal aborts. Whichever comes first must stop the other two: clear the timer, remove the abort listener, and take it out of the queue. That's what `settle` and a `leave` helper are for.

</details>

<details><summary>Hint 2: why low priority never waits</summary>

A queue helps only if a slot comes free soon. Under a spike, low-priority requests would fill the queue and wait their 100 ms, then be shed anyway, having held memory and a connection the whole time. Shedding them at once is cheaper for everyone, and their clients get `Retry-After` sooner.

</details>

### Step 2: the middleware and the app

Write the middleware:

```js
// Express middleware. A shed request gets 503, a Retry-After of 1 to 3 seconds, chosen at random so
// that the clients refused together don't all come back together, and { error: { code: 'overloaded' } }.
export function concurrencyLimit({ limiter, priorityOf = defaultPriority, retryAfterSeconds = () => 1 + Math.floor(Math.random() * 3) }) {
  return async (req, res, next) => {
    // TODO (Chapter 28):
    // 1. Make an AbortController, and abort it on res 'close' (the response finished or the client left).
    // 2. await limiter.acquire(priorityOf(req), { signal }). If it rejects with AbortError, just return.
    //    If it rejects with Overloaded, set Retry-After to retryAfterSeconds() and answer 503 with
    //    { error: { code: 'overloaded', message: 'The service is busy. Try again in a moment.' } }.
    //    Pass any other error to next(err).
    // 3. If the signal aborted while you waited, call release() and return. Otherwise call release on
    //    res 'close', and next().
    next();
  };
}
```

Release on `close`, not `finish`: `close` fires both when the response is done and when the client goes away, and a slot held by a client that left is a slot lost for good. Then add the option to `createApp` in `app.mjs`, and use it right after `/health`, so a health check is never shed and no other route runs before it. Only the app's light middlewares run first: security headers, the request log, the CSRF check, and `express.json()`, which parses a body of up to 100 KB:

```js
export function createApp({ store, auth, log = console.log, allowedOrigins = [], queue = null, idempotency = null, telemetry = null, rateLimit = null, concurrency = null }) {
```

```js
  app.get('/health', (req, res) => res.json({ ok: true }));
  if (concurrency) app.use(concurrency); // Chapter 28: shed load before any route but /health
```

In `server.mjs`, import it and build it from `CONCURRENCY_LIMIT`, off when that's unset or 0:

```js
import { createConcurrencyLimit, concurrencyLimit } from './concurrency-limit.mjs';
```

```js
// Chapter 28: at most CONCURRENCY_LIMIT requests at once in this copy, a quarter of them kept for critical
// requests; the rest wait up to 100 ms by priority, or are shed with 503. Off when unset or 0.
const inFlight = Number(process.env.CONCURRENCY_LIMIT ?? 0);
const concurrency = inFlight > 0 ? concurrencyLimit({ limiter: createConcurrencyLimit({ limit: inFlight, reserved: Math.floor(inFlight / 4), maxWaitMs: 100 }) }) : null;
```

And pass `concurrency` to `createApp`, after `rateLimit: limits`. Then:

```bash
node --test --test-name-pattern="notes app|give up|without the concurrency|defaultPriority" test/ch28.test.mjs
```

### Step 3: backing off

Write the three functions in `backoff.mjs`:

```js
// Full jitter: a random wait from 0 up to min(capMs, baseMs × 2^attempt), attempt counting from 0, or up
// to atLeastMs if that's longer. fetchWithRetry passes the server's Retry-After as atLeastMs, so a crowd
// told to wait the same time comes back spread over as long again, not all at once.
export function backoffDelay(attempt, { baseMs = 200, capMs = 20_000, random = Math.random, atLeastMs = 0 } = {}) {
  // TODO (Chapter 28): Math.floor of random() times the larger of atLeastMs and the smaller of capMs and
  // baseMs × 2^attempt.
  return 0;
}
```

```js
// Retry-After, in milliseconds: either a number of seconds, or an HTTP date (RFC 9110). Null if the
// header is missing or unreadable.
export function retryAfterMs(value, now = Date.now()) {
  // TODO (Chapter 28): null for a missing header; whole seconds ("3") times 1000. Otherwise it should be
  // a date, which starts with the day's name: return null unless it starts with three letters. Date.parse
  // it, adding " GMT" when it doesn't end with GMT (the asctime form has no zone, and means GMT), and
  // return the milliseconds from now until then (0 if that's past), or null if it isn't a date.
  return null;
}
```

```js
// fetch, retried up to `retries` times on 429, 502, 503, 504 or a network error: the default of 2 makes
// three attempts in all. Only an idempotent request is retried, or one with an Idempotency-Key header
// (Chapter 10), because a POST that failed with no answer may already have run. Each wait is the
// server's Retry-After, if it sent one, up to capMs, plus jitter spread over at least as long again. A
// request the caller aborts stops at once. Returns the last response, or throws the last network error.
export async function fetchWithRetry(url, init = {}, { retries = 2, baseMs = 200, capMs = 20_000, random = Math.random, now = Date.now, sleep = pause, fetch: send = fetch } = {}) {
  // TODO (Chapter 28): a loop over attempts 0, 1, 2 ...
  // - Call send(url, init); a throw is a network error, unless init.signal is aborted: then the caller
  //   canceled the request, so throw at once.
  // - Return the response (or throw the error) when it succeeded, when the request isn't retryable
  //   (not in IDEMPOTENT and no Idempotency-Key header), or when attempt has reached `retries`.
  //   RETRY_STATUSES and network errors are what failed.
  // - Otherwise cancel the response's body, and sleep(ms, init.signal) for `asked`, retryAfterMs(its
  //   Retry-After header, now()), or 0 if there was none, but no more than capMs, plus
  //   backoffDelay(attempt, { baseMs, capMs, random, atLeastMs: asked }).
  return send(url, init);
}
```

```bash
node --test --test-name-pattern="backoffDelay|retryAfterMs|fetchWithRetry" test/ch28.test.mjs
```

### Step 4: the scaler

`floorAt` and `warn` are complete; write `decide`:

```js
  // current: copies running now. rps: requests a second over the last interval.
  // Returns { copies, reason }.
  function decide({ now, current, rps = 0 }) {
    // TODO (Chapter 28):
    // 1. forLoad = the copies the load needs: rps / perCopy, rounded up. Take the floor and its reason
    //    from floorAt(now). want = forLoad or the floor, whichever is larger, but never above max. The
    //    reason is 'load' when forLoad is above the floor, and the floor's reason otherwise.
    // 2. If forLoad >= current, the load needs every copy: set lastNeeded = now.
    // 3. If want > current, scale up at once: set lastNeeded = now, and return { copies: want, reason }.
    // 4. If want === current, return { copies: current, reason }.
    // 5. Scaling down: until cooldownMs has passed since lastNeeded, return current with reason
    //    'cooldown'. Until stepDownEveryMs has passed since lastStep, return current with reason
    //    'stepping down'. Otherwise set lastStep = now and return current - stepDown, but not below
    //    want, with reason 'stepping down'.
    return { copies: min, reason: 'TODO' };
  }
```

```bash
node --test --test-name-pattern="scaler|sudden drop|surge|warning|dip" test/ch28.test.mjs
node --test test/ch28.test.mjs
npm test
```

The tests call `decide` every 15 simulated seconds through a 5-hour match, so they run in milliseconds. They check the lead, the cooldown, one step at a time, the floor until the grace period ends, and that a surge during the step-down gets every copy back at once.

### Step 5: spike the stack

Stop anything on ports 8080 and 8081, such as Chapter 26's history service, then bring up Chapter 13's stack with the spike override. It publishes Postgres on port 5439 for the seed script and nginx's status page on 8081, both on your machine only:

```bash
docker compose -f compose.yaml -f compose.spike.yaml up -d --build --wait nginx
DATABASE_URL=postgres://postgres:dev-only-password@localhost:5439/notes node load/seed.mjs
```

The seed took a minute in the reference's run. Now spike it with the limit off, the default:

```bash
BASE=100 PEAK=1600 HOLD=30s k6 run load/spike.js
```

k6's summary shows the 99th percentile for each priority, and counts the 503s. The script tells k6 that a 503 is an expected answer, so its `http_req_failed` line counts only real failures: dropped connections, 502s and 504s. Then turn the limit on, which recreates the copies, and run the same spike:

```bash
CONCURRENCY_LIMIT=16 docker compose -f compose.yaml -f compose.spike.yaml up -d --wait --no-deps app
BASE=100 PEAK=1600 HOLD=30s k6 run load/spike.js
```

In the reference's runs, as the lesson describes, writes went from 7.7 to 9.8 seconds at the 99th percentile down to 235 to 299 ms, and the failures from 17% to 23% of requests to none, besides 7,785 to 10,503 low-priority requests shed. Your numbers depend on your machine: if 1,600 a second doesn't overwhelm three copies, raise `PEAK` until the run without the limit fails.

### Step 6: scale with the scaler

In a second terminal, run the scaler against the stack, with the same `CONCURRENCY_LIMIT` as the copies, so the ones it adds match:

```bash
CONCURRENCY_LIMIT=16 MIN=3 MAX=6 PER_COPY=150 node scale.mjs
```

Run the spike again, and watch its log: the load, the decision and its reason every 15 seconds. When the spike ends, it holds 6 copies for its cooldown, then removes one at a time: `scale.mjs` shortens the lesson's 10-minute cooldown to 2 minutes and its 2-minute steps to 30 seconds (`COOLDOWN_MS` and `STEP_DOWN_EVERY_MS` set them), so you can watch it. Then try a warning, a few seconds before you start the next spike:

```bash
curl -X POST 'http://127.0.0.1:8090/warn?copies=6&seconds=300'
```

To time the new copies, find each one's first request in its log with `docker compose logs app`, and compare it with the scaler's decision. Last, give the scaler a schedule: copy the example in `scale.mjs`'s header into a file, with short times: a start 3 minutes from now, an end 5 minutes after that, `leadMinutes` of 1 and `graceMinutes` of 2, and pass its name as the scaler's argument. Stop the stack with `docker compose down` when you're done.

## Break it

1. **Release on `finish`.** In the middleware, release the slot on `res.on('finish')` instead of `close`. `requests whose clients give up free their slots` fails with `the running one gave its slot back: not within 2000 ms`: a client that went away left its slot taken, for good. Lose enough of them in a spike, and the copy refuses everything.
2. **Let low priority wait.** In `createConcurrencyLimit`'s defaults, give `low` a queue of 50. `a low-priority request is shed at once when there is no free slot` fails with `The validation function is expected to return "true". Received false`, and below it `Caught error:` and `Overloaded: overloaded: low request shed, waited too long`: the request waited 100 ms for nothing, then was shed anyway.
3. **Let nginx count 503 as failure.** Put `http_503` back into `proxy_next_upstream` in `deploy/nginx-spike.conf`, recreate nginx with `docker compose -f compose.yaml -f compose.spike.yaml up -d --force-recreate --no-deps nginx`, and spike with the limit on. In the reference's run, 56,870 of 62,400 requests (91%) answered 502, writes included, and nginx logged `no live upstreams while connecting to upstream`.
4. **Spike Chapter 13's nginx.** Mount Chapter 13's `nginx.conf` instead of the spike config, and spike with the limit off. In the reference's run, 27% of requests failed: k6 logged `Request Failed` with `EOF`, and nginx logged `512 worker_connections are not enough` 5,385 times.

## Check

**1. Why does latency keep growing during a spike, instead of settling at a new, slower level?**

<details><summary>Answer</summary>

Because the queue grows every second that requests arrive faster than they're served. Each new request waits behind all the ones already queued, so its wait is longer than the last one's, for as long as the spike lasts. Every queued request is still in flight, so the number in flight grows with the queue and fills connection limits and memory, until something breaks: in the lab, nginx's connections. Only a lower arrival rate, more capacity or refused requests stop it.

</details>

**2. Why reserve slots for critical requests, when they could simply go to the front of the queue?**

<details><summary>Answer</summary>

Going to the front helps only when a slot comes free. If low-priority requests hold every slot, a critical one waits until one finishes, which can be a long time if those requests are slow. Reserved slots mean a critical request can start at once, however many cheaper requests arrived first, unless other critical requests already hold every slot. The cost is that normal and low-priority requests can never use those slots, even when no critical request needs them.

</details>

**3. A thousand clients are refused in the same second, each told `Retry-After: 1`. What happens without jitter, and with it?**

<details><summary>Answer</summary>

Without jitter, they all retry one second later, at the same moment, as a new spike as large as the first; refused again, they come back together again, in waves. With jitter below the exponential ceiling alone, each would add a random 0 to 200 ms to the second it was told, and the thousand would still come back within a fifth of a second, 5,000 a second. So the lab's client spreads its jitter over the `Retry-After` when that's longer: each waits 1 to 2 seconds, and the thousand return evenly, about 1,000 a second. The lab's server also picks `Retry-After` at random from 1 to 3 seconds, which spreads them over 1 to 6 seconds: in a simulation, the busiest 200 ms held about 80 retries, against about 350 with jitter of 0 to 200 ms.

</details>

**4. In the lab, six copies served no more than three. What would have to be true for them to help?**

<details><summary>Answer</summary>

The copies would have to be the bottleneck. In the sandbox, they shared 4 cores with Postgres, nginx and k6, and Postgres was the busiest. Separate machines for the copies would help only until the database was full again; after that, the help has to come from the database: faster queries, a cache in front of it, read replicas (Chapter 19) or more shards (Chapter 20). Measure what's full before you add copies.

</details>

**5. Why scale down slowly after a match, when every idle copy costs money?**

<details><summary>Answer</summary>

Because the drop may not last: a post-match show, a ceremony or a close finish can bring viewers back within minutes, and a copy removed now takes time to return: 11 seconds in the lab, a minute or more for Hotstar. A cooldown and one-step-at-a-time scaling cost a few copy-minutes; being caught short by a second surge costs failed requests at the worst moment. A floor until the scheduled end makes the plan, not the last minute's load, decide.

</details>

## Hard problems

**1. An adaptive limit.** Replace the fixed limit with one that adjusts itself: AIMD (add one when a request finishes faster than a target, halve it after a slow one or a timeout), or a gradient limit that compares latency with the lowest seen. Done when, under the lab's spike, your limit settles without you choosing a number, writes stay under 400 ms at the 99th percentile with three copies, and with six copies each copy's limit settles lower than with three.

**2. A panic switch.** Store a flag in Redis that every copy reads at most once a second. When it's on, `GET /notes?tag=` answers from a cache of the last minute's answers, or 503 if there is none, and nothing else changes. Done when flipping it during the lab's spike lowers Postgres's CPU, every other route keeps working, and a test shows the switch's behavior with a fake clock.

**3. One query for many requests.** Make concurrent requests for the same note share one database query: the first starts it, and the others wait for its answer (request coalescing, or "single flight"). Chapter 8's stampede guard did this for cache misses; here there is no cache, so coalesce at the store, and keep nothing once the query returns. Done when 100 concurrent requests for one note run 1 query, a failure reaches every waiter, and the next request after it runs a fresh query.

**4. Drain before you stop.** The lesson's scale-down lost nothing, because nginx retried each request that found a copy gone. But `scale.mjs` stops copies first, nginx keeps sending them requests until its next DNS lookup, up to 10 seconds later, and a write already sent to a copy that then fails isn't retried, because `non_idempotent` isn't listed. Drain in the right order instead: stop sending a copy new requests, wait for its in-flight requests to finish, then stop it. Done when, while scaling from 6 copies to 3 during a load of writes, nginx sends no request to a stopped copy and no write fails, in three runs, and your write-up says what nginx's 10-second DNS lookup did before and after.

**5. Design: live comments for a final.** Design the comments under a live stream of the final: 20 million viewers, and 10,000 comments a second after a wicket. Work through AlgoMaster's [Design Live Comments](https://algomaster.io/learn/system-design-interviews/design-live-comments) and Jordan has no life's [25: Live Streaming (Twitch)](https://www.youtube.com/watch?v=MWjQs9I7clo). Done when your design says how a comment reaches viewers, what each viewer is shown when 10,000 arrive a second, what's shed first, and what happens at the final ball.

<details><summary>Answer</summary>

No viewer can read 10,000 comments a second, so don't send them all: sample. Comments go to a partitioned log (Chapter 26), keyed by stream; fan-out servers subscribe to it and push a sample, a few comments a second, to each connected viewer over WebSockets or server-sent events (Chapter 31), preferring friends' comments and the ones others react to. A final's 10,000 small comments a second fit one partition; a bigger event would key by stream plus a shard number, and each fan-out server would read every shard. Rate-limit each viewer's comments (Chapter 27), and shed in order: reactions and comment counts first, then comments, never the video or payments. The fan-out tier is scheduled to the final's size beforehand; at the final ball, expect the biggest burst of the match and then a sudden drop, so scale down slowly.

</details>

## Write-up

In `notes/ch28.md`, write three things. First, a table of your Step 5 runs, with and without the limit: the 99th percentile for each priority, the requests shed and the failures. Second, the timeline of one reactive scale-up from your Step 6 logs: when the spike began, when the scaler decided, and when the new copies served their first request. Third, how you would set the floor and the grace period for a real match in your product, and why.

## At work

For a service you know:

1. Find what happens when it gets twice its peak traffic: does it shed, queue, or slow down for everyone? Look for a concurrency limit, a queue length, or a timeout that decides it.
2. Find how it scales: scheduled, reactive or by hand, how long a new copy takes to serve, and what decides scaling down.
3. Check what its clients do on a 503 or a 429: whether they retry at once, back off, add jitter, or honor `Retry-After`.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
