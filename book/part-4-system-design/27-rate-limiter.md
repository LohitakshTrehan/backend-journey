# 27 · A rate limiter: buckets, windows and where the limit lives

A rate limiter counts each client's requests over time and refuses the ones over its limit, so one client can't take what the others need. You'll build a token bucket and a sliding-window counter as Redis Lua scripts, in Express middleware that every copy of the app shares, and weigh them against a fixed window, a sliding log and a separate limiter service.

## You already throttle on the frontend

You've throttled a scroll handler to once every 100 ms, disabled a button while its request runs, and backed off after a third-party API answered 429. A server's rate limiter is the other side of that last one.

| On the frontend | In a rate limiter |
| --- | --- |
| Throttling your own handler, so your page does less work | Limiting each client, so a shared service stays fair to all of them |
| Reading `X-RateLimit-Remaining` from someone else's API | Sending `RateLimit` and `Retry-After`, so your clients know when to slow down |
| Retrying after a 429, with backoff | Answering 429 quickly, before doing the work |
| A limit your own code always obeys | A limit some clients ignore: careless scripts, and attackers |

A frontend throttle protects your page from your own code. A server limits clients it doesn't control. It does that for four reasons:

- **Fairness:** one user's runaway script shouldn't slow everyone else down.
- **Cost:** each request costs CPU, database time, or money paid to another API.
- **Abuse:** a password guesser gets a few tries, not millions. This keeps Chapter 6's promise, whose Hard problem 2 throttled guessing.
- **Protection:** a downstream service, one that yours calls, such as a payment provider, may have its own limit. Limiting what comes in to you helps keep what you send on under it.

A rate limit is not the same as Chapter 15's in-flight limit. That limit counts work in progress, whoever sent it, and turns requests away when the server is busy: that's load shedding, and Chapter 28 builds more of it. A rate limit counts one client's requests over time, and refuses them even when the server is idle. Stripe runs both kinds: a request rate limiter per user, which it calls the most important, and load shedders. One looks at the whole fleet, all of a service's servers together; another at each server's workers, the processes that handle its requests.

|  | Rate limit | Load shedding |
| --- | --- | --- |
| Counts | One client's requests over a period | All requests in progress now |
| Refuses when | That client goes over its limit, however idle the server is | The server is too busy, whoever sent the request |
| Answers | 429 Too Many Requests | 503 Service Unavailable |
| Example | 5 sign-in attempts per 15 minutes | Chapter 15's 64 requests in flight |

## Six ways to count

Take one rule, 10 requests a minute per user, and count it six ways. The last three work like buckets, and their examples use the lab's API rule instead: bursts of 20, then 10 a second.

**Fixed window.** Keep one counter per user per clock minute, in a key such as `rl:api:ada:29959042`, where the number is the minute since 1970. Each request runs `INCR` on it, which adds 1 and returns the new count, starting from 0 when the key doesn't exist. The request is allowed if that count is 10 or less, and `EXPIRE` deletes the key after the minute.

- Example: a client sends 10 requests at 0:59, and all pass. At 1:01 a new minute starts at zero, so 10 more pass: 20 requests in 2 seconds, twice the limit.
- Pros: one counter per user, and an atomic `INCR`. Send `EXPIRE` with it, in a script as the lab's fixed window does, or between `MULTI` and `EXEC`: Redis queues the commands sent after `MULTI` and runs them together at `EXEC`. If a client sends the two separately and crashes between them, the key never expires and stays in Redis's memory. It's easy to explain to clients: "the count resets at the top of each minute."
- Cons: the boundary lets bursts of up to twice the limit through. And every client's count resets at the same moment, so throttled clients all retry together at :00.

**Sliding log.** Keep a timestamp for every request, in a Redis sorted set. Each request removes timestamps older than a minute (`ZREMRANGEBYSCORE`), counts what's left (`ZCARD`), and adds itself if there's room (`ZADD`).

- Example: after the 10 requests at 0:59, the log refuses everything until 1:59, when they start to leave the last minute.
- Pros: exact. No boundary burst, and `Retry-After` is exactly when the oldest entry leaves.
- Cons: memory grows with the limit. In this chapter's Redis, a log of 1,000 entries (a limit of 1,000 an hour) took about 120 KB for one client, against 144 bytes for the two counters below. A million clients would need about 120 GB.

**Sliding-window counter.** Keep the fixed window's counters, and also read the previous window's. Estimate the last minute as all of this window's count plus the share of the previous window's count that still falls inside the last minute.

- Example: at 1:15, the previous minute counted 8 and this one 3. The last minute is 45 seconds of the previous one and 15 of this one, so the estimate is 8 × 45/60 + 3 = 9. One more request fits, and the one after it doesn't.
- Pros: two small counters per client, and it smooths the boundary: at 1:01, the 10 requests from 0:59 still count as 10 × 59/60, about 9.8. Cloudflare checked theirs against 400 million requests from 270,000 sources: 0.003% were wrongly allowed or limited.
- Cons: it's an estimate, because it assumes the previous window's requests were spread evenly. If they all came at its start, it over-counts and the client waits longer than it should. In the lab's sign-in test, a client that used its 5 attempts in the first second of a 15-minute window is told to wait 18 minutes, where a log would say 15. When the next window starts, all 5 still count in full. Three minutes into it, a fifth of the window, they have shrunk to 4, which leaves room for one more. If they all came at the end, it under-counts. Ten requests at 0:59 count as only 5 at 1:30, so five more get in, although all ten are still inside the last minute: 15 where the rule says 10.

**Token bucket.** Give each client a bucket that holds up to `capacity` tokens and gains `refill` tokens a second. Each request takes a token, and is refused if the bucket is empty. Store only two numbers, the tokens and when you last counted them, and add the refill when the next request comes: `tokens = min(capacity, tokens + seconds since then × refill)`.

So the refill is arithmetic, not a timer: no job goes round topping up buckets. Press **Wait 1 s**, and nothing changes in Redis. Then press **One request**, and both stored numbers move.

![Nothing refills the bucket: the next request works out what it gained](../images/ch27-token-bucket.png)

*[Click here to play with this interaction](../assets/ch27-token-bucket/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d9cfc916-667e).*

- Example: capacity 20 and refill 10 a second. A page that fires 15 requests when it loads gets all 15. A script that sends 50 at once, every second, gets 20 the first time, then 10 each second.
- Pros: bursts up to the capacity, a steady rate after that, and two numbers per client. `Retry-After` is exact: the time to gain one token.
- Cons: two settings to tune instead of one. A client can send a full burst again every time the bucket refills. And it's harder to state as a quota: "20 at once, then 10 a second" is not "600 a minute".

This picture sends the fixed window's two bursts, ten requests at 0:59 and ten at 1:01, through the first four ways. Its token bucket holds 10 and gains one every 6 seconds, which is 10 a minute read as a bucket. Move **Second burst at**: one row gives everything back at once, a minute after the first ten, and two let requests in again one by one.

![The same two bursts: only the fixed window forgets at 1:00](../images/ch27-windows.png)

*[Click here to play with this interaction](../assets/ch27-windows/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d9cfc916-667e).*

**Leaky bucket.** Requests join a queue that drains at a fixed rate, and a full queue refuses new ones. nginx's `limit_req` works this way: with its `burst` setting, extra requests wait in line instead of being refused.

- Example: at 10 a second with a burst of 20, 30 requests sent at once to nginx in this chapter's sandbox gave the first an answer at once, made 20 wait their turn, and refused 9 with 429. That status comes from `limit_req_status 429` in the configuration; nginx's default is 503. The last one waited about 2 seconds.
- Pros: whatever comes in, it sends work on at a smooth rate, which protects a fragile service behind it.
- Cons: waiting in the queue adds latency, and each waiting request holds a connection.

The token bucket and the leaky bucket refuse the same requests: a bucket of 21 tokens refilling 10 a second would also have refused those 9. They differ in what happens to the ones they accept. A token bucket passes a burst on at once; a leaky bucket spreads it out, at the cost of latency. nginx's `nodelay` option makes its `limit_req` pass a burst on at once, like a token bucket.

**GCRA.** The generic cell rate algorithm comes from ATM (Asynchronous Transfer Mode), a 1990s telecom network design that carried data in fixed-size cells. It keeps a token bucket in one number per client: the theoretical arrival time, when the next request would be on schedule if the client sent at exactly the refill rate. A request is allowed if that time is no more than the burst allowance ahead of now. Allowing it moves the time on by one interval, the gap between requests at the refill rate. After a quiet spell the time lies in the past, and then it counts as now, so silence never saves up more than one full burst.

- Example: 10 a second is one request every 100 ms, and a capacity of 20 allows 19 intervals ahead, 1.9 seconds. Twenty requests at once move the client's time 2 seconds ahead, so the 21st is refused, and 100 ms later one more fits: the token bucket's answers, from one number.
- Pros: one number per client instead of two, and just as exact. `Retry-After` is how far the time is beyond the allowance.
- Cons: harder to explain and to debug, because the requests left aren't stored: you work them out from the time. Hard problem 5 builds it.

|  | Stores per client | Bursts | Accuracy | Best for |
| --- | --- | --- | --- | --- |
| Fixed window | 1 counter | Up to 2 × the limit at a boundary | Off at boundaries | Quotas people read, such as 1,000 a day |
| Sliding log | Every request's time | Up to the limit | Exact | Small limits that must be exact |
| Sliding-window counter | 2 counters | About the limit | An estimate | Limits per period, such as sign-in attempts |
| Token bucket | 2 numbers | Up to the capacity, every time it refills | Exact for its own rule | API traffic, which comes in bursts |
| Leaky bucket | A queue of waiting requests | Held in the queue, then sent on at the rate | An exact rate out | Smoothing traffic to a fragile service |
| GCRA | 1 time | Up to the capacity, as the token bucket | Exact for its own rule | The token bucket's uses, with half the state |

The lab builds two of them: a sliding-window counter for sign-in attempts, a limit people state per period, and a token bucket for API requests, which come in bursts when a page loads.

## Doing it atomically

A token bucket reads two numbers, computes, and writes them back. If two app copies run that read-modify-write cycle at once, both can read "1 token left", both allow their request, and both write back 0: one update is lost. That's the lost update problem (Ref: DDIA: chapter 7 page 242-243). A fixed window doesn't have it, because `INCR` reads and writes in one atomic operation (Ref: DDIA: chapter 7 page 243).

A token bucket needs more than one command, so the lab sends the whole check to Redis as a Lua script. Redis runs a script start to finish with no other command in between, the same idea as Chapter 21's serial execution, where a database runs whole transactions one at a time, on one thread (Ref: DDIA: chapter 7 page 253-255). The alternatives each cost something:

- **`WATCH`, `MULTI` and `EXEC`:** optimistic. You `WATCH` the key, read it, and send the writes between `MULTI` and `EXEC`; Redis aborts the transaction at `EXEC` if another client changed the key since `WATCH`, and you retry. Pros: plain commands, with no script to write, through any client. Cons: under the heavy contention that a limiter sees during an attack, many attempts abort.
- **A lock around the check:** Pros: it works for any read-modify-write, even one that spans Redis and another store. Cons: two more round trips, and a lock to expire if a client dies holding it.
- **Lua:** one round trip, and nothing to retry. In this chapter's sandbox, one check took 0.02 to 0.05 ms at the median against Redis on the same machine, and 20,000 checks sent at once finished in 0.2 to 0.3 seconds. The cost is that a slow script blocks every other client of that Redis, so keep scripts short.

Two rules make a script safe to move to Redis Cluster, which Chapter 20 introduced. Pass every key the script touches in `KEYS`, never build a key name inside the script, so Redis knows where the script must run. And give a client's two window counters the same hash tag, the part of the key in braces, such as `rl:login:{ada@example.com|203.0.113.7}:1997269`: Redis hashes only the tag, so both counters land in one slot. Without it, the cluster refuses the script with `CROSSSLOT Keys in request don't hash to the same slot`, as a one-node cluster did in this chapter's sandbox.

**Whose clock?** The script needs the time. The lab passes each app copy's own clock as an argument, which lets the tests control it. Copies' clocks differ by a few milliseconds, even with NTP correcting them (Chapter 22). So a copy whose clock is behind could compute a negative refill, and take tokens away. Or it could move the bucket's time backwards, and the next copy would add the tokens for those milliseconds a second time (Ref: DDIA: chapter 8 page 291-292). The script guards against that: it only adds tokens when `now` is after the stored time. A clock that runs far ahead does more harm. One request through a copy that is 60 seconds ahead stores a time 60 seconds in the future, and the other copies then add no tokens until their own clocks reach it. In this chapter's sandbox, a client that kept asking was refused all that time. The other choice is Redis's own clock: a script can call `TIME`, so every copy uses one clock, and no copy can run ahead of the rest. That's more accurate, but tests can't control Redis's clock, and your code then depends on one Redis server's time.

## Where the limiter lives

The same algorithm can run in four places.

**In each app copy's memory.** A `Map` of counters in the process.

- Example: Chapter 13 runs three copies behind nginx, each with a limit of 20. nginx spreads requests across them, so a client gets up to 60.
- Pros: no network hop, and nothing else to run.
- Cons: each copy counts alone, so the real limit is the copy's limit times the number of copies, and changes as you scale. A restart forgets every count.

**In middleware, with a shared store.** The lab: each copy runs the check, and the counts live in Redis.

- Example: three copies, one bucket per user. In this chapter's sandbox, 60 requests sent at once through nginx got 21 or 22 answers of 200, and 429 for the rest: the capacity of 20, plus the tokens that refilled while they ran.
- Pros: one limit, however many copies. The middleware runs after sign-in, so it knows the user, their plan, and the route, and can limit by any of them.
- Cons: a Redis round trip on every request, and Redis becomes a dependency of every request: when it's down, you must choose to fail open, letting every request through, or to fail closed, refusing them all (more on that below). And every service that wants limits needs this code, in its own language.

**At the edge.** The first server a request reaches (Chapter 1) counts it, before your app sees it. That can be nginx, with `limit_req`. It can be an [API gateway](https://blog.algomaster.io/p/load-balancer-vs-reverse-proxy-vs-api-gateway), one entry point in front of many services that routes requests and does shared work such as checking tokens. Or it can be a CDN's web application firewall (WAF), whose rules read each HTTP request and can refuse it.

- Example: nginx refuses an address that sends more than 10 sign-in requests a minute, before the request reaches Node.
- Pros: a flood is turned away before the app spends anything on it, and the rule needs no code.
- Cons: the edge knows only what's in the request (the address, the path, headers), not who the user is or their plan, unless it verifies sessions itself. And nginx counts in its own memory, so two nginx copies each allow the limit.

**A separate limiter service.** Every service asks the limiter service "may this request go?" before doing the work. Or a proxy in front of the service asks for it, such as [Envoy](https://www.envoyproxy.io/docs/envoy/latest/intro/what_is_envoy): an open-source proxy that companies run beside each copy of a service, to handle its network traffic. Envoy's global rate limiting works this way: it calls a rate limit service over gRPC, and Envoy's reference implementation of that service, written in Go, keeps its counts in Redis.

- Example: a team runs services in Go, Node and Java, and wants one place to set "100 searches a minute per API key" across all of them.
- Pros: rules live in one place, written once for every language, and change without redeploying the services. One service sees every limit, which makes them easy to monitor.
- Cons: a second network hop before every request, from the service to the limiter and from the limiter to its store; Hard problem 3 measures it. It's one more service to run and scale. And if it's down, every service must choose to fail open or closed.

|  | Each copy's memory | Middleware and Redis (the lab) | The edge | A limiter service |
| --- | --- | --- | --- | --- |
| Knows the user | Yes | Yes | Only by address, unless it checks sessions | Only what the caller sends it |
| Extra hops | None | One to Redis | None | One to the service, one to its store |
| Copies share one limit | No | Yes | Per edge copy | Yes |
| Changing a limit | Redeploy | Redeploy | Reload the edge's config | Update the service |

Large systems combine them: a coarse per-address limit at the edge stops floods, and finer per-user and per-plan limits in the app or a limiter service keep things fair.

## Who is the client?

The key decides who shares a limit.

- **By address:** works before sign-in. But one address can hide many users, such as a school or a mobile carrier sharing one public address, so a per-address limit must be loose. And an IPv6 address has 128 bits, of which a device's network usually fixes only the first 64: a /64 block, in Chapter 7's notation. The device can pick any of the block's 2^64 addresses, so limits on IPv6 count by the block, not the single address. The lab counts each /64 as one client. A /64 is the smallest block a network is usually given, and many ISPs give a home a /56, whose 8 extra free bits make 256 blocks of that size. So counting by /64 slows an attacker who rotates through blocks but doesn't stop one.
- **By user or API key:** fair, because each account gets its own limit. But it can't stop anything before sign-in.
- **By email and address, for sign-in.** The lab's choice. An attacker guessing Ada's password gets 5 tries per 15 minutes from each address, and Ada, signing in from another address, isn't locked out. Keying by email alone would let an attacker lock Ada out with 5 wrong guesses. Keying by address alone would make everyone behind one shared address share 5 tries. The gap that's left is one address trying a few passwords on each of many emails, as credential stuffing does with leaked email and password pairs; Hard problem 2 adds a per-address limit across emails for it.

The lab builds the sign-in key in `loginKey`. It trims and lowercases the email exactly as sign-in does; otherwise `ADA@example.com`, or the same address with a space in front, would each get 5 more tries at Ada's password. It cuts the email to 254 characters, the longest an email address can be: Express already refuses a JSON body over 100 KB, but 100 KB of "email" would still make a 100 KB key. And the lab counts every sign-in attempt, not only failures, which is simpler and stricter; Hard problem 2 counts only failures. It limits only `POST /auth/login` before sign-in, though `/auth/signup` runs the same slow password hash for anyone; a real deployment limits it per address too, as Hard problem 4 does at the edge.

**Behind a proxy, `req.ip` lies until you tell Express who to trust.** In Chapter 13's stack, every request reaches the app from nginx, so `req.ip` is nginx's address for everyone. The fix is the `X-Forwarded-For` header, a list of addresses that should start with the client's, and that each proxy adds to. Chapter 13's `nginx.conf` tells nginx to add the address it saw to the end of that list, with its `proxy_set_header X-Forwarded-For` line; without it, nginx adds nothing and passes on whatever header the client sent. With `app.set('trust proxy', 1)`, Express trusts one proxy, nginx, and takes the last address in that header. With `true`, Express trusts every address in it, and takes the first one, which the client wrote itself. Set the number of proxies you really have, and only when clients can't reach the app except through them: Chapter 13's `compose.yaml` publishes nginx's port and not the app's.

Here a client has typed an address of its own into the header. With **One that lies**, compare **true** and **1**. Then pick **An honest client**: the two settings agree, so testing with honest clients never shows the difference.

![Only the last address was written by your own proxy](../images/ch27-forwarded-for.png)

*[Click here to play with this interaction](../assets/ch27-forwarded-for/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#d9cfc916-667e).*

## Telling clients: 429, Retry-After and RateLimit

A refused request gets 429 Too Many Requests, from RFC 6585, and a `Retry-After` header that says how many seconds to wait, from RFC 9110. A client that honors `Retry-After` stops retrying blindly, which helps you most when many clients are refused at once; Chapter 28 adds jitter to those retries.

The IETF's httpapi working group is standardizing three more header fields, in draft-ietf-httpapi-ratelimit-headers, whose draft 12 is from November 2026: `RateLimit-Policy` and `RateLimit`, below, and `RateLimit-Partition`, which names what each policy's quota is counted by, such as the user or the method. It's still a draft, and many APIs send older, unstandardized names such as `X-RateLimit-Remaining`. The lab sends draft 12's first two:

```
RateLimit-Policy: api;q=20;w=2
RateLimit: api;a=9;w=2
```

`RateLimit-Policy` describes the rule: the policy named `api` has a quota (`q`) of 20 over a window (`w`) of 2 seconds, the time an empty bucket takes to fill. `RateLimit` describes the client's state: 9 requests available (`a`), and the client shouldn't use more than those within the next 2 seconds (`w`). The draft says `Retry-After` shouldn't point earlier than the end of that window, so on a refusal the lab sets the window to the same number of seconds as `Retry-After`. The draft also defines problem types for refusals, such as `quota-exceeded` for a 429 and `temporary-reduced-capacity` for a 503. A problem type names the kind of error inside the JSON error format that [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html) standardizes; the lab keeps the app's own format.

**Fail open or fail closed?** When Redis can't be reached, the limiter can't count. Slow counts as down: a Redis that stops answering without closing its connection would hold every request, so the lab's middleware waits at most 100 ms (`timeoutMs`). In the reference's run, with Redis frozen by `kill -STOP`, which pauses a process until `kill -CONT` wakes it, a sign-in went through after 104 ms; without the timeout, it waited until the client gave up. The timeout ends the wait, not the check: once Redis wakes, it runs the scripts it was sent, and counts requests that were answered long ago.

|  | Fail open (the lab's default) | Fail closed |
| --- | --- | --- |
| When Redis is down or silent | Requests go through, unlimited, and each logs a warning | Requests are refused with 503 |
| Good for | Ordinary API traffic: an outage of the limiter shouldn't become an outage of the app | Work that's costly or risky to allow without a limit, such as sending SMS codes, which cost money each |
| Risk | No limit while Redis is down: an attacker who can take Redis down gets unlimited tries | Redis becomes a single point of failure, one part whose outage stops everything that needs it: here, every limited route |

Stripe fails open: any error in its limiters, including Redis going down, lets requests through. It also adds a switch to turn each limiter off, and runs a new limiter in a log-only mode first, to see what it would have refused. The lab lets both of its limits fail open, sign-in included: failing closed would lock every user out while Redis is down, and each guess still costs a slow password hash (Chapter 6). A stricter system fails sign-in closed, and replicates Redis (Chapter 19) so it is rarely down.

A mistake of your own fails open too. With an error in the Lua script, every request gets through, and only the log says so: `rate limiter api unavailable`. So alert on that line, even while Redis is up. The lab's `createLimiter` catches the simplest mistakes sooner: a setting that can't work, such as a misspelled `refillPerSecond` or a limit of 0, throws an error, and the server doesn't start.

## What the lab builds

`rate-limit.mjs` holds three Lua scripts (the token bucket and the sliding-window counter, which you write, and a complete fixed window for comparison), `createLimiter`, which runs them, and `rateLimit`, the Express middleware, which you write. `createApp` gains an optional `rateLimit` option: a `login` limit that runs before the password check, and a `requests` limit for `/notes`, `/imports` and `/jobs`. Both are Express middleware, so Chapter 10's gRPC calls, which never pass through Express, aren't limited. Without the option, the app is exactly as before. The server turns both on with `RATE_LIMITS=true`, keyed by `loginKey` (the email and the address) for sign-in, and by user for requests.

## Read alongside

**Core, this week:**

- **DDIA** chapter 7, "Preventing Lost Updates", page 242-246, and "Actual Serial Execution", page 252-256, where Redis's Lua scripts appear among stored procedures.
- **AlgoMaster** System Design: [Rate Limiting](https://algomaster.io/learn/system-design/rate-limiting). API Design: [Rate Limiting](https://algomaster.io/learn/api-design/rate-limiting). The newsletter's [Rate Limiting Algorithms Explained with Code](https://blog.algomaster.io/p/rate-limiting-algorithms-explained-with-code).
- **Jordan has no life** (YouTube): [7: Design a Rate Limiter](https://www.youtube.com/watch?v=VzW41m4USGs).
- **Free:** Stripe's [Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters). Cloudflare's [How we built rate limiting capable of scaling to millions of domains](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/), on the sliding-window counter. Redis's [Scripting with Lua](https://redis.io/docs/latest/develop/programmability/eval-intro/).

**Go deeper:**

- **DDIA** chapter 8, "Relying on Synchronized Clocks", page 291-295.
- **AlgoMaster** System Design Interviews: [Design Distributed Rate Limiter](https://algomaster.io/learn/system-design-interviews/design-rate-limiter).
- **Free:** *Site Reliability Engineering*, chapter 21, [Handling Overload](https://sre.google/sre-book/handling-overload/): its sections "Per-Customer Limits" and "Client-Side Throttling". The IETF draft [RateLimit header fields for HTTP](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/). Express's [Express behind proxies](https://expressjs.com/en/guide/behind-proxies/). nginx's [ngx\_http\_limit\_req\_module](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html). Envoy's [Global rate limiting](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting). Brandur Leach's [Rate Limiting, Cells, and GCRA](https://brandur.org/rate-limiting). Redis's [Build 5 Rate Limiters with Redis](https://redis.io/tutorials/howtos/ratelimiting/). OWASP's [Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html). AWS's [Fairness in multi-tenant systems](https://builder.aws.com/content/3Eupj3d2bo4fEvlzYbICMZNhQ3B/fairness-in-multi-tenant-systems).

## Lab

You'll write the two scripts and the middleware, wire them into the app, and watch three copies share one limit. From the repo root:

```bash
cp -R starters/ch27/. notes-app/
```

The copy adds these files and replaces none:

- `rate-limit.mjs`: the token bucket and sliding-window scripts and the `rateLimit` middleware, which you write; the fixed-window script, `createLimiter`, `slidingRetryMs`, and `loginKey` and `addressBlock` for the sign-in key, which are complete
- `compose.ratelimit.yaml`, which turns the limits on in Chapter 13's stack, complete
- `test/ch27.test.mjs`, 11 tests. They use Redis and Postgres, as Chapters 8 and 26 did, and a fake clock, so nothing waits for real time

All 120 earlier tests still pass. Of the 11 new ones, 10 fail; the one that passes checks that an app without the option limits nothing.

### Step 1: the token bucket

In Chapter 9 you only read a Lua script; now you write two. This one, the fixed window, is complete in `rate-limit.mjs`, and shows most of what you need:

```js
export const FIXED_WINDOW = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current + tonumber(ARGV[3]) > tonumber(ARGV[1]) then return { 0, current } end
current = redis.call('INCRBY', KEYS[1], ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return { 1, current }
`;
```

A script gets two lists with each call: `KEYS`, the names of the keys it uses, and `ARGV`, its other arguments. `redis.call` runs one Redis command and returns its answer. The rest is close to JavaScript:

| Lua | JavaScript |
| --- | --- |
| `local n = 3` | `let n = 3` |
| `if n > 2 then ... else ... end` | `if (n > 2) { ... } else { ... }` |
| `list[1]` | `list[0]`: Lua counts from 1 |
| `a or b` | `a ?? b`: only `nil` and `false` count as missing, and `0` doesn't |
| `tonumber('3')` | `Number('3')`: arguments and stored values arrive as text |
| `math.min(a, b)`, `math.floor(x)` | `Math.min(a, b)`, `Math.floor(x)` |
| `-- a comment` | `// a comment` |

Three commands are new. `INCRBY` is `INCR` by any amount, and `PEXPIRE` is `EXPIRE` in milliseconds. `HMGET` reads several fields of a hash, Chapter 9's small map of fields to values, in one call.

Redis cuts the decimals off any number a script returns, so 2.75 tokens would arrive as 2. That's why the script below returns thousandths of a token.

Write the token bucket's script, in `rate-limit.mjs`:

```js
// Token bucket. A bucket holds up to `capacity` tokens and gains `refill` tokens a second; each
// request takes `cost` tokens, or is refused if there aren't enough. Allows bursts up to capacity.
// KEYS[1]: the bucket's hash. ARGV: capacity, refill (tokens a second), now (ms), cost.
// Returns { allowed (1 or 0), the tokens left, in thousandths of a token }.
export const TOKEN_BUCKET = `
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
-- TODO (Chapter 27):
-- 1. Read the bucket: HMGET KEYS[1] tokens ts. A missing bucket is full (capacity tokens, ts = now).
-- 2. If now is after ts, add (now - ts) * refill / 1000 tokens, at most up to capacity, and set ts
--    to now. If now is not after ts (this app copy's clock is behind), add nothing and keep ts.
-- 3. If there are at least cost tokens, take them: the request is allowed.
-- 4. Save tokens and ts (HSET; tostring both), and PEXPIRE the key for the time an empty bucket
--    takes to fill, plus a second: after that, a missing bucket and a full one are the same.
-- 5. Return { allowed (1 or 0), math.floor(tokens * 1000) }.
return { 1, 0 }
`;
```

`createLimiter` runs it with `redis.eval`, and turns its answer into `allowed`, `remaining`, and the times the middleware needs:

```js
    if (algorithm === 'token-bucket') {
      const [allowed, milli] = await redis.eval(TOKEN_BUCKET, { keys: [base(key)], arguments: [String(limit), String(refillPerSecond), String(t), String(cost)] });
      const tokens = milli / 1000;
      const msFor = (n) => Math.ceil((n * 1000) / refillPerSecond); // how long the bucket takes to gain n tokens
      return {
        allowed: allowed === 1,
        limit,
        remaining: Math.floor(tokens),
        retryAfterMs: allowed === 1 ? 0 : msFor(cost - tokens),
        resetMs: msFor(limit - tokens),
        windowMs: msFor(limit),
      };
    }
```

```bash
node --test --test-name-pattern="token bucket|clock runs behind|three app copies" test/ch27.test.mjs
```

The test about three app copies fails until Step 2, because it checks both scripts.

<details><summary>Hint 1: a missing bucket</summary>

`HMGET` returns `false` in Lua for each field that doesn't exist. `tonumber(false)` is `nil`, so `tonumber(state[1]) or capacity` gives a new client a full bucket, and `tonumber(state[2]) or now` gives it the current time.

</details>

<details><summary>Hint 2: why the expiry</summary>

Without an expiry, every client that ever made a request keeps a key forever. A bucket left alone refills completely in `capacity / refill` seconds, and after that a deleted bucket and a full one are the same, so the key can go. The extra second is a margin for app copies whose clocks run up to a second behind: by the time the key goes, the bucket is full by their clocks too.

</details>

### Step 2: the sliding-window counter

Write the sliding-window script:

```js
// Sliding-window counter. It keeps one count per fixed window, and estimates the last windowMs
// as this window's count plus the previous window's count, weighted by how much of the previous
// window still falls in the last windowMs.
// KEYS[1]: this window's counter. KEYS[2]: the previous window's. ARGV: limit, windowMs, elapsed
// (ms since this window began), cost. Returns { allowed (1 or 0), this window's count, the
// previous window's count }, the first one after this request's cost when it was allowed.
export const SLIDING_WINDOW = `
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local elapsed = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
-- TODO (Chapter 27):
-- 1. Read both counts (GET KEYS[1] and GET KEYS[2]; a missing count is 0).
-- 2. The estimate for the last window is previous * (window - elapsed) / window + current.
--    If the estimate plus cost is over limit, refuse: return { 0, current, previous }.
-- 3. Otherwise add cost to this window's count (INCRBY), and PEXPIRE it for two windows: it is
--    "previous" all through the next one.
-- 4. Return { 1, the new current, previous }.
return { 1, 0, 0 }
`;
```

`createLimiter` works out which window `now` falls in and how far into it, and passes this window's key and the previous one's:

```js
    const index = Math.floor(t / windowMs);
    const elapsed = t - index * windowMs;
```

```bash
node --test --test-name-pattern="sliding|fixed window|three app copies|expires" test/ch27.test.mjs
```

<details><summary>Hint 1: why two windows of expiry</summary>

A window's count is "this window" while it runs, and "the previous window" all through the next one. `PEXPIRE` runs on every request that's counted, so with an expiry of one window, the count would go one window after its last request. By then, all its requests are more than a window old, so the limit would still hold. But the count would drop to 0 at once instead of shrinking, and a client could get in before the `Retry-After` it was told.

</details>

### Step 3: the middleware

Write `rateLimit`:

```js
// Express middleware for one limiter. key(req) picks what the limit applies to. Every response it
// lets through or refuses carries the RateLimit-Policy and RateLimit headers (IETF draft 12); a
// refusal is a 429 with Retry-After, in whole seconds. If Redis can't be reached, or doesn't answer
// within timeoutMs, it lets the request through and logs (failOpen, the default), or refuses with
// 503 when failOpen is false.
export function rateLimit({ limiter, key, policy = limiter.name, failOpen = true, timeoutMs = 100, log = console.warn }) {
  return async (req, res, next) => {
    // TODO (Chapter 27):
    // 1. Call limiter.take(key(req)), but wait at most timeoutMs for it: race it against a timer that
    //    rejects with new Error(`no answer in ${timeoutMs} ms`), and clear the timer afterwards. If
    //    it throws or times out (Redis can't be reached, or doesn't answer), log
    //    `rate limiter ${policy} unavailable, letting the request through: ${err.message}` and call
    //    next() when failOpen; otherwise log `... refusing it: ...` and answer 503, with Retry-After: 1
    //    and { error: { code: 'unavailable', message: 'Try again in a moment.' } }.
    // 2. On every answer, set RateLimit-Policy to `${policy};q=${limit};w=${windowMs in whole seconds,
    //    rounded up}`. Times in these headers are whole seconds, rounded up.
    // 3. If the request is allowed, set RateLimit to `${policy};a=${remaining};w=${resetMs in seconds}`
    //    and call next(). If not, take seconds = retryAfterMs in seconds, set RateLimit to
    //    `${policy};a=0;w=${seconds}` and Retry-After to seconds, and answer 429 with
    //    { error: { code: 'rate_limited', message: `Too many requests: try again in ${seconds} s` } }.
    next();
  };
}
```

```bash
node --test --test-name-pattern="middleware|Redis is down" test/ch27.test.mjs
```

### Step 4: the app

Add the option to `createApp` in `app.mjs`. Change its first line:

```js
export function createApp({ store, auth, log = console.log, allowedOrigins = [], queue = null, idempotency = null, telemetry = null, rateLimit = null }) {
```

Run the sign-in limit before `auth.router`, so a refused attempt never reaches the password check, and the per-user limit right after each `requireUser`, where `req.user` is known:

```js
  if (rateLimit?.login) app.post('/auth/login', rateLimit.login); // Chapter 27: before the password check
  app.use(auth.router);
  app.use('/notes', auth.requireUser);
  if (rateLimit?.requests) app.use('/notes', rateLimit.requests); // Chapter 27: per user, after sign-in
```

```js
  app.use(['/imports', '/jobs'], auth.requireUser);
  if (rateLimit?.requests) app.use(['/imports', '/jobs'], rateLimit.requests);
```

`/health` stays unlimited, so a load balancer never takes a throttled copy for a dead one. Now every test passes:

```bash
node --test test/ch27.test.mjs
npm test
```

### Step 5: the server

In `server.mjs`, import the limiter, and build the limits when Redis is configured and `RATE_LIMITS=true`. They're off by default, because the load tests would hit them: Chapter 12's run at 600 requests a second averages about 13 a second for each of its 50 users, and Chapter 28's spike about 32, where the limit allows 10:

```js
import { createLimiter, loginKey, rateLimit } from './rate-limit.mjs';
```

```js
// Chapter 27: rate limits, shared by every copy of the app through Redis. Off unless RATE_LIMITS=true.
let limits = null;
if (redis && process.env.RATE_LIMITS === 'true') {
  const log = (message) => logger.warn(message);
  limits = {
    // 5 sign-in attempts per email and address in 15 minutes, keyed by loginKey: the email as sign-in
    // reads it, cut to 254 characters, and the address, an IPv6 one by its /64 block.
    login: rateLimit({
      limiter: createLimiter({ redis, name: 'login', algorithm: 'sliding-window', limit: 5, windowMs: 15 * 60_000 }),
      key: loginKey, log,
    }),
    // Each signed-in user: bursts of up to 20 requests, 10 a second after that.
    requests: rateLimit({ limiter: createLimiter({ redis, name: 'api', algorithm: 'token-bucket', limit: 20, refillPerSecond: 10 }), key: (req) => req.user.id, log }),
  };
}
```

Then build the app before `startServer`, pass it the limits, and trust the proxies that `TRUST_PROXY` names:

```js
const app = createApp({
  store, auth, allowedOrigins: [config.publicUrl], queue, idempotency: createIdempotency({ pool }),
  log: (message) => logger.warn(message), telemetry: { tracer: otel.tracer, meter: otel.meter, logger }, rateLimit: limits,
});
// Chapter 27: behind nginx (Chapter 13), TRUST_PROXY=1 makes req.ip the address nginx saw, from X-Forwarded-For.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

startServer({
  app,
```

Start it, with Redis running, sign up, and send 25 requests as fast as `curl` can:

```bash
RATE_LIMITS=true SECURE_COOKIES=false DATABASE_URL=postgres://localhost/notes_dev REDIS_URL=redis://localhost:6379 node server.mjs
```

```bash
curl -s -c jar -H 'content-type: application/json' -d '{"email":"ada@example.com","password":"correct horse battery staple"}' localhost:8080/auth/signup
for i in $(seq 1 25); do curl -s -b jar -o /dev/null -w '%{http_code} ' localhost:8080/notes; done; echo
curl -s -b jar -D - -o /dev/null localhost:8080/notes | grep -i -E '^(HTTP|ratelimit|retry)'
```

In the reference's run, 21 answered 200 and the last 4 answered 429: the bucket's 20, plus a token that refilled during the loop. The 26th request showed:

```
HTTP/1.1 429 Too Many Requests
RateLimit-Policy: api;q=20;w=2
RateLimit: api;a=0;w=1
Retry-After: 1
```

A second later, `RateLimit` showed `api;a=9;w=2`: about 10 tokens had come back, and the request took one. Now try 6 wrong passwords:

```bash
for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w '%{http_code} ' -H 'content-type: application/json' -d '{"email":"ADA@example.com","password":"wrong guess"}' localhost:8080/auth/login; done; echo
```

Five answer 401 and the sixth 429. Its `Retry-After` depends on where in the current 15-minute window the attempts fell. It's the lesson's 18 minutes when the window had just begun, and 3 minutes when it was about to end. In the reference's run it was 255 seconds.

### Step 6: three copies, and Redis down

Stop the server from Step 5, because the stack's nginx uses port 8080. Then run Chapter 13's stack with the limits on. Given two `-f` files, Compose merges them in order: the second adds to the first, and wins where both set the same value. Here the second, `compose.ratelimit.yaml`, adds `RATE_LIMITS` and `TRUST_PROXY=1` to the app's environment:

```bash
docker compose -f compose.yaml -f compose.ratelimit.yaml up -d --build
```

Sign up through port 8080 as in Step 5, then send 60 requests at once, so all three copies take from one bucket:

```bash
seq 60 | xargs -P 60 -I{} curl -s -b jar -o /dev/null -w '%{http_code}\n' localhost:8080/notes | sort | uniq -c
```

In three runs, the reference answered 21 or 22 with 200, and the rest with 429. If far more get through, your 60 requests took longer to send: 10 tokens come back each second. With a counter in each copy's memory, it would have allowed up to 60.

Last, stop Redis (`docker compose stop redis`) and send a request. It succeeds, and `docker compose logs app`, which prints the logs of all three copies, shows a WARNING line: `rate limiter api unavailable, letting the request through: The client is offline`. Start Redis again with `docker compose start redis`, and stop the stack with `docker compose down` when you're done.

## Break it

1. **Read, then write.** In `createLimiter`'s token-bucket branch, replace the script with `hmGet`, the same arithmetic in JavaScript, and `hSet`. The test `three app copies taking from one bucket at once never get more than its capacity` fails with `60 !== 10`, in 3 runs of 3: every call read a full bucket before any of them wrote it back.
2. **Forget the previous window.** In the sliding-window script, compare only `current + cost` with the limit. Three tests fail. One of them is `a fixed window lets twice the limit through at its boundary; the sliding window does not`. It fails with `1 s into the new minute, the sliding window still weighs the last minute's 10 requests at 59/60, about 9.8, so none of the new ones fit` and `10 !== 0`. Your counter is now a fixed window, and let 20 requests through in 2 seconds.
3. **Limit after the password check.** In `app.mjs`, move the `rateLimit.login` line below `app.use(auth.router)`. `sign-in attempts are limited per email and IP address, even with the right password` fails with `the sixth attempt is refused before the password is checked` and `200 !== 429`: the router answers first, so the limiter never runs and a guesser gets unlimited tries.
4. **Trust the wrong proxies.** First, in `server.mjs`, replace the `TRUST_PROXY` line with `app.set('trust proxy', true)`, run the server alone, and send wrong passwords with a new `X-Forwarded-For: 198.51.100.N` header each time. In the reference's run, 9 attempts all answered 401 and none 429: each one came from a "new" address the client made up. Then run Chapter 13's stack with `RATE_LIMITS` but without `TRUST_PROXY` (delete its line from `compose.ratelimit.yaml`), send 5 wrong passwords for Ada from your machine, and sign in as Ada from inside one of the app's containers, which reaches nginx as another machine would:

   ```bash
   docker compose -f compose.yaml -f compose.ratelimit.yaml up -d
   for i in 1 2 3 4 5; do curl -s -o /dev/null -w '%{http_code} ' -H 'content-type: application/json' -d '{"email":"ada@example.com","password":"wrong guess"}' localhost:8080/auth/login; done; echo
   docker compose exec app node -e "fetch('http://nginx/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'ada@example.com', password: 'correct horse battery staple' }) }).then(async (r) => console.log(r.status, await r.text()))"
   ```

   The five attempts answer 401, and Ada's own sign-in answers `429 {"error":{"code":"rate_limited","message":"Too many requests: try again in 779 s"}}` in the reference's run: every client looks like nginx, so the attacker locked Ada out. Put the `TRUST_PROXY` line back and run the three commands again: the five attempts now count against your machine's address, and Ada's sign-in answers 200.

## Check

**1. With a limit of 10 a minute, why can a fixed window let 20 requests through in 2 seconds, and why doesn't the sliding-window counter?**

<details><summary>Answer</summary>

A fixed window counts each clock minute from zero. Ten requests at 0:59 fill one window, and ten at 1:01 fill the next, so all 20 pass. The sliding-window counter also counts the previous window's requests, weighted by how much of that window is still in the last minute: at 1:01, the 10 from 0:59 count as 10 × 59/60, about 9.8, so the next request would make 10.8 and is refused.

</details>

**2. Two app copies each read "1 token left" and both allow a request. What is this problem called, and how do you prevent it in Redis?**

<details><summary>Answer</summary>

It's a lost update: two read-modify-write cycles ran at once, and one overwrote the other. In Redis, make the whole check atomic. A Lua script runs start to finish with nothing in between, in one round trip. `WATCH` with `MULTI` and `EXEC` also works, by aborting a transaction whose key changed and retrying, but under contention many attempts abort. A fixed window avoids it with `INCR`, which is atomic by itself.

</details>

**3. When should a rate limiter fail open, and when closed?**

<details><summary>Answer</summary>

Fail open when an outage of the limiter shouldn't become an outage of the app, which is most API traffic: the risk is a while without limits. Fail closed when allowing an unlimited number of requests costs more than refusing them all for a while, such as sending SMS codes that cost money each, or an endpoint that attackers target and that can wait, such as one that sends password-reset emails. Sign-in can't wait, so the lab lets it fail open, and relies on the slow password hash while Redis is down. Either way, log it and alert on it.

</details>

**4. Why does the lab key sign-in attempts on email and address, rather than on only one of them?**

<details><summary>Answer</summary>

By email alone, an attacker locks Ada out with 5 wrong guesses, wherever Ada signs in from. By address alone, everyone behind one shared address, such as a school or a mobile carrier, shares 5 tries, so one person's typos lock out the rest. Together, they limit guessing at each account from each address, and leave the owner, at another address, alone. What's left is one address trying a few passwords on each of many emails, which a second limit per address across emails catches, and an attacker with many addresses, which needs more, such as refusing passwords known from breaches.

</details>

**5. A token bucket of 20 refilling 10 a second, and a sliding window of 600 a minute, both average 10 a second. What can a client do with each that it can't with the other?**

<details><summary>Answer</summary>

With the window, a client that was quiet for a minute can send 600 requests in its first second, then nothing more until older ones leave the window. The bucket never allows more than 20 at once, then 10 a second, so it can't absorb that burst. But a client that has just used its 20 can go on sending 10 a second at once, and has 20 again after 2 quiet seconds, while the window's client waits out the rest of the minute. The window suits quotas stated per period; the bucket suits protecting a server from bursts.

</details>

## Hard problems

**1. A sliding log.** Add a third algorithm, `'sliding-log'`, as a Lua script on a sorted set: remove entries older than the window, count, and add the request with a member that's unique even when two requests share a millisecond. Done when it allows at most the limit in any window-long span on a fake clock, answers `Retry-After: 900` where the lab's sign-in test sees 1080, and your write-up compares the bytes a client at a limit of 1,000 an hour takes with the counter's two keys. Redis's `MEMORY USAGE` command reports the bytes one key takes.

**2. Count failures, and stop credential stuffing.** Change the sign-in limit so only failed attempts count: check before the password, and add to the count only when the password is wrong. Then add a second limit on the same route, per address across all emails, such as 100 failures an hour. Done when tests show 6 successful sign-ins in a row all succeed, the sixth wrong password gets a 429, and one address trying 101 different emails gets a 429.

<details><summary>Answer</summary>

Checking and counting are now two steps, so a burst of parallel attempts can all pass the check before any of them is counted, and an attacker who sends 50 guesses at once gets 50. One fix is to reserve: count the attempt before the password check, as the lab does, and take it back off the count when the password is right. That keeps the check atomic and still doesn't punish the owner for signing in. The per-address limit catches an attacker who spreads guesses over many emails, which the per-email limit never sees.

</details>

**3. A separate limiter service.** Build a small HTTP service with `POST /take`, taking `{ name, key }` and answering what `take` returns, and a `remoteLimiter({ url, timeoutMs })` with the same `take`, so the `rateLimit` middleware works with either. Done when `createApp`'s per-user test passes with the remote limiter, your write-up has a table of `take`'s median and p99 over 10,000 calls, local and remote, and the service being down fails open within `timeoutMs`. Then work through AlgoMaster's [Design Distributed Rate Limiter](https://algomaster.io/learn/system-design-interviews/design-rate-limiter), and note where your service and its design differ.

**4. A limit at the edge.** In a copy of Chapter 13's `deploy/nginx.conf`, limit `/auth/` to 10 requests a minute per address with `limit_req_zone` and `limit_req`, with a burst of 5, `nodelay` and `limit_req_status 429`. `limit_req_zone` says what to count by, the rate, and which piece of memory holds the counts; `limit_req` turns that limit on for a path. Done when `curl` shows nginx's 429 without any request reaching the app's log, and your write-up explains why two nginx copies would each allow the limit, and what address nginx would count if another proxy stood in front of it.

<details><summary>Answer</summary>

Each nginx keeps its counts in its own shared memory zone, shared by its worker processes but not with another nginx, so two copies each allow the whole limit, as two app copies with counters in memory would. Behind another proxy, the client address nginx sees is that proxy's, so every client would share one limit. nginx's realip module (`set_real_ip_from` and `real_ip_header X-Forwarded-For`) replaces it with the address the proxy reports: the same question of whom to trust as Express's `trust proxy`.

</details>

**5. GCRA.** Rewrite the token bucket as GCRA, which stores one number per client: the theoretical arrival time, the earliest moment the next request would be on schedule. A request is allowed if that time is no more than the burst's length ahead of now. Done when every lab test passes with your script in place of `TOKEN_BUCKET` except two, the clock test and the expiry test, and your write-up explains why one timestamp holds the same information as the tokens and the time, and why each of those two tests fails.

<details><summary>Hint 1: the one number</summary>

With a refill of r a second, a request of cost c "costs" c/r seconds. Keep `tat`, initially now. A request is allowed if `max(tat, now) - now <= (capacity - c) / r`, and then `tat = max(tat, now) + c/r`. The tokens left are `capacity - max(0, tat - now) × r`, rounded down. Times in milliseconds since 1970 are about 1.8 × 10^12, so adding a fraction of a millisecond to one rounds it. Save `tat` with `string.format('%.17g', tat)`, because `tostring` keeps only 14 digits, and take a thousandth of a millisecond off `tat - now` before you compare it or count tokens from it.

</details>

<details><summary>Answer</summary>

The bucket's rule ties its two numbers together: a bucket with n tokens at time t is full again at t + (capacity - n) / r, and GCRA stores that one moment. From it and the time now, the tokens left are worked out, so nothing is lost. The clock test fails because GCRA measures everything from the caller's clock. A copy whose clock runs 3 s behind sees the stored time 3 s further ahead of its now, so it reports 0 tokens left where the test expects 3, though it still allows the request. The expiry test fails if the key expires when it stops mattering, at the stored time: one request at 10 a second sets it 100 ms ahead, and the test expects the bucket to last the 2 seconds it takes to fill, plus a second.

</details>

## Write-up

In `notes/ch27.md`, write three things. First, the limits you'd set for the notes app, each with its key, algorithm and numbers, and why. Second, a table of the six ways to count, in your own words, with one example of each from apps you use. Third, what your Step 6 run showed, and what would change with a counter in each copy's memory.

## At work

For a service you know:

1. Find where it limits requests: at the edge, in a gateway, in the app, or nowhere. Note what each limit is keyed on, which algorithm it uses, and whether it fails open or closed.
2. Find one client of an API with limits, and check that it honors `Retry-After` and backs off on 429, rather than retrying at once.
3. Check what a refused request looks like to a user: the status, the message, and whether the client shows anything useful.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, such as a sign-in with no limit, report it through your team's usual channel, never in this public repo.
