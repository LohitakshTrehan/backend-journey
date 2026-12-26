# 38 · Reliability and operations: timeouts, breakers, SLOs and postmortems

A reliable service still fails, but a slow or broken dependency costs it little, its own alerts find the problem before users report it, and every outage leaves it stronger. Over three weeks you'll build the patterns that contain a failure, write the notes app's SLO with burn-rate alerts, then break the app on purpose and write the postmortem.

## You already know this

The frontend has the same problems, on a smaller scale:

| On the frontend | In a service |
| --- | --- |
| `fetch(url, { signal: AbortSignal.timeout(5000) })` | A timeout on every call to a dependency |
| A "Try again" button that waits longer each time | Retries with backoff, and a budget so they can't multiply the load |
| A React error boundary, so one broken widget doesn't blank the page | A bulkhead: one dependency's trouble stays in its own pool |
| A service worker serving the cached page while offline | A fallback: degrade instead of failing |
| A performance budget in Lighthouse | An error budget: how much failure the month can afford |
| An error-tracking alert when errors spike | A burn-rate alert on the SLO |
| A retro after a bad release | A blameless postmortem |

## How one dependency takes down a service

A dependency that's slow does more damage than one that's down. A Redis whose process crashed, on a machine that's still up, refuses each connection at once, and the caller moves on. A machine that's gone, or a network that drops packets, sends no answer at all, which looks like slow until a timeout gives up (Chapter 22). A Redis that answers in 5 seconds instead of 5 ms holds every caller for 5 seconds. Chapter 25's `inFlight` gives the cost: requests in flight are the arrival rate times the time each one takes. At 40 requests a second, 5 ms means 0.2 requests in flight; 5 seconds means 200. The connection pool, the memory and the open sockets fill, and requests that never needed Redis wait behind them.

Retries make it worse. Each retry is another request to a dependency that's already struggling, so the load rises just as capacity falls. If every layer of a three-layer stack tries each call up to four times, one user request can become 4 × 4 × 4 = 64 calls at the bottom, as the SRE book's chapter on cascading failures works out. Failures that spread like this, one fault setting off the next, are *cascading failures* (Ref: DDIA: chapter 1 page 9).

Four patterns contain them, and each answers one question:

| Pattern | The question it answers | In the lab |
| --- | --- | --- |
| Timeout | How long will I wait? | `withTimeout` |
| Retry budget | How many extra calls may retries add? | `createRetryBudget` |
| Circuit breaker | Should I call at all right now? | `createCircuitBreaker` |
| Bulkhead | How many calls may wait on this one dependency? | `createBulkhead` |

## Timeouts

Every call over a network needs a timeout, because the network can't tell you whether an answer is coming. A request that got no answer may have been lost, may be queued, or may have been processed with the answer lost (Ref: DDIA: chapter 8 page 278-279). No timeout is right for every case (Ref: DDIA: chapter 8 page 281): too long, and callers pile up; too short, and you give up on calls that would have succeeded, and retry them, adding load.

A good start is the dependency's own latency, measured over a long period. A short timeout notices a failure sooner, and a long one gives up on fewer calls that were only slow (Ref: DDIA: chapter 8 page 284). So pick a percentile you can afford to give up on, such as the 99.9th, and wait somewhat longer than that. Chapter 8's cache waits 50 ms for Redis, which normally answers in under 1 ms. Three ways to set timeouts:

**A fixed timeout per call.** Example: the cache's 50 ms for every Redis command.

- Pros: simple, and easy to reason about.
- Cons: blind to the caller's own deadline: a request with 20 ms left still waits 50 for Redis.

**A deadline that travels with the request.** Example: a request arrives with 2 seconds to live. It spends 300 ms, then calls the next service with 1.7 seconds left. gRPC sends the caller's deadline with each call that has one (by default, a call has none), and a server that hands its incoming context to its own calls passes the deadline on.

- Pros: no work continues after the user has given up.
- Cons: every service must pass it on, in a form the next one reads the same way. A time of day fails when two machines' clocks disagree (Chapter 22), so gRPC sends the time that's left, such as 1.7 seconds.

**An adaptive timeout,** from latency you measured. Example: TCP resends a packet that isn't acknowledged in time (Chapter 2), and sets that time from the round trips it has seen (Ref: DDIA: chapter 8 page 284).

- Pros: follows the dependency as it changes.
- Cons: a dependency that slows down gradually teaches it to wait longer and longer.

A timeout frees the caller, not the work. When `withTimeout` gives up, the query or HTTP request it started may still be running, and holding a connection. Pass the timeout's `AbortSignal` on to anything that accepts one, such as `fetch`, so the work stops too.

A database driver has timeouts of its own, and each covers a different wait. node-postgres has three that matter for a hang:

**A connection timeout** (`connectionTimeoutMillis`). Example: give up when a new connection hasn't finished signing in within a second, or no pooled connection comes free within a second.

- Pros: catches a database that accepts connections and never answers, and a pool whose connections are all stuck.
- Cons: does nothing for a query on a connection that's already open.

**A query timeout on the client** (`query_timeout`). Example: give up on any query with no answer after a second.

- Pros: works whatever the other side does, even when not one byte comes back.
- Cons: Postgres doesn't know. The query may still run, or run once the hang ends, so the connection's state is unknown afterward: close it, never lend it out again.

**A statement timeout on the server** (`statement_timeout`). Example: Postgres cancels any statement that runs longer than a second, with error 57014.

- Pros: Postgres stops the work and lets go of its locks.
- Cons: it needs Postgres to answer. A database that hangs, or a network that drops its replies, never delivers the cancellation.

Look at which side runs each timer, then imagine that no more bytes come back from Postgres.

![If no answer can come back, only the app's own timers end its wait](../images/ch38-three-timers.png)

For a hang, the first two are the ones that work, and Step 10 uses both. Hard problem 3 adds the third, for a query that's slow rather than unanswered. node-postgres passes two more of Postgres's own settings. `lock_timeout` cancels a wait for a lock, and Hard problem 3 weighs it against `statement_timeout`. `idle_in_transaction_session_timeout` ends a session left idle inside an open transaction, such as one whose code never sent `COMMIT`. Postgres enforces both, so neither ends the app's wait when Postgres's answers don't arrive.

## Retries, and a budget for them

Retry only what can succeed the second time and is safe to repeat: a timeout or a 503, not a 400; a `GET`, or a `POST` with Chapter 10's idempotency key. Spread retries with Chapter 28's jittered backoff, so clients don't all return at once. Then cap them, three ways:

**A cap per request.** Example: the SRE book's three attempts per request.

- Pros: simple, and bounds the damage of one request.
- Cons: when everything fails, load still multiplies by the number of attempts, at every layer.

**A budget per client, as a ratio.** Example: the SRE book's rule that retries stay below 10% of a client's requests, or the default of Finagle, Twitter's open-source library for calls between services: about 20%, plus 10 retries a second. The lab's `createRetryBudget` counts first attempts over a sliding window, allows retries up to `ratio` of them plus a floor of `minPerSecond`, and refuses the rest.

- Pros: when a dependency fails completely, retries add about 10% to its load, plus the floor, not the 200% that two retries per request would; when it fails now and then, every failure can still be retried.
- Cons: the window and the counts are more state to keep, and a quiet client needs the floor.

**A token bucket for retries.** Example: gRPC's retry throttling. Each failure takes a token and each success adds a fraction of one, and retries stop while half the tokens or fewer remain. With 10 tokens and a tenth back per success, the settings in gRPC's design document, 5 failures in a row stop the retries. From then on, each new failure takes ten successes to make up for.

- Pros: one number of state, and it recovers as successes return.
- Cons: harder to reason about as a share of traffic.

## Circuit breakers

A breaker stops calling a dependency that's failing, so callers stop waiting on it and it gets a chance to recover. Chapter 8's Hard problem 3 sketched one for the cache; this chapter builds it fully.

It has three states. **Closed**, it lets calls through and records how they ended over the last `windowMs`. Once at least `minimumCalls` are recorded and `failureRate` of them failed, it **opens**: every call is refused at once, without touching the dependency. After `openMs` it's **half-open**: one call goes through as a probe while the rest are still refused. If the probe succeeds the breaker closes, and if it fails it opens again. The breaker waits for its probe, so the call needs a timeout inside it: a probe that never ended would leave the breaker refusing every call for good.

Below, Redis answered five calls, then five timed out, and the breaker opened. Press **Wait 5 seconds** and **Send 5 calls**, and count how many reach Redis. Then do it again with **Redis answers**.

![Open, the breaker refuses at once, and Redis gets a rest](../images/ch38-breaker.png)

*[Click here to play with this interaction](../assets/ch38-breaker/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4ee41be3-0648).*

Three ways to decide when to open:

**A count of failures in a window.** Example: Chapter 8's sketch, 5 errors within 10 seconds.

- Pros: the simplest state.
- Cons: under heavy traffic, 5 failures is a tiny share; under light traffic, with one failing call every 3 seconds, it never sees 5, so it never opens.

**A failure rate over a count of calls.** Example: half of the last 20 calls.

- Pros: adapts to traffic.
- Cons: under light traffic, the last 20 calls may be from an hour ago.

**A failure rate over a time window,** the lab's. Example: half of the calls in the last 10 seconds, if there were at least 10.

- Pros: reflects only recent behavior, and `minimumCalls` keeps one failure from tripping it at night.
- Cons: two settings to tune instead of one. Under light traffic it may never open either: with one failing call every 2 seconds, 10 seconds never hold 10 calls, however long the outage lasts.

What counts as a failure matters as much. A timeout or a 503 says the dependency is in trouble; a 404 says it works and the thing isn't there. So `isFailure` decides, and an error it rejects counts as a success: the dependency answered. A call that started before the breaker last changed state measured the old state, so the lab's breaker ignores it when it ends. So does a call whose caller gave up: `call(fn, { signal })` ignores a call whose signal aborted, since a client that hung up says nothing about the dependency.

A breaker needs a fallback: what does a refused call do instead? The lab's cache treats a refusal as a miss and reads Postgres, which is the right fallback for a cache. Only its reads and writes go through the breaker: the delete that invalidates a changed note is always sent, since a skipped one would serve the old note for minutes after Redis recovers. A recommendation service might return a default list, and a payment can only fail. Each copy of the app has its own breaker, so copies open and close at slightly different times. That's usually fine, and it's simpler than sharing state through the very systems that might be failing.

## Bulkheads

Ships are split into watertight compartments, so one hole floods one compartment. A bulkhead in software gives each dependency its own limited pool of connections or concurrent calls, so a slow one fills its own pool and leaves the rest free. Chapter 28's concurrency limit is a bulkhead for incoming requests; the lab's `createBulkhead` limits outgoing calls, with a short queue. Two kinds:

**A semaphore, the lab's.** Example: at most 10 calls to the thumbnail service at once, 20 waiting, and the rest refused.

- Pros: costs nothing, and works in one Node process.
- Cons: a call stuck forever holds its slot forever. A timeout frees the caller, not the slot: the dependency is still working on that call unless `fn` stops when its signal aborts, so make it stop. And a call in the queue waits for as long as the calls ahead of it run, so its wait needs a limit too. The lab's `run` takes a signal: a call whose signal aborts while it waits leaves the queue.

**Separate pools of workers, or separate processes.** Example: Chapter 36's thumbnail worker runs in its own process, so a huge image can't take memory from the web server.

- Pros: real isolation of memory and CPU.
- Cons: more processes to run, and capacity that sits idle in one pool while another is full.

The lab's `resilient` puts the patterns together in an order that makes each one useful. The retry loop, with its budget, is outside. A refusal from a full bulkhead or an open breaker is never retried, since retrying would only add load. Inside it, the bulkhead comes before the breaker, so waiting for a slot doesn't count as a failure of the dependency. The timeout applies to each attempt. A call waits for its slot at most that long too, and then fails with `bulkhead_full`. The caller's signal goes to the bulkhead, so a caller who hangs up leaves the queue at once, and to the breaker. An attempt keeps its bulkhead slot until `fn` itself settles, so a `fn` that ignores its signal still counts against the limit.

Follow the red arrows, and see which one can lead back in. Errors that the work itself returns aren't drawn: one marked retryable takes the timeout's way back, and any other goes out.

![A refusal goes straight out, and a timeout may be tried again](../images/ch38-nested-patterns.png)

The game day measured the breaker on the notes app's cache. With Redis made 300 ms slow, every read waited out the cache's 50 ms timeout twice, once to get and once to set, and the median read went from 3 ms to 104 ms. With the breaker in front of Redis, the median stayed at 3 to 4 ms. In each 10-second report after the breaker opened, the 99th percentile was 53 to 54 ms: each of the three copies sent one probe every 5 seconds, and each probe waited out its 50 ms timeout. That's about 6 slow reads among a report's 400, or 1.5%, so the slowest 1% are all probes. A run the day before, on a busier machine, gave 7 ms, 109 ms and 57 to 60 ms: the numbers move with the machine, and the shape doesn't.

## SLIs, SLOs and error budgets

Chapter 25 promised an SLO for the notes app. Three terms first:

- A **service level indicator** (SLI) is a measurement of how users are served, best written as a ratio of good events to all events. Example: the proportion of requests answered without a 5xx.
- A **service level objective** (SLO) is a target for an SLI over a period. Example: 99.9% over a rolling 30 days (Ref: DDIA: chapter 1 page 15).
- The **error budget** is what the objective leaves over: 0.1% of requests may fail. At Chapter 25's 220 million requests a day (10 million daily users, each reading 20 times and writing twice), that's 6.6 million failed requests in 30 days. As time, 30 days are 43,200 minutes, so 0.1% is 43.2 minutes: 43 minutes and 12 seconds of a total outage.

The budget turns reliability into a number both sides of an argument can use. While budget remains, the team ships features and takes risks, such as a database migration. When it's spent, releases stop except for fixes, until it recovers. 100% is the wrong target. The SRE book notes that each step closer to it can cost up to 100 times more than the step before, and that a user on a phone that works 99% of the time can't tell 99.99% from 99.999%.

The notes app's SLO lives in `slo/notes-app.md`: availability at 99.9%, and 99% of `GET /notes/:id` within 250 ms, chosen because 250 ms is a bucket boundary of Chapter 11's histogram. A histogram counts how many requests took at most each boundary's time, so only a limit on a boundary can be counted exactly. Two ways to count:

**Count requests,** the lab's. Example: 99.9% of requests in 30 days get no 5xx.

- Pros: a busy hour counts for more than a quiet one, as it does for users.
- Cons: a short outage at night costs little budget, though some users still saw it.

**Count good time windows.** Example: Chapter 25's "p99 under 200 ms in 99.9% of the 5-minute windows each month".

- Pros: easy to explain as time, and every window counts the same.
- Cons: a window just over the threshold counts as fully bad, and the result depends on the window's length.

Where you measure matters too. The app's own metrics, the lab's choice, miss requests that never reached the app, such as nginx being down. A load balancer's logs catch those, and a *prober* catches DNS and network failures as well: a small program, outside the app, that sends it a request every few seconds and records whether it worked (Hard problem 4). The app's metrics count every request but health checks, static files included. Those keep loading while the API fails, so they thin out the error rate a little. The metrics also count a request the client gave up on as good: it got no status, and most such requests come from people who navigated away, which is no failure of the app. So a Postgres that hangs, the kind of slow dependency this chapter began with, makes no 5xx at all, and the page never fires (Step 10 measures it). The latency SLI (Hard problem 2) misses that hang too: each request is stuck in its sign-in check, which looks up the session in Postgres before Express picks the route, so it carries no `http.route` label. What turns a hang into errors the SLO counts is the app's own deadline on Postgres, this chapter's first pattern; a prober from outside sees it too.

A health check is the app measuring itself, and it has a choice of its own. **A shallow check,** the notes app's: `/health` answers as long as the process serves HTTP, and asks no dependency. Example: Chapter 13's Compose health check, which marks a copy unhealthy when it stops answering.

- Pros: a copy fails it only for trouble of its own, which a restart can fix.
- Cons: it says nothing about whether requests succeed.

**A deep check** also asks the dependencies. Example: a `/health` that runs `SELECT 1`, and answers 503 while Postgres doesn't.

- Pros: a copy that lost its own connections leaves the load balancer's rotation.
- Cons: when the database every copy shares hangs, every copy fails its check at once. A load balancer that drops them all answers every request with its own error, even ones a cache could serve. An orchestrator that restarts them all fixes nothing in Postgres, and sends it a burst of new connections when it returns.

So `/health` stays shallow, and the SLO, which leaves `/health` out, and a prober watch the database instead.

## Alerting on the SLO

An alert asks a person to act, in one of two ways. A *page* interrupts whoever is *on call*, the engineer whose turn it is to respond, at any hour. A *ticket* goes into a queue and waits for working hours. An alert should page only when the SLO is at risk, and soon enough to save it. Four ways to write one, from Google's SRE workbook, the SRE book's free companion:

**Error rate above the SLO, over a short window.** Example: page when more than 0.1% of the last 10 minutes' requests failed.

- Pros: fast.
- Cons: pages on blips that cost almost no budget: failing 0.2% of requests for 10 minutes spends less than 0.05% of a 30-day budget.

**Burn rate over one window.** The burn rate is how fast errors spend the budget: the error rate divided by the rate the objective allows. A burn rate of 1 spends the whole budget in exactly 30 days, which is 720 hours. Example: page when the burn rate over the last hour is above 14.4, which spends 2% of the month's budget in that hour. The 2% is the choice, and 14.4 follows from it: an hour at a burn rate of 1 spends 1/720 of the budget, and 2% is 14.4 times as much.

- Pros: pages only on what matters to the budget.
- Cons: slow to stop: errors keep the hourly rate high until they leave the hour's window, up to an hour after they stop.

**Burn rate over two windows.** Example: page when the burn rate is above 14.4 over both the last hour and the last 5 minutes. The short window, a twelfth of the long one, makes the alert stop about 5 minutes after the errors do.

- Pros: pages on what matters, and stops soon after it's over.
- Cons: still misses a slow burn that never reaches 14.4.

Slide the **Outage** and watch the two grey bars: the page needs both at once. Then choose **1%**, and no **Outage** is long enough to page. That's the gap the next table fills.

![The hour decides when the page starts, and the last 5 minutes when it stops](../images/ch38-page-windows.png)

*[Click here to play with this interaction](../assets/ch38-page-windows/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4ee41be3-0648).*

**Several burn rates, each over two windows,** the workbook's recommendation and the lab's:

| Severity | Long window | Short window | Burn rate | Budget spent |
| --- | --- | --- | --- | --- |
| Page | 1 hour | 5 minutes | 14.4 | 2% |
| Page | 6 hours | 30 minutes | 6 | 5% |
| Ticket | 3 days | 6 hours | 1 | 10% |

- Pros: a full outage pages in about a minute; a slow leak opens a ticket in a day or two; neither pages for blips.
- Cons: five windows to compute, and the rules are hard to get right without tests.

The budget each row spends is its burn rate times its long window's share of the 720 hours: 6 × 6 / 720 is 5%, and 1 × 72 / 720 is 10%. For a full outage, the first row's limit is an hourly error rate of 14.4 × 0.1% = 1.44%. Every request fails, so the rate passes that after 1.44% of the hour's 60 minutes: 0.864 minutes, about 52 seconds. The lab names the three alerts `fast-burn`, `slow-burn` and `steady-burn`; in Prometheus, `NotesErrorBudgetBurn` joins the first two into one page, and `NotesErrorBudgetTicket` is the third. The lab's `createSloMonitor` computes these rates in code, tested on simulated time, and `deploy/slo-rules.yaml` writes the same rules for Prometheus. They're tested with promtool, Prometheus's command-line tool, whose `test rules` command runs rules on made-up metrics.

Prometheus reads rules from a YAML file of groups, and evaluates each group's rules in order, every evaluation interval. A *recording rule* (`record:`) runs a query and stores its result as a new series under the rule's name, such as `notes:http_errors:ratio_rate5m`, so alerts read a ready number instead of recomputing it. An *alerting rule* (`alert:`) runs its `expr`, and fires one alert for each series the query returns; a comparison such as `> 0.0144` keeps only the series above it. An alert also has `labels`, such as its severity, which decide who hears about it, and `annotations`, text for the person who reads it. PromQL's `and` keeps each series on its left that has a series with the same labels on its right, and `or` keeps the left side's series and adds those on the right whose labels the left doesn't have. Each ratio here is a `sum` with no labels left, so the two sides always match. promtool's tests write a counter's samples as `a+bxn`: start at `a`, then `n` more samples, each `b` higher. So `0+600x480` is 481 samples, from 0 up to 288,000, and `18000x120` is 121 samples of 18,000.

Prometheus itself only marks an alert as firing. In production, a second program, [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/), turns firing alerts into pages and tickets. In the lab nobody's phone rings: `gameday.mjs` asks Prometheus which alerts are firing, and prints them.

## Game days

A *game day* breaks part of the system on purpose, at a planned time, to learn how it fails and whether the alerts and the people respond. It starts with a hypothesis, such as "if Redis gets slow, reads stay fast because the breaker opens", a limit on the damage, and a way to stop at once. Three ways to break things:

**A fault-injecting proxy,** the lab's. Example: toxiproxy, Shopify's open-source proxy for testing failures. The app connects to it in place of Redis and Postgres, and it passes the bytes on. Calls to its HTTP API then add 300 ms to every Redis reply, or refuse every connection to Postgres. It calls a fault it adds to a connection, such as the delay, a *toxic*.

- Pros: precise and repeatable, and it needs no change to the app.
- Cons: only breaks the network paths you routed through it.

**Killing instances.** Example: Netflix's Chaos Monkey kills production processes at random, without warning, so the fault tolerance is exercised all the time (Ref: DDIA: chapter 1 page 7).

- Pros: tests the real system, all the time, so recovery has to be automatic.
- Cons: needs a mature system; started too early, it just causes outages.

**A rehearsal on paper.** Example: a tabletop exercise, where the team talks through "the primary database is gone: what do we do?"

- Pros: costs an hour and no risk, and finds missing access and missing *runbooks*, the written steps for handling a known problem. (Google's SRE books call them playbooks.)
- Cons: tests what people think happens, not what does.

The lab's second game day cut the app off from Postgres for 90 seconds. Every API request failed, quickly, at about 3 ms each, so nothing piled up. Prometheus fired the page 21 seconds after the cut, and 32 seconds in a run the day before. That's sooner than the 52 seconds above, because `gameday.mjs` sends only a minute of steady traffic first: the hour held little else, and the errors soon passed 1.44% of it. With steady traffic all hour, delays would add to the 52 seconds: the app's metrics arrive every 10 seconds, the new error counter needs two samples to compute a rate from, and the rule is evaluated every 15 seconds. The page went on firing for 30 minutes after recovery, held on by its 6-hour and 30-minute clause: it let go once the outage left its 30-minute window, as the promtool tests check. That clause held because this stack had seen only minutes of traffic, so its 6 hours contained little but the outage. After six hours of steady traffic, 90 seconds of failures are 0.42% of the window, under the clause's 0.6%. The page would then stop about 5 minutes after recovery, when the first clause lets go.

## Postmortems

After an incident, the team writes down what happened, why, and what will change. Google's SRE book makes it *blameless*: it describes what the system allowed, never who was at fault. People who fear blame hide what they did, and the causes stay. "The deploy script let a config with no database host through" leads to a check in the script; "an engineer forgot the host" leads to nothing but a more careful engineer, until the next one.

A postmortem has a summary, the impact in numbers, a timeline, root causes, the trigger, how it was detected and resolved, and action items, each with a type, an owner and a priority. It ends with lessons: what went well, what went wrong, and where you got lucky.

Some of those words are easy to mix up. The *trigger* is the event that set the outage off, and a *root cause* is what made it possible. In the example above, the deploy is the trigger, and the script that let the config through is a root cause. An outage is *mitigated* when users stop seeing it, and *resolved* when the system is back to normal, which can be hours later. An action item's type says what it's for: to prevent the next outage, to detect it sooner, or to mitigate it, so that it does less damage. The lab's `postmortems/check.mjs` checks the structure, that the timeline is in order and agrees with the stated time to detect and to mitigate, and the language. It can't check that the causes are right; a review by people who weren't there does that.

## What the lab builds

The lab adds to the notes app, from the end of Chapter 36, without changing any earlier file but the lines you add to `server.mjs`:

- `resilience.mjs`: `withTimeout`, `createRetryBudget`, `createCircuitBreaker` and `createBulkhead`, which you write, and `resilient`, which puts them together, complete.
- `guard-redis.mjs`: the cache's Redis calls behind a breaker, complete; you wire it in. Beside it, `guard-postgres.mjs`: the app's deadline on Postgres, `postgresTimeouts`, which you write and wire in behind `DB_TIMEOUT_MS`, and `ClosingClient`, complete.
- `slo.mjs`: `errorBudget`, `burnRate` and `createSloMonitor`, which you write; the alert table, complete.
- `deploy/slo-rules.yaml`: the SLI ratios, complete, and the two alerts, which you write; `deploy/slo-rules.test.yaml`, complete.
- `compose.gameday.yaml`, `deploy/toxiproxy.json`, `deploy/prometheus-gameday.yaml` and `gameday.mjs`: the game day, complete.
- `slo/notes-app.md`: the SLO itself; `postmortems/TEMPLATE.md` and `postmortems/check.mjs`, complete.

## Read alongside

**Core, this week:**

- **Google's SRE book**, free online: [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) and [Postmortem Culture: Learning from Failure](https://sre.google/sre-book/postmortem-culture/). Its workbook: [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/), where the burn-rate table comes from.
- **DDIA** chapter 1, "Reliability", page 6-10, and "Describing Performance", page 13-17, on percentiles and SLOs; chapter 8, "Unreliable Networks", page 277-287, on detecting faults and choosing timeouts.
- **AlgoMaster** System Design: [Availability](https://algomaster.io/learn/system-design/availability), [Reliability](https://algomaster.io/learn/system-design/reliability), [Circuit Breaker Pattern](https://algomaster.io/learn/system-design/circuit-breaker-pattern) and [Bulkhead Pattern](https://algomaster.io/learn/system-design/bulkhead-pattern). Microservices: [Timeouts, Retries, and Exponential Backoff](https://algomaster.io/learn/microservices/timeouts-retries-backoff) and [Cascading Failures and How to Prevent Them](https://algomaster.io/learn/microservices/cascading-failures). API Design: [SLIs, SLOs, and Error Budgets](https://algomaster.io/learn/api-design/slis-slos-and-error-budgets).
- **Free:** the AWS Builders' Library's [Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/).

**Go deeper:**

- **Google's SRE book:** [Embracing Risk](https://sre.google/sre-book/embracing-risk/), [Handling Overload](https://sre.google/sre-book/handling-overload/), [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) and an [Example Postmortem](https://sre.google/sre-book/example-postmortem/). Its workbook: [Implementing SLOs](https://sre.google/workbook/implementing-slos/), an [Example Error Budget Policy](https://sre.google/workbook/error-budget-policy/) and [Postmortem Culture](https://sre.google/workbook/postmortem-culture/).
- **DDIA** chapter 8, "Faults and Partial Failures", page 274-277.
- **AlgoMaster** Microservices: [Circuit Breaker Pattern](https://algomaster.io/learn/microservices/circuit-breaker), [Bulkhead Pattern](https://algomaster.io/learn/microservices/bulkhead-pattern) and [Graceful Degradation and Fallbacks](https://algomaster.io/learn/microservices/graceful-degradation). System Design: [Alerts and Monitoring](https://algomaster.io/learn/system-design/alert-monitoring). Computer Networks: [Circuit Breakers](https://algomaster.io/learn/computer-networks/circuit-breakers) and [Retry Strategies and Exponential Backoff](https://algomaster.io/learn/computer-networks/retries-and-backoff). Practice: [Simulate a Circuit Breaker](https://algomaster.io/practice/system-design/simulate-a-circuit-breaker) and [Calculate System Availability](https://algomaster.io/practice/system-design/calculate-system-availability).
- **Free:** Martin Fowler's [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html). Microsoft's [Bulkhead pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead) and [Circuit Breaker pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker). Finagle's [client guide](https://twitter.github.io/finagle/guide/Clients.html), on its retry budget, and gRPC's [Retry](https://grpc.io/docs/guides/retry/) guide and the design behind it, [gRFC A6](https://github.com/grpc/proposal/blob/master/A6-client-retries.md), on retry throttling. Prometheus's [Unit testing for rules](https://prometheus.io/docs/prometheus/latest/configuration/unit_testing_rules/). The [Principles of Chaos Engineering](https://principlesofchaos.org/).

## Lab

The lab extends the notes app, from the end of Chapter 36. Copy the starter in; it needs no new packages:

```bash
cp -R starters/ch38/. notes-app/
cd notes-app
node --test test/ch38.test.mjs
```

The starter has these files:

- `resilience.mjs`: `withTimeout`, `createRetryBudget`, `createCircuitBreaker` and `createBulkhead`, which you write; `ResilienceError`, `isRetryable` and `resilient`, complete
- `guard-postgres.mjs`: `postgresTimeouts`, which you write, and `ClosingClient`, complete
- `slo.mjs`: `errorBudget`, `burnRate` and `createSloMonitor`, which you write; `BURN_RATE_ALERTS`, complete
- `deploy/slo-rules.yaml`: the error ratios, complete, and the alerts, which you write
- `guard-redis.mjs`, `gameday.mjs`, `compose.gameday.yaml`, `deploy/slo-rules.test.yaml`, `deploy/toxiproxy.json`, `deploy/prometheus-gameday.yaml`, `slo/notes-app.md`, `postmortems/TEMPLATE.md` and `postmortems/check.mjs`: complete
- `test/ch38.test.mjs`: 20 tests, on fake clocks and fakes, with no Postgres or Redis; the last one runs fake Postgres and Redis servers that never answer
- `test/ch38-promtool.test.mjs`: 1 test, which runs only when `PROMTOOL` names a promtool command, and `test/ch38-postmortem.test.mjs`: 1 test of the complete `postmortems/check.mjs`, which passes from the start

All 20 tests fail at the start. Week 1 is Steps 1 to 5, week 2 Steps 6 to 9, and week 3 Step 10 and the Hard problems.

### Step 1: timeouts

Write `withTimeout` in `resilience.mjs`:

```js
// Runs fn(signal) and gives up after ms: it rejects with a ResilienceError whose code is 'timeout',
// and aborts the signal it passed to fn, with that error as the reason, so fn can stop its work. If
// the caller's own signal aborts first, it rejects at once with that signal's reason, and fn's signal
// aborts with the same reason. If fn finishes in time, its signal is left alone: fn may have returned a
// stream that still reads through it, as Chapter 41's do. Either way, no timer or listener is left
// behind once it settles.
export async function withTimeout(fn, ms, { signal } = {}) {
  throw new Error('withTimeout is not written yet (Step 1)');
}
```

Race `fn`'s promise against a timer. When the timer wins, abort the controller you passed to `fn`, then reject with `new ResilienceError('timeout', ...)`. Listen for the caller's signal too, and clean up in `finally`: clear the timer and remove the listener, whichever way it ended. If `fn` finished in time, don't abort its signal.

<details><summary>Hint 1: one promise for both ways to stop</summary>

Make one promise that only rejects: from the timer, or from an `abort` listener on the caller's signal. Then `Promise.race([Promise.resolve().then(() => fn(controller.signal)), stop])`. Calling `fn` inside `then` turns a synchronous throw, or a plain value, into a promise too.

</details>

<details><summary>Hint 2: an already aborted signal</summary>

Check `signal?.aborted` first, and throw `signal.reason` before calling `fn`: an `abort` listener added after the abort never fires.

</details>

After this step, 3 tests pass. The first counts Node's pending timers with `process.getActiveResourcesInfo()`, so a timer left behind fails it.

### Step 2: a retry budget

Write `createRetryBudget`:

```js
// A retry budget, as Finagle and the SRE book describe it: retries may add at most `ratio` to the
// requests of the last windowMs, plus, on top of that, a floor of minPerSecond so a quiet client can
// still retry. recordRequest() counts a first attempt. tryRetry() says whether one more retry fits, and
// counts it if so. stats() returns { requests, retries, allowed }: the counts still in the window, and
// the allowance they give. Forget old requests as you record new ones too: while nothing fails, nobody
// calls tryRetry, and the list would grow for as long as the process runs. Without a budget, every
// client retrying three times turns an overloaded server's 1,000 requests a second into 4,000.
export function createRetryBudget({ ratio = 0.1, minPerSecond = 1, windowMs = 10_000, now = () => performance.now() } = {}) {
  throw new Error('createRetryBudget is not written yet (Step 2)');
}
```

Keep the times of first attempts and of retries in two arrays, oldest first. Before each decision, and as you record each request, drop the entries at or before `now() - windowMs`. While nothing fails, no decision is ever made, so without the second, the array would grow for as long as the process runs. A retry is allowed if, counting it, the retries stay within `minPerSecond * windowMs / 1000 + ratio * requests`.

The clock, `now`, is `performance.now()` here and in the steps below. It never goes backwards, while the time of day can: set back an hour, it would keep old retries counted, and a breaker open, for that hour (Chapter 22).

<details><summary>Hint: what stats returns</summary>

`{ requests, retries, allowed }`: the counts still in the window, and the allowance they give, after pruning. A refused retry isn't added.

</details>

After this step, 5 tests pass.

### Step 3: a circuit breaker

Write `createCircuitBreaker`:

```js
// A circuit breaker. Closed, it lets calls through and remembers how each of the last windowMs ended.
// Once at least minimumCalls are in the window and failureRate of them failed, it opens: every call is
// refused at once, with a ResilienceError whose code is 'breaker_open' and whose message is
// 'circuit breaker is open' (server.mjs's log looks for those words), so a broken dependency costs
// nothing and gets a rest. After openMs it is half-open: one call goes through as a probe, and the
// others are still refused. If the probe succeeds, the breaker closes with an empty window; if it
// fails, it opens again. isFailure(err) decides which errors are failures; any other error counts as a
// success, since the dependency answered: a 404 means it works. Two kinds of call don't count when
// they end, as a success or a failure: one that started before the breaker last changed state (it
// measured the old state), and one whose caller gave up, so that `signal`, if call was given one, is
// aborted (it measured nothing). A probe whose caller gave up leaves the breaker half-open, ready for
// another.
// The breaker has three methods:
// - call(fn, { signal }) returns fn's value, or throws the very error fn threw. fn takes no arguments,
//   and may throw at once or return a plain value instead of a promise; signal is optional. fn must
//   settle, so put a timeout inside it: a probe that never ends leaves the breaker refusing for good.
// - state() returns 'closed', 'open' or 'half-open', as of now; onStateChange(from, to) gets the same words.
// - stats() returns { state, calls, failures }: how many outcomes are in the window now, and how many of
//   them failed. Both are 0 unless it's closed.
// It runs on every call to the dependency, so it must be cheap: don't go through the whole window each
// time, which at 5,000 calls a second is 50,000 outcomes. Drop old outcomes from the front, and keep a
// running count of the failures.
export function createCircuitBreaker({
  failureRate = 0.5,
  minimumCalls = 10,
  windowMs = 10_000,
  openMs = 5_000,
  isFailure = () => true,
  now = () => performance.now(),
  onStateChange = () => {},
} = {}) {
  throw new Error('createCircuitBreaker is not written yet (Step 3)');
}
```

Keep the state, when it opened, whether a probe is running, a list of `{ at, failed }` outcomes, how many of them failed, and a `generation` counter that goes up on every change of state. When outcomes leave the window, drop them from the front of the list and take the failures among them off the count. `state()` turns open into half-open once `openMs` has passed, so time moves the breaker even when nobody calls. `call(fn)` refuses while open, or while half-open with a probe running; otherwise it records the call's outcome, but only if the generation is still the one it started in. An error that `isFailure` rejects is recorded as a success: the dependency answered.

<details><summary>Hint 1: one place that changes state</summary>

Write `moveTo(next)`: it sets the state, adds one to the generation, empties the outcomes and their count, notes the time if it's opening, and calls `onStateChange(from, next)`. Every transition goes through it, so none forgets a step.

</details>

<details><summary>Hint 2: the probe</summary>

In half-open, set `probing = true`, run `fn`, and clear `probing` in `finally`. On success move to closed. On an error, move to open if `isFailure(err)` says it counts, and to closed if not: a 404 proves the dependency answers. Either way, rethrow it. `fn` may throw before it returns a promise, so call it as `await fn()` inside the `try`, here and in the closed state. If it throws at once, a chain such as `fn().then(...)` never reaches its handlers, and leaves `probing` set for good.

</details>

After this step, 12 tests pass: the breaker's 5, and 2 that use it. `resilient` retries timeouts within the budget, and the guarded cache stops calling a slow fake Redis.

### Step 4: a bulkhead

Write `createBulkhead`:

```js
// A bulkhead: at most `limit` calls run at once, and at most `queue` more wait for a slot, in order.
// Any more are refused at once with code 'bulkhead_full'. Give each dependency its own, so a slow
// one fills only its own slots and leaves the rest of the app its connections, memory and time.
// The bulkhead has two methods:
// - run(fn, { signal }) returns fn's value, or throws fn's error. fn takes no arguments, and may throw at
//   once or return a plain value instead of a promise; signal is optional. If signal aborts before fn
//   starts, even before run was called, run rejects with the signal's reason, fn never runs, and its
//   place in the queue is free again: a caller who has left mustn't keep others out. Once fn runs, the
//   signal changes nothing here, and fn keeps its slot until it settles.
// - stats() returns { active, waiting }: how many calls run now, and how many wait.
export function createBulkhead({ limit, queue = 0 }) {
  throw new Error('createBulkhead is not written yet (Step 4)');
}
```

Count the calls running. If there's room, run. If not and the queue has room, wait on a promise whose `resolve` you push onto the queue. Otherwise throw `bulkhead_full`. While a call waits, listen for its signal: on an abort, take it out of the queue and reject with the signal's reason. Remove the listener once it has its slot. An abort that came before the listener never reaches it, so check `signal?.aborted` first. When a call ends, either way, hand its slot to the first waiter, or count one fewer running. `fn` may throw before it returns a promise, or return a plain value: run it as `await fn()` inside `try`, so `finally` frees the slot whatever it does.

After this step, 14 tests pass: the bulkhead's, and a test of `resilient` that uses it.

### Step 5: guard the cache, and break Redis

Add the breaker to the cache in `server.mjs`. Import the two modules, and replace the line that creates the cache with these:

```js
import { guardRedis } from './guard-redis.mjs';
import { createCircuitBreaker } from './resilience.mjs';
```

```js
  // Chapter 38: with REDIS_GUARD=true, a circuit breaker stops the cache from calling a slow or broken Redis.
  const breaker = createCircuitBreaker({ minimumCalls: 20, onStateChange: (from, to) => logger.warn(`cache breaker: ${from} -> ${to}`) });
  const cacheRedis = process.env.REDIS_GUARD === 'true' ? guardRedis(redis, { breaker }) : redis;
  const log = (message) => {
    if (!message.endsWith('circuit breaker is open')) logger.warn(message); // log the breaker's changes, not each refusal
  };
  cache = createCachedStore(store, { redis: cacheRedis, log });
```

Now run Chapter 13's stack with the game day's additions: toxiproxy between the app and Redis and Postgres, and Prometheus loading the SLO's rules. Then make Redis slow, first without the breaker, then with it:

```bash
docker compose -f compose.yaml -f compose.gameday.yaml up --build -d --wait
node gameday.mjs redis-slow
REDIS_GUARD=true docker compose -f compose.yaml -f compose.gameday.yaml up -d --wait app
node gameday.mjs redis-slow
docker compose -f compose.yaml -f compose.gameday.yaml logs app | grep 'cache breaker'
```

The script signs up, makes 50 notes, then reads them at 40 a second for 4 minutes, adding 300 ms to every Redis reply for the middle two. Ctrl-C stops it at once, and undoes the fault first. Every 10 seconds it prints the reads, failures, p50 and p99. Here, without the breaker, the median read went from 2 to 3 ms to 103 to 104 ms while Redis was slow, and with it, the median stayed at 3 to 4 ms and the p99 at 53 to 54 ms in each 10-second report after the breaker opened. The logs show each copy's breaker opening, probing every 5 seconds, and closing once the delay was removed.

### Step 6: an error budget

Week 2 turns to the SLO. Read `slo/notes-app.md`, then write `errorBudget` and `burnRate` in `slo.mjs`:

```js
// The error budget for `total` requests at an objective such as 0.999: how many may fail, how many
// of those are left after `bad`, and what fraction of the budget is spent (more than 1 when
// overspent; 0 with nothing bad, and Infinity for a failure against a budget of 0, at an objective of 1).
export function errorBudget({ objective, total, bad }) {
  throw new Error('errorBudget is not written yet (Step 6)');
}
```

```js
// How fast errors spend the budget: the error rate divided by the rate the objective allows. A burn
// rate of 1 spends exactly the whole budget over the SLO's period; 0 when nothing failed, or there
// were no requests; Infinity for a failure at an objective of 1, which allows none.
export function burnRate({ objective, total, bad }) {
  throw new Error('burnRate is not written yet (Step 6)');
}
```

After this step, 15 tests pass.

### Step 7: burn-rate alerts on simulated time

Write `createSloMonitor`:

```js
// Counts good and bad requests in buckets of bucketMs, keeps periodMs of them, and answers burn
// rates and alerts as of now(), in milliseconds from any starting point, on a clock that only moves
// forward: by default Node's monotonic one (Chapter 22). A window of w ms holds the buckets that
// start after now() - w: the current bucket, partly filled, and the full ones before it. The monitor
// has record(good, bad), which adds to the current bucket; burn(windowMs), the burn rate over a
// window; evaluate(), the alerts firing now, each { name, severity, long, short } with its two burn
// rates; budget(), the errorBudget of the last periodMs; and size(), the number of buckets kept.
export function createSloMonitor({ objective, alerts = BURN_RATE_ALERTS, periodMs = 30 * DAY, bucketMs = MINUTE, now = () => performance.now() }) {
  throw new Error('createSloMonitor is not written yet (Step 7)');
}
```

Keep a `Map` from each bucket's start to its counts. A `Map` remembers insertion order, and time only moves forward, so the oldest bucket is always first: pruning stops at the first bucket still inside the period. `evaluate()` returns each alert of `alerts` whose burn rate is above its threshold over both its long and its short window.

<details><summary>Hint: evaluate and budget</summary>

`burn(windowMs)` sums the buckets whose start is after `now() - windowMs` and calls `burnRate`. `evaluate()` returns `{ name, severity, long, short }` for each alert that fires. `budget()` calls `errorBudget` on the sums over the whole period. Prune in `record`, `evaluate` and `budget`.

</details>

After this step, 19 of the 20 tests pass: the last is Step 10's. The outage test feeds three days of good traffic and ten minutes of total failure, minute by minute, and then a recovery in which 0.33% of requests still fail, a burn rate of 3.3. The fast-burn page fires within 2 minutes and stops within 6 of recovery, while the hourly rate is still high. The slow-burn page stays on until the outage leaves its 30-minute window, about 30 minutes after recovery. The slow-burn test fails 0.2% of requests for 48 hours, a burn rate of 2. That never pages. It opens a ticket at 36 hours, when half of the 3-day window has burned at 2, which averages 1. Then the errors stop, and the ticket stops about 3 hours later, when half of the last 6 hours is clean and they burn below 1, although the last 3 days still burn above it.

### Step 8: the same alerts for Prometheus

Write the two alerts in `deploy/slo-rules.yaml`, using the ratios above them, as the workbook's table gives them:

```yaml
  - name: notes-slo-alerts
    # TODO (Step 8): two alerts on the ratios above. NotesErrorBudgetBurn, severity page: the burn rate
    # is above 14.4 over 1h and 5m, or above 6 over 6h and 30m. NotesErrorBudgetTicket, severity
    # ticket: above 1 over 3d and 6h. Each with the summary annotation deploy/slo-rules.test.yaml expects.
    rules: []
```

Then run promtool's unit tests, which feed made-up counters, minute by minute, and check which alerts fire when. `brew install prometheus` installs promtool; or run it from Prometheus's image:

```bash
PROMTOOL=promtool node --test test/ch38-promtool.test.mjs
docker run --rm -v "$PWD/deploy:/deploy" --entrypoint promtool prom/prometheus test rules /deploy/slo-rules.test.yaml
```

<details><summary>Hint: the shape of an alert</summary>

Each is an item with `alert`, `expr`, `labels` (`severity: page` or `ticket`) and `annotations` (a `summary`, word for word as the test file expects it). The page's `expr` is two `and` clauses joined by `or`, such as `(notes:http_errors:ratio_rate1h > (14.4 * 0.001) and notes:http_errors:ratio_rate5m > (14.4 * 0.001))`.

</details>

### Step 9: an outage, and its postmortem

Restart the lgtm container so Prometheus loads your rules (its data survives a restart), and wait until the stack is healthy. Without `REDIS_GUARD=true`, that `up` also recreates the app without the cache's breaker, which changes nothing here: every request fails at sign-in, which reads Postgres, before it reaches the cache. Then cut the app off from Postgres for 90 seconds:

```bash
docker compose -f compose.yaml -f compose.gameday.yaml restart lgtm
docker compose -f compose.yaml -f compose.gameday.yaml up -d --wait
node gameday.mjs postgres-down
curl -s localhost:9090/api/v1/alerts
```

Here, every read failed for 90 seconds, each in about 3 ms. The script's 10-second reports first showed the page firing 20 seconds after the cut, and Prometheus gave its `activeAt`, the time of the first evaluation that found the alert's condition true, as 21 seconds after it. A run the day before showed 40 and 32 seconds. How long it takes depends on where the cut falls between two of the app's metric exports, 10 seconds apart, and between two evaluations of the rule, 15 seconds apart. The page went on firing for a while after recovery: say in your postmortem why.

Copy `postmortems/TEMPLATE.md` to `postmortems/<date>-postgres-down.md`, fill it in from the script's output and Prometheus's times, and check it:

```bash
node postmortems/check.mjs postmortems/<date>-postgres-down.md
```

It passes when every section is there, the timeline's times are in order and agree with your time to detect and to mitigate, the impact has numbers, there are at least three typed and owned action items, and none of the phrases it knows as blame appear. No placeholder from the template may be left either, nor a section that's empty or says only `TBD`. An outage may end before anyone notices it, so the detection can come after the mitigation. A list of words can't judge every sentence, so the review does the rest; and it flags "should have" even about a system: say what the system did, and what it will do. Keep the stack running for Step 10, or start it again then with the `up` command above: Prometheus loads your rules as it starts, and Step 10 needs nothing else from this run.

### Step 10: a database that hangs

Postgres can also fail without refusing anything: a stuck disk, or a network that drops its replies, leaves every connection open and silent. The game day's third scenario does that for two minutes. It adds toxiproxy's `timeout` toxic with a timeout of 0, which drops everything Postgres sends back while it's in place: new connections never finish signing in, and queries get no answer. Removing it closes every connection that was open through it, so no late answer arrives, as one can when a real network stalls and then recovers. Wait until the page from Step 9 has stopped, about 30 minutes after its recovery, then run it on the app as it is:

```bash
node gameday.mjs postgres-hang
curl -s localhost:9090/api/v1/alerts
```

Here, every read failed for the two minutes, each when the script gave up after 5 seconds, and the page never fired. Prometheus counted about 4,600 requests from those minutes with `error_type="aborted"`, no status and no route: they never got past sign-in, which reads the session from Postgres. The SLO counts each one as good.

The fix is this chapter's first pattern, applied to Postgres: give the app's pool a deadline. Write `postgresTimeouts` in `guard-postgres.mjs`:

```js
// The options for new pg.Pool({ ... }) that give up on a Postgres that doesn't answer within ms: no wait
// for a connection to open, for a free one in the pool, or for a query's answer may last longer. A hang
// then becomes errors, which the app answers with 500s the SLO counts. Use ClosingClient as the pool's
// Client too, so a connection a timeout left in an unknown state is never lent out again. With ms of 0
// or less, or none, it returns {}, so the pool is exactly as before. NaN, which Number() makes of a
// setting such as "1s", is a RangeError: a typo mustn't quietly turn the deadline off.
export function postgresTimeouts(ms) {
  throw new Error('postgresTimeouts is not written yet (Step 10)');
}
```

Which of node-postgres's options does each wait need? The lesson's three kinds of database timeout say. `ClosingClient`, complete in the same file, handles what a client-side timeout leaves behind. node-postgres gives up on the caller's side only. The query was sent, so Postgres may still run it, or run it once the hang ends, and the connection waits for its answer before it sends anything else. So every later query on that connection waits out a deadline of its own, such as the store's `ROLLBACK` after a `BEGIN` that timed out. On a fake Postgres that never answered, the store's transaction failed after 400 ms, with a deadline of 200 ms: the `BEGIN` waited out one deadline, and the `ROLLBACK` a second.

A late `BEGIN` can also leave a transaction open. Code that gives the client back with the error, as Chapter 4's `inTransaction` does, has the pool close it. A client released without the error goes back to the pool, and the next caller's statements run inside the stale transaction. A single statement, such as the `INSERT` of a new session at sign-in, reports its row, but nothing commits it: unless a later caller's `COMMIT` does, the connection's close rolls it back. That later caller gets Postgres's warning `there is already a transaction in progress` at its `BEGIN`; its `COMMIT` saves the stale writes with its own, and its `ROLLBACK` throws them all away. In a run on a real Postgres behind a proxy that held its answers, with an `inTransaction` that released without the error, an `INSERT` after the hang reported one row and left none.

`ClosingClient` ends both problems. It closes a connection the moment one of its queries times out, however it's given back: what was queued on it fails at once, Postgres rolls back a transaction left open on it, and the pool opens a new one.

It can't take back the statement that timed out. Postgres may still finish that one, and a `COMMIT`, or an `INSERT` outside a transaction, then counts. In a run on a real Postgres, an `INSERT` waited for a lock and the app gave up on it after 300 ms. Once the lock was released, its row was there. So a 500 doesn't prove that a write failed, and a client that tries it again needs an idempotency key (Chapter 10).

<details><summary>Hint 1: the options</summary>

`connectionTimeoutMillis` limits opening a connection and waiting for a free one in the pool; `query_timeout` limits the wait for a query's answer, on the app's side. Return both, set to `ms`, with `Client: ClosingClient`. `statement_timeout` is sent to Postgres, so it can't help when Postgres doesn't answer.

</details>

<details><summary>Hint 2: the unset cases</summary>

`server.mjs` passes `Number(process.env.DB_TIMEOUT_MS ?? 0)`, which is 0 when the variable is unset, and `NaN` for a value that isn't a number, such as `1s`. Refuse `NaN` with a `RangeError`, which `Number.isNaN` finds: a typo that quietly turned the deadline off would show only in an outage. For 0 and for a negative number, `ms > 0` is false.

</details>

Then add the deadline to `server.mjs`. Import it, and replace the line that creates the pool with these:

```js
import { postgresTimeouts } from './guard-postgres.mjs';
```

```js
// Chapter 38: with DB_TIMEOUT_MS, a connection or a query that Postgres doesn't answer in time fails.
const pool = new pg.Pool({ connectionString: config.databaseUrl, ...postgresTimeouts(Number(process.env.DB_TIMEOUT_MS ?? 0)) });
```

After this step, all 20 tests pass. The last one runs two fake Postgres servers, one that never answers and one that answers the sign-in and then nothing. It checks the exact options `postgresTimeouts` returns, and that a connection whose query timed out is closed at once, so a `ROLLBACK` after it fails without waiting out a second deadline. Then it starts `server.mjs` itself, with and without `DB_TIMEOUT_MS`, and watches the one without for 3 seconds. Last, it starts it with a fake Redis that never answers, with and without `REDIS_GUARD=true`, to check the lines of Step 5: the breaker opens only with the guard, and the log says so.

`compose.gameday.yaml` sets `DB_TIMEOUT_MS` to 1000, a second. A query here takes a millisecond or two, so a second is far above the 99.9th percentile the lesson suggests starting from, and it still ends a request in about a second instead of whenever the client gives up. `/health` still asks nothing of Postgres, for the reasons the lesson gives. Rebuild the app, and run the hang again:

```bash
docker compose -f compose.yaml -f compose.gameday.yaml up --build -d --wait app
node gameday.mjs postgres-hang
curl -s localhost:9090/api/v1/alerts
```

Here, every read during the hang failed in about a second (p50 1,002 ms, p99 1,004 to 1,005 ms in two runs), each with a 500 the SLO counts. The script's report showed the page firing 30 seconds after the cut, and Prometheus gave its `activeAt` as 29 seconds after it. Once the toxic was removed, reads succeeded again within a second, with no restart: removing it closed the connections open through it, and the pool opened new ones. In the 10 seconds after it, 2 reads failed in one run and 4 in the other, then none. Stop the stack with `docker compose -f compose.yaml -f compose.gameday.yaml down` when you're done.

## Break it

1. **Free the slot twice.** In `createBulkhead`'s `finally`, count one fewer running every time, then hand the slot to a waiter: `active--; waiting.shift()?.();`. The bulkhead test fails with `the waiting call took the freed slot: still two running, none waiting`, and `active: 1` where it wants 2: the count now says one call runs while two do, so the next caller gets a third slot.
2. **Count the old calls.** In `createCircuitBreaker`, record every closed-state failure, dropping the generation check and keeping only the signal's: `if (!signal?.aborted) record(isFailure(err))`. The stale-call test fails with `the old call measured the old state: it must not count in the new window` and `1 !== 0`: a call that timed out before the breaker opened counts against the dependency after it recovered.
3. **Page on the long window alone.** In `createSloMonitor`'s `evaluate`, fire on `long > a.burnRate` only. The outage test fails with `the fast-burn page went on for more than 35 minutes after the errors stopped, not at most 6: does the short window stop it?`: the hourly rate stays high for an hour after a 10-minute outage. The slow-burn test fails too: its ticket stays open more than 6 hours after the errors stop.
4. **Count the health checks.** In `deploy/slo-rules.yaml`, delete the `/health` filter from every ratio: `http_route!="/health",` and the space after it from each numerator, and `{http_route!="/health"}` from each denominator. Then run promtool. Its test fails at `alertname: NotesErrorBudgetBurn, time: 7h50m, exp:[], got:[...]`: the test's health checks fail all along, and counted in the SLO, they page before the outage starts.

## Check

**1. Redis normally answers in 1 ms. One day it takes 2 seconds. Why is that worse for the app than Redis being down?**

<details><summary>Answer</summary>

Down, a Redis whose process crashed refuses connections at once, so each call fails in a millisecond and the app moves on. A machine that's gone sends no answer, which looks slow until a connect timeout. Slow, each call holds its caller for 2 seconds, so the requests in flight rise from the arrival rate times 1 ms to the arrival rate times 2 seconds: from 0.04 to 80 at 40 a second. Connections, memory and sockets fill, and requests that never needed Redis queue behind them. A timeout caps the wait, and a breaker stops the calls altogether.

</details>

**2. A database is overloaded. The backend, the frontend and the browser each retry a failed call 3 times. How many attempts can one click cause, and what would a 10% retry budget at each client change?**

<details><summary>Answer</summary>

Each layer makes up to 4 attempts for each call it receives, so one click can become 4 × 4 × 4 = 64 attempts at the database, just when it can least afford them. With a budget, each client retries at most 10% of its own requests, so while everything fails, the load grows by about 10% per layer instead of fourfold. Better still, only the layer just above the failing one retries.

</details>

**3. Why does a breaker go half-open, with one probe, instead of simply closing after `openMs`?**

<details><summary>Answer</summary>

Closing at once would send every waiting caller to a dependency that may still be broken, or just barely recovering: a burst that can knock it over again. One probe tests it at the cost of one call. If the probe succeeds, traffic returns; if not, the breaker opens for another `openMs`, and nobody else paid for the test.

</details>

**4. The notes app's SLO is 99.9% over 30 days. Every request fails for 10 minutes, at steady traffic. How much of the budget is gone, and which alerts fire?**

<details><summary>Answer</summary>

The budget is 43.2 minutes of a full outage, so 10 minutes spends 10 / 43.2, about 23%. The 1-hour page fires within about a minute: the hour's error rate passes 1.44% after 52 seconds. The 6-hour page fires after about 2.2 minutes, when the 6-hour rate passes 0.6%: 360 minutes × 0.6% is 2.16 minutes of errors, and the 30-minute rate is far above it by then. The ticket fires too: 3 days at a burn rate of 1 is 0.1%, about 4.3 minutes of errors.

</details>

**5. A postmortem says "the on-call engineer should have noticed the disk filling up". What's wrong with it, and how would you rewrite it?**

<details><summary>Answer</summary>

It blames a person, so the fix it implies is "be more careful", which changes nothing, and people who expect blame stop reporting what they did. Rewrite it as what the system allowed: "no alert fired as the disk filled, because disk usage wasn't monitored". That leads to an action item someone can own: alert when the disk is 80% full, or delete old logs automatically.

</details>

## Hard problems

**1. Degrade instead of failing.** The postmortem's root cause: nothing works without Postgres, because every request reads its session there. Cache sessions in Redis, and while the store's breaker is open, serve notes from the cache read-only, with a header of your own, such as `X-Stale: true`, that lets the page say so, and refuse writes with a 503 at once. HTTP once had a `Warning` header for this. [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111#section-5.5) dropped it, because few servers sent it and few programs showed it. Done when the `postgres-down` game day shows reads of cached notes succeeding once the breaker has opened, writes failing in under 10 ms, and nothing returned that its owner shouldn't see.

<details><summary>Answer</summary>

Two parts. Sessions: write each session to Redis as well as Postgres, with the same expiry, and read Redis first; a session deleted at logout is deleted in both, and a logout that can't delete the Redis copy must fail, or a revoked session keeps working during a Postgres outage. That delete must never sit behind the cache's breaker, which is why the lab's `guardRedis` sends every `del`. Notes: wrap the Postgres store in a breaker (`resilient` with a breaker whose `isFailure` counts only connection errors), and when it refuses, let the cache answer gets and refuse everything else. The owner check still runs on every cached read. The trade-off is staleness: a note changed seconds before the outage may show its old version, and the header says so.

</details>

**2. The latency SLO in Prometheus.** Write recording rules and alerts for the second SLI, 99% of `GET /notes/:id` within 250 ms, from `http_server_request_duration_seconds_bucket{le="0.25"}` and its `_count`, and promtool tests with a slow period. Done when the tests pass, and a new game day scenario that adds 300 ms to every Postgres reply pages. (Slowing Redis can't: the cache's own timeouts cap what it costs at about 100 ms.)

<details><summary>Answer</summary>

The bad events are the requests slower than 250 ms: the count minus the 0.25 bucket. So the ratio is `1 - sum(rate(..._bucket{le="0.25", http_route="/notes/:id", http_request_method="GET"}[1h])) / sum(rate(..._count{http_route="/notes/:id", http_request_method="GET"}[1h]))`, with an allowance of 1% instead of 0.1%. The burn rates and windows are the same. A threshold that isn't a bucket boundary can't be measured exactly: that's why the SLO says 250 ms. It counts only requests that reached the `/notes/:id` route: one stuck in sign-in, as in Step 10's hang, has no `http.route` label and stays out of it.

</details>

**3. A query that's slow, not unanswered.** `DB_TIMEOUT_MS` gives up on the app's side only. A query that waits on a lock goes on waiting in Postgres after the app closed its connection, and keeps its server process. During `redis-slow`'s steady traffic, hold a lock from `psql` for two minutes: `BEGIN; LOCK TABLE sessions;`, which blocks even reads of the table, then `ROLLBACK`. Meanwhile, count the server processes that wait for a lock. `pg_stat_activity` is Postgres's view with one row per server process: `SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'`. Then add a `statement_timeout` a little below the app's deadline, so Postgres ends the wait itself. Add it beside `postgresTimeouts` in `server.mjs`: Step 10's test checks that `postgresTimeouts` returns its three options and nothing else. Done when, during the lock, the waiting processes stay at or below the pools' total size, every request fails within a second, and the app recovers by itself when the lock is released.

<details><summary>Answer</summary>

With the app's deadline alone, each request's query times out in the app, which closes the connection, while its server process goes on waiting for the lock: by default, Postgres notices a closed connection only when it next reads from it or writes to it. In a run with a pool of 3 and a 300 ms deadline, 36 queries left 36 processes waiting. At 40 requests a second they would reach `max_connections` (100 by default) within seconds, and Postgres would then refuse new connections, whoever opened them. With `statement_timeout` at 250 ms, the same 36 queries failed with `canceling statement due to statement timeout`, and no process was left waiting.

Two other settings end the wait too, and the same run tried each:
- **`lock_timeout`**, such as 250 ms: Postgres cancels a statement that waits longer than that for any one lock. The 36 queries failed with `canceling statement due to lock timeout`, and no process was left waiting. It limits only the wait, never the work, which suits a migration: an `ALTER TABLE` that can't get its lock soon gives up, instead of making every later query queue behind it, yet may run for minutes once it has the lock. But in a request with a deadline, a statement that's slow for another reason, such as a scan of a big table, runs on after the app gave up. And the limit applies to each lock separately, so a statement that waits for several locks can wait several times as long.
- **`client_connection_check_interval`** (Postgres 14 and later), such as 100 ms: while a query runs, its server process checks that often whether its client has closed the connection, and ends the query if so. The 36 queries failed at the app's deadline, and at most 6 processes waited at once, against 3 with `statement_timeout`. It ends every query the app gave up on, whatever it waits for, with no second deadline to keep below the app's. But each wait lasts the app's whole deadline and up to one interval more. It works only where the operating system reports a closed socket (Linux, macOS, illumos and the BSDs). A client that vanished without closing, such as a machine that lost power, is noticed only when TCP's keepalives give up. Those are small probes the operating system sends on a quiet connection, the first after two hours by default on Linux. The setting has no option in node-postgres: set it for the app's role with `ALTER ROLE`, or in the pool's `options` as `-c client_connection_check_interval=100`.

The problem asks for `statement_timeout` because the app gives up at its deadline anyway. A statement still running after that is wasted, whatever it waits for, and a `statement_timeout` a little below the deadline ends every one of them, with Postgres's own error to log. Once it's set, `lock_timeout` adds something only at a lower value, and `client_connection_check_interval` is a good backstop for a statement allowed to run longer, such as a report whose client crashed while it ran.

</details>

**4. A prober from outside.** The SLO is measured at the app, so it can't see nginx down. Write a prober that calls `GET /health` and a real read through nginx every 10 seconds, from its own container, and exports success as a metric with Chapter 11's tools; add a rule that pages when it fails for 2 minutes. Done when stopping nginx pages through the prober while the app's own SLO alert stays silent.

**5. Design drill: losing a region.** The notes app runs in one region. Design how it survives that region's loss: Postgres replicated to a second region (Chapter 19), Redis rebuilt or replicated, DNS or a global load balancer switching traffic, and what the SLO allows. Done when your design states the data you can lose (the recovery point objective) and the time to recover (the recovery time objective) in numbers, the order of the failover steps, and how you'd rehearse it in a game day.

<details><summary>Answer</summary>

With asynchronous replication to the second region, the recovery point is the replication lag, seconds, which can lose the last writes; synchronous replication loses nothing, but adds the inter-region round trip, tens of milliseconds, to every commit. The recovery time is the sum of noticing (a few minutes of probes failing), promoting the replica, and DNS caches expiring (the record's TTL, so keep it short). Against a 43-minute monthly budget, a 15-minute failover spends a third of it, which is why some teams run both regions at once instead. Rehearse with a game day that blocks one region's traffic.

</details>

## Write-up

In `notes/ch38.md`, write three things. First, the four patterns in your own words, each with the failure it contains and the order `resilient` uses them in. Second, a table of your two `redis-slow` runs, your `postgres-down` run and your two `postgres-hang` runs: p50, p99, failures, and when the page fired. Third, link your postmortem, and say what you'd change in the notes app's SLO after seeing the game days.

## At work

For a service you work on:

1. Find its SLOs, or the closest thing: a dashboard or alert someone treats as one. Say what its SLI measures and where.
2. Find one call it makes to another service, and its timeout and retry settings. Check whether retries could multiply through layers.
3. Find how its alerts are written: on error rates, burn rates, or symptoms people noticed.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a critical path with no timeout, or retries at every layer, raise it through your team's usual channel, never in this public repo.
