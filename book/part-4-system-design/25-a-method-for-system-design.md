# 25 · A method for system design

A system design starts with numbers: how many requests, how much data, and how fast it must answer. You'll learn a method that runs from requirements to trade-offs, build a tested estimator, check its estimate of the notes app against a load test, and then estimate your own product.

## You already work to a budget

On the frontend you set a budget before you build: a JavaScript size, a Largest Contentful Paint under 2.5 seconds for 75% of visits, a mid-range phone to test on. The budget decides the design, such as code splitting or server rendering, before anyone writes code. A system design works the same way, with traffic, data and machines as the budget.

| On the frontend | In a system design |
| --- | --- |
| A JavaScript budget in KB | A storage budget: 219 TB over 5 years |
| LCP under 2.5 s for 75% of visits | p99 latency under 100 ms |
| Test on a mid-range phone, not your laptop | Size for the busiest hour, not the day's average |
| Lighthouse in CI fails a build that's over budget | A script checks the estimate's arithmetic, and a load test checks the estimate |

An estimate doesn't need to be exact. It needs to be right to within a factor of about 2, because its job is to tell designs apart. A design that needs 219 TB can't keep its data on one machine; one that needs 200 GB can. Getting 219 or 250 doesn't change that choice; getting 21.9 would.

## The method

Part IV's designs draw on the same seven steps, and Chapter 29's URL shortener goes through all seven in order. Each step produces something the next one uses:

1. **Requirements.** What the system does (functional) and how well (non-functional): latency, availability, durability and consistency, each with a number. You get a short list, and the targets you'll hold the design to.
2. **Estimate.** The load: requests a second, reads against writes, data size and growth, all at the peak. You get a table of numbers.
3. **API.** The calls clients make, as in Chapter 10. You get endpoints and their request and response shapes.
4. **Data model.** What you store and how you find it, as in Chapters 4 and 17. You get tables or documents, their keys and their indexes.
5. **High-level design.** The boxes and arrows that serve the API at the estimated load: clients, load balancers, services, caches, queues and databases.
6. **Deep dives.** The two or three parts most likely to break at the numbers from step 2, and how you'd fix each.
7. **Trade-offs and next steps.** What you gave up, and what you'd change at 10 times the load.

Step 2 is where most designs go wrong. Skip it, and step 5 draws a generic picture that might fit any product. An architecture that suits one level of load rarely survives 10 times that load, so a growing service gets rethought at each order of magnitude (Ref: DDIA: chapter 1 page 17).

You'll run the method in two settings, and they reward different things:

|  | In an interview | At work |
| --- | --- | --- |
| Time | About 45 minutes, so 5 to 10 for steps 1 and 2 | Days or weeks, in a design doc |
| Where the numbers come from | Round guesses you say out loud | Dashboards, logs and load tests |
| Who checks them | The interviewer, as you go | Reviewers, then production |
| What it rewards | Clear steps, and trade-offs named without being asked | Numbers that hold, and a design that's cheap to change later |
| What goes wrong | Spending 15 minutes on arithmetic | Estimating once, and never checking it against the real traffic |

The interview version is good practice for the work version, and the work version is good preparation for the interview. Part IV's labs do both: each design starts from round numbers, and each lab checks one of them.

## Requirements: what, and how well

Functional requirements are the features: a user posts a note, sees notes by tag, shares one. Non-functional requirements say how well, and each needs a number, or it can't be checked:

- **Latency.** Say which percentile. The median says what a typical request gets. The 99th percentile, p99, is the time that 99 requests in 100 beat: the slowest 1 in 100 take that long or longer, and users with the most data are often among them. The time a client sees includes the time a request waits in queues, not only the time spent working on it (Ref: DDIA: chapter 1 page 14-15).
- **Availability.** The share of time the service answers correctly, usually written in nines: 99.9% is three nines, and allows 0.1% of 30 days, or 43 minutes, of downtime.
- **Durability.** How unlikely it is that data, once acknowledged, is lost. Example: Amazon S3 is designed to keep 99.999999999% of objects, "eleven nines", through a given year, so with 10 million objects stored, you'd expect to lose one about every 10,000 years.
- **Consistency.** Whether every read sees the latest write, or may briefly see an older one, as Chapter 19's replicas did. Example: you always see your own writes, and others see them within 1 second.

Each extra nine of availability costs more and allows less downtime:

| Availability | Downtime a year | Downtime in 30 days |
| --- | --- | --- |
| 99% | 3.65 days | 7.2 hours |
| 99.9% | 8.8 hours | 43 minutes |
| 99.99% | 53 minutes | 4.3 minutes |
| 99.999% | 5.3 minutes | 26 seconds |

A target like "p99 under 200 ms in 99.9% of the 5-minute windows each month" is a service level objective, SLO. This one cuts 30 days into 8,640 windows of 5 minutes, works out each window's p99, and lets 8 of them go over 200 ms. When an SLO is written into a contract with consequences, it's a service level agreement, SLA (Ref: DDIA: chapter 1 page 15). Chapter 38 writes an SLO for the notes app.

## Load parameters

Load is described by a few numbers chosen for your system: requests a second, the ratio of reads to writes, the users active at once, a cache's hit rate (Ref: DDIA: chapter 1 page 11). They're called load parameters, and choosing the right ones is half the estimate.

Twitter in 2012 is the classic example. It received about 4,600 new tweets a second on average and 12,000 at the peak, and 300,000 home timeline reads a second. Writing each tweet into each follower's timeline turned 4,600 tweets into about 345,000 timeline writes a second, because a tweet reached 75 followers on average (Ref: DDIA: chapter 1 page 11-12). The number that decided the design was neither tweets nor reads, but followers per tweet: the fan-out. The other way is to store each tweet once, and gather a timeline only when someone reads it, which moves the work to the 300,000 reads a second. Chapter 30 builds both versions.

The same bytes a second can need very different designs. A service taking 100,000 requests a second of 1 KB each and one taking 3 requests a minute of 2 GB each both move 100 MB a second, and share almost nothing else (Ref: DDIA: chapter 1 page 18). The first has to get through a crowd of small requests, so CPU and connections run out first. The second has to keep a few long transfers alive, and resume one that breaks halfway. So an estimate lists the shape of the load, not only its total.

## Numbers worth knowing

A few numbers make most estimates quick.

**Time.** A day has 86,400 seconds, about 10^5. So 1 million events a day is about 12 a second, and 1 billion a day is about 12,000 a second. A year is about 3.2 × 10^7 seconds.

**Units.** Disks and networks count in powers of 1,000: a 1 TB disk holds 10^12 bytes. Memory counts in powers of 1,024: 1 GiB is 2^30 bytes. The gap grows with each step, and at TB it's already 10%:

| Prefix | Powers of 1,000 | Powers of 1,024 | Gap |
| --- | --- | --- | --- |
| K | 10^3 | 2^10 | 2.4% |
| M | 10^6 | 2^20 | 4.9% |
| G | 10^9 | 2^30 | 7.4% |
| T | 10^12 | 2^40 | 10.0% |
| P | 10^15 | 2^50 | 12.6% |

**Latency.** Jeff Dean's list of numbers everyone should know, from a 2009 talk, still gives the right orders of magnitude, approximately:

| Operation | Time | Same scale, if a memory read took 1 second |
| --- | --- | --- |
| Main memory reference (read one value from RAM) | 100 ns | 1 second |
| Read 1 MB sequentially from memory | 250 µs | 42 minutes |
| Round trip within one data center | 500 µs | 1.4 hours |
| Disk seek (move a spinning disk's head to the right place) | 10 ms | 1.2 days |
| Read 1 MB sequentially from disk | 20 ms | 2.3 days |
| Packet from California to the Netherlands and back | 150 ms | 17 days |

Memory references and round trips within a data center take about as long as they did then. Bandwidth has grown, though, so the rows that move 1 MB are now much faster; Colin Scott's page in Go deeper projects every row to the current year. Spinning disks have mostly given way to SSDs, which read a random block in tens of microseconds instead of a 10 ms seek. The point that survives: a network round trip costs thousands of memory reads, so a design that makes fewer calls usually beats one with faster code.

**Your own numbers.** The most useful numbers are ones you measured. In this chapter's lab, one request to the notes app cost about 0.85 ms of its Node process's CPU and 1.2 ms of Postgres's, on a 4-core machine. Numbers like these turn a traffic estimate into a count of machines.

## Peak, not average

A system has to survive its busiest minute, not its average one. There are three ways to find the peak, and each fits a different situation:

| Way | Example | Pros | Cons |
| --- | --- | --- | --- |
| A peak factor | Consumer apps often run 2 to 3 times their daily average in the busiest hour | Works before you have any traffic | A rule of thumb: your product's daily cycle may differ |
| Your own traffic graph | The busiest minute of the last four weeks, from Chapter 11's metrics | Real, and shows weekly patterns | Only the past: a launch or a new market changes it |
| A known event | The start of a big cricket match, when millions of people open the app within minutes | Plans for what averages hide | Needs a calendar and a forecast, and a surprise still happens (Chapter 28) |

The peak factors in this chapter are rules of thumb, so the worked example labels its 3 as an assumption. In your own estimate, replace it with your traffic graph as soon as you have one.

## Two ways to estimate, and why you need both

An estimate has two halves: the load, how much work the users create, and the supply, how much work one server does.

| Approach | How | Pros | Cons |
| --- | --- | --- | --- |
| Top-down | Users × actions per user × bytes per action, then divide by 86,400 | Works on a whiteboard, before anything exists | Every input is a guess, and the errors multiply: three guesses, each twice too high, give an answer 8 times too high |
| Bottom-up | Load-test one server, and multiply servers until the total covers the load | Real numbers from real code | Needs running code, and a realistic mix of requests |

Top-down gives the load: 7,600 requests a second at the peak, for the worked example in the lab's `estimates/notes-app.md`. It assumes 10 million daily users who each read 20 times and write twice a day, and a busiest hour three times the day's average. Its 219 TB is 5 years of those writes, at 2 KB each, with three copies of everything. Bottom-up gives the supply: about 1,000 a second per Node process, from this chapter's load test. The design needs both. A top-down supply number, such as "a server does 10,000 requests a second", is a guess about someone else's code; a bottom-up load number is impossible until the product exists.

The picture draws that estimate. It runs each process at 70% of its ceiling, which the next section explains, and adds one spare. Each button doubles one input: press **Reads**, then **Writes**, and see what each does to the two answers, the servers and the storage.

![Two chains: requests size the servers, and writes size the storage](../images/ch25-two-chains.png)

*[Click here to play with this interaction](../assets/ch25-two-chains/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4cf9c9e5-67da).*

## From a rate to machines

Two laws turn rates into machines. Both are simple, and both hold for any stable system, whatever its code. Stable means that it finishes requests as fast as they arrive, so its queue doesn't grow forever.

**Little's law: in flight = arrival rate × time in the system.** At 2,000 requests a second, each taking 25 ms, 50 requests are in progress at any moment, on average. To see why, follow one request: during its 25 ms, another 2,000 × 0.025 = 50 arrive, so it leaves 50 behind it. That number sizes everything that holds a request: a connection pool, a thread pool, Chapter 15's in-flight limit of 64. If each of those 50 requests holds a database connection, a pool of 10 can't keep up.

Each bar in the picture is one request, from its start to its answer. Slide **Each takes** to 50 ms: nothing about the traffic changes, and twice as many requests are in progress.

![Slower answers mean more requests in progress, at the same traffic](../images/ch25-in-progress.png)

*[Click here to play with this interaction](../assets/ch25-in-progress/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4cf9c9e5-67da).*

**The utilization law: busy share = rate × work per request.** Measure how much of a resource one request uses, its demand (`demandSeconds` in the lab), while the load is low. If one request costs 0.85 ms of the app's CPU, then 1,000 requests a second keep the app's single thread 85% busy, and about 1,180 a second keep it 100% busy. That 0.85 ms is the whole process's CPU, and a little of it runs on other threads, such as the garbage collector's, so charging it all to the one main thread makes the ceiling a little low. Do that for each resource, and the one that reaches 100% at the lowest rate is the bottleneck:

| Resource | Units | Demand per request | Ceiling |
| --- | --- | --- | --- |
| The Node process | 1 thread | 0.85 ms of CPU | about 1,180 a second |
| Postgres | 4 cores | 1.2 ms of CPU | about 3,300 a second |
| The connection pool | 10 connections | A request holds one connection for its whole length at most: under 3 ms at the median. The law needs the mean, which a few slow requests push above the median | about 3,300 a second, or fewer |

The same law sizes the worked example's database. At its peak, 7,600 requests a second × 1.2 ms is about 9 seconds of Postgres's CPU every second: 9 cores always busy, or 13 cores run at 70%. The estimate's 12 servers leave that out, as its last section says. They're only the app's processes, with one busy thread each, and a machine with several cores can run several of them.

**Why nobody runs at 100%.** A ceiling is where the queue grows without end, but latency rises well before it. When requests arrive at random, and their work varies at random too, the average wait is about ρ / (1 − ρ) times the average service time, which is the time the work itself takes. Here ρ, the Greek letter rho, is the busy share, so 1 − ρ is the share of time left to clear a queue. At 50% busy, 0.5 / 0.5 is 1, so requests wait about as long as their work takes, on average. At 70%, 0.7 / 0.3 is 2.3 times as long; at 90%, it's 9 times; at 95%, 19 times. Add the work itself for the whole latency: at 90% busy, 10 ms of work waits 90 ms and finishes in 100 ms, as in Chapter 12's example.

Queueing is also why high percentiles fall apart first. A request's wait depends on what got there before it, so one slow request holds up the fast ones behind it (Ref: DDIA: chapter 1 page 15-16). At 70% busy, half the requests wait about as long as the average work or less, while 1 in 100 waits more than 14 times as long. This is the simplest queueing model, which textbooks call an [M/M/1 queue](https://en.wikipedia.org/wiki/M/M/1_queue). It's only approximate for a real server, but it's why capacity plans run servers at about 70% of their measured ceiling.

Both servers in the picture are equally busy, and only one of them has a queue. Move **Busy** toward 95% and watch the grey, the time spent waiting. Then press **Draw again** for another 20 requests: one sample of 20 can wait far less than the formula says, or far more. **1,000 more draws** brings the average of them all close to the formula's.

![When requests come at random, they queue long before the server is full](../images/ch25-queueing.png)

*[Click here to play with this interaction](../assets/ch25-queueing/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4cf9c9e5-67da).*

## The estimate meets the load test

The lab measures the notes app's demand at a low rate, predicts a ceiling, and then finds the real one with Chapter 12's load test. Its `RATE` sets the reads a second, and writes and imports add a tenth more: `RATE=1000` sends about 1,100 requests a second in all, and the rates below count them all. In this book's sandbox, with the app as one Node process, the reference measured 0.82 to 0.89 ms of app CPU per request in runs at three rates, about 0.85 on average, and predicted a ceiling near 1,180 requests a second. Then it ran k6 at increasing rates:

![Latency climbed well before the estimated ceiling, and blew up just past it](../images/ch25-knee.png)

The estimate was close, and a little high. At about 1,100 requests a second, two runs of three passed every threshold, and the third failed with p99s near 1 second. At about 1,210, all three runs failed, with p99s of 1 to 4 seconds. So the real knee, the rate where latency climbs steeply (Chapter 12), sat at about 93% of the predicted ceiling: the prediction ignored that k6 and Postgres take CPU from the same 4 cores, and that queues grow before 100%. Notice where latency started to climb: at 880 a second, 75% of the ceiling, the tag pages' p99 was already nearly four times what it was at low load.

Chapter 12 measured a lower knee, failing at `RATE=800`. Two things differed there. Telemetry (Chapter 11's traces and metrics) was on, which in this chapter's runs raised the app's CPU per request at `RATE=100` from 0.89 ms to 1.22 ms. And Grafana's container ran on the same 4 cores. With telemetry on but no Grafana, `RATE=800` passed here, so telemetry alone doesn't explain it; this chapter didn't test Grafana's share. Same code, different conditions, different ceiling: write the conditions down next to every number you measure.

## How this shows up at work

A design doc at most companies has a section on capacity, and reviewers read it before anything else. A good one lists its load parameters with their sources, separates measured numbers from guesses, and says which number would change the design if it were wrong. At L6, owning a feature across the stack includes owning that section: the estimate, the load test that checks it, and the dashboard that shows when the estimate stops being true.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, "Scalability", page 10-18: its subsections "Describing Load", page 11-13, "Describing Performance", page 13-17, and "Approaches for Coping with Load", page 17-18.
- **AlgoMaster** System Design Interviews: [Answering Framework for System Design Interviews](https://algomaster.io/learn/system-design-interviews/answering-framework) and [Capacity Estimation for System Design Interviews](https://algomaster.io/learn/system-design-interviews/estimation-cheatsheet). System Design: [Scalability](https://algomaster.io/learn/system-design/scalability), [Availability](https://algomaster.io/learn/system-design/availability) and [Latency vs Throughput vs Bandwidth](https://algomaster.io/learn/system-design/latency-vs-throughput).
- **Jordan has no life** (YouTube): [Systems Design 3.0 Is Here!](https://www.youtube.com/watch?v=A7xEG6smBAk), then, from the older series, [Google SWE teaches systems design | EP50: Approaching Interview Questions](https://www.youtube.com/watch?v=IY2EPjShgc4).
- **Free:** Google's SRE workbook, [Non-Abstract Large System Design](https://sre.google/workbook/non-abstract-design/), the method Google's SREs use to design with numbers. Marc Brooker's [Latency Sneaks Up On You](https://brooker.co.za/blog/2021/08/05/utilization.html), on why latency rises long before 100% busy.

**Go deeper:**

- **DDIA** chapter 1, "Reliability", page 6-10, and "Maintainability", page 18-22: the other two concerns that requirements cover.
- **AlgoMaster** System Design Interviews: [Expectations by Experience Level](https://algomaster.io/learn/system-design-interviews/expectations-by-level), [Types of System Design Interview Questions](https://algomaster.io/learn/system-design-interviews/question-types), [Must-Know Tradeoffs](https://algomaster.io/learn/system-design-interviews/tradeoffs), [Core Building Blocks for System Design Interviews](https://algomaster.io/learn/system-design-interviews/concepts) and [Diagramming Tips for System Design Interviews](https://algomaster.io/learn/system-design-interviews/diagramming-tips). System Design: [Reliability](https://algomaster.io/learn/system-design/reliability).
- **Jordan has no life:** [Choosing a Database for Systems Design: All you need to know in one video](https://www.youtube.com/watch?v=6GebEqt6Ynk), for step 4 of the method.
- **Free:** Jeff Dean's 2009 keynote, [Designs, Lessons and Advice from Building Large Distributed Systems](https://www.cs.cornell.edu/projects/ladis2009/talks/dean-keynote-ladis2009.pdf), with "Numbers Everyone Should Know" and a back-of-the-envelope comparison of two designs. Colin Scott's [Numbers Every Programmer Should Know By Year](https://colin-scott.github.io/personal_website/research/interactive_latency.html). The SRE book's [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/). Malte Ubl's [Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/). [Little's law](https://en.wikipedia.org/wiki/Little%27s_law) on Wikipedia, and Brendan Gregg's [USE method](https://www.brendangregg.com/usemethod.html), for finding which resource runs out.

## Lab

This lab stands alone, in Node, with no dependencies. You'll build a tested estimator and a script that checks an estimate document's arithmetic, measure what one request to the notes app costs, predict its ceiling, and find the real one with Chapter 12's load test. Then you'll estimate your own product. The folder is `labs/ch25-estimation/`:

- `estimate.mjs`: the estimator's functions, none written yet
- `check.mjs`: the checker, whose `check` isn't written yet; its command-line part is complete
- `cpu-seconds.mjs`: prints how many seconds of CPU some processes have used, complete
- `estimates/notes-app.md`, a worked estimate, and `estimates/template.md`, for yours
- `estimate.test.mjs` and `check.test.mjs`, the 16 tests, and `testdata/`, an estimate with a mistake in it

From the repo root, `cd labs/ch25-estimation` and run `node --test`. All 16 tests fail.

### Step 1: the estimator

Each function in `estimate.mjs` is one line or a short loop. Watch for one trap in `serversNeeded`: 0.7 has no exact binary form, so `245 / (350 * 0.7)` comes out 1.0000000000000002, and rounding that up asks for 2 servers where 1 is enough. Its comment says how to trim that noise first. It must also refuse a `targetUtilization` outside 0 to 1, because 70 in place of 0.7 would ask for 2 servers instead of 12. The comments say what each returns:

```js
// The utilization law: a resource with `units` workers (cores, connections) that each request uses for
// demandSeconds can serve at most units / demandSeconds requests a second. The lowest one is the ceiling.
// Return { perSecond, bottleneck }, where bottleneck is that resource's name. Throw a RangeError for an
// empty list, or for a resource whose units or demandSeconds isn't above 0.
export function maxThroughput(resources) {
  throw new Error('TODO: maxThroughput');
}
```

Write them one at a time, and run the tests for each as you go:

```bash
node --test --test-name-pattern="perSecond|storageBytes" estimate.test.mjs
```

Then write `model`, which composes them into one estimate for a product. Its comment lists the inputs and the eight results. Two of the results are easy to get subtly wrong: `storageBytes` counts writes, not reads, and `servers` sizes for the peak reads and writes together. Three inputs need a word. `hotFraction` sizes the cache by the 80/20 rule of thumb, that a fifth of what's read gets most of the reads; it counts a note read twice as two reads, so the cache it gives is an upper bound. `spares` are servers beyond what the peak needs, so one can fail or be deployed without overloading the rest. And `peakEgressBytesPerSecond`, egress, is the bytes a second the reads send out at the peak, which a network or CDN bill charges for.

<details><summary>Hint 1: parseQuantity</summary>

One regular expression does it: a number that may have a decimal point, and commas only between groups of three digits, then optional spaces, an optional prefix from `SCALE`'s keys, an optional `B`, and an optional `/s`. Use the `i` flag, so `kB` and `KB` both work, and look the prefix up lowercased. The `i` flag lets a lowercase `b` match too, so capture it, and throw when it's lowercase: `Mb` means megabits, an eighth of `MB`. Remove every comma before `Number(...)`. A text such as `1,5 TB` must not match: in much of Europe it means 1.5 TB, and without its comma it would be 15.

</details>

<details><summary>Hint 2: formatBytes</summary>

Start at bytes: divide by `1000 ** i`, and round with `Number((n / 1000 ** i).toPrecision(3))`. That turns 55.5555 into 55.6, and 2.00 into 2. Step up a unit while the rounded number is 1,000 or more, stopping at PB. Round before you choose the unit: 999,600 bytes is 999.6 KB, which rounds to 1,000 KB, so it shows as 1 MB.

</details>

### Step 2: the checker

An estimate is a document people read, with its arithmetic in it. `check.mjs` reads a document's JSON block, recomputes every claim from its inputs with your `model`, and flags any claim more than 10% off. Write `check`:

```js
// One row per claim: { name, claimed, computed, ok }, plus a `problem` when the claim can't be checked.
// A claim is either a number or a string for parseQuantity. It's ok when it's within TOLERANCE of the
// model's number: |claimed / computed - 1| <= TOLERANCE, or, when the model's number is 0, when it's 0
// too. Trim the difference to 12 significant digits first, as serversNeeded does: 11 / 10 - 1 comes out
// 0.10000000000000009, and 11 is exactly 10% over 10. Two kinds of claim can't be compared, and must
// not stop the others from being checked:
// - A name that isn't one of model()'s own results (Object.hasOwn): ok: false, computed: null and
//   problem: `no such estimate: <name>`.
// - A string that parseQuantity can't read: ok: false, the model's number as computed, and its error's
//   message as problem.
export function check(markdown) {
  throw new Error('TODO: check');
}
```

Then check the worked example, which should pass, and the one in `testdata/`, which shouldn't:

```bash
node check.mjs estimates/notes-app.md
node check.mjs testdata/forgot-the-peak.md
```

The command also names every result you haven't claimed, and fails when there are no claims at all. Check the count of servers by hand: 11 is within 10% of 12, so an estimate that forgets the spare still passes.

Read `estimates/notes-app.md` in full. Its assumptions table gives a reason for every input, and its last section says what the numbers change in the design. That last section is the reason to estimate at all.

### Step 3: measure what one request costs

You need Chapter 12's setup: the end-of-Chapter-13 app, the seeded `notes_load` database, Redis, and k6. Start the app and the worker against `notes_load` as Chapter 12 did, but without `OTEL_EXPORTER_OTLP_ENDPOINT`, as one Node process: `node server.mjs`, not the supervisor or Compose.

Run k6 at a low rate, and take two snapshots of CPU time 30 seconds apart in the middle of the run, after its 50 sign-ins have finished. Each `label=` argument names what to measure, by process id or by command name. `pgrep -f` finds the app's id from its command line, and `postgres=postgres` adds up every process named `postgres`, since Postgres runs one per connection. With `--since`, `cpu-seconds.mjs` prints the CPU seconds each label used after the first snapshot. From `notes-app/`:

```bash
k6 run -q -e RATE=100 -e DURATION=90s load/notes.js > /tmp/k6-100.txt &
sleep 25
APP=$(pgrep -f "node server.mjs")
node ../labs/ch25-estimation/cpu-seconds.mjs app=$APP postgres=postgres k6=k6 > /tmp/before.json
sleep 30
node ../labs/ch25-estimation/cpu-seconds.mjs --since /tmp/before.json app=$APP postgres=postgres k6=k6
wait
```

In those 30 seconds, k6 sent 30 × (100 + 10 + 0.2) = 3,306 requests: 100 reads and 10 writes a second, and an import every 5 seconds. Divide each label's CPU seconds by that. The reference's sandbox printed `{"app":2.93,"postgres":4,"k6":2.32}`: 0.89 ms of app CPU, 1.2 ms of Postgres CPU and 0.70 ms of k6's own per request. Runs at 200 and 400 gave 0.82 to 0.83 ms for the app, so the cost per request barely depends on the rate, as the utilization law assumes.

Now predict, back in `labs/ch25-estimation/`. Feed your demands to `maxThroughput`, with the app's one thread and your machine's cores for Postgres. `os.availableParallelism()` in Node tells you how many cores you have:

```bash
node -e "import('./estimate.mjs').then((m) => console.log(m.maxThroughput([
  { name: 'app', units: 1, demandSeconds: 0.00089 },
  { name: 'postgres', units: 4, demandSeconds: 0.0012 },
])))"
```

Use your own numbers. With the reference's numbers from this run, it prints a ceiling of about 1,124 requests a second, with the app as the bottleneck. The average of its runs at three rates, 0.85 ms, gives the 1,180 the lesson uses. k6 and Postgres share the same machine's cores, so on a laptop the real ceiling can be lower: write down that the prediction ignores this.

### Step 4: find the real knee

From `notes-app/` again, run k6 at rising rates, a minute each, and note the p99s and whether the thresholds pass. Start well below your prediction, and step up past it:

```bash
for R in 200 400 600 800 1000 1100 1200; do
  echo "RATE=$R"; k6 run -q -e RATE=$R -e DURATION=1m load/notes.js 2>&1 | grep -E "p\(99\)=|dropped_iterations|crossed"
done
```

Remember that `RATE` counts reads: the requests in all are about 1.1 × `RATE`. Repeat the two rates around the failure: near the knee, runs swing. Fill in this table in your write-up, and compare the knee with your prediction:

| `RATE` | Requests a second in all | Tag pages p99 | Thresholds |
| --- | --- | --- | --- |
| 200 | 220 |  |  |
| ... |  |  |  |

In the reference's runs, two of three runs passed every threshold at `RATE=1000`, about 1,100 requests a second, and all three failed at `RATE=1100`, about 1,210. The prediction of about 1,180 was a little high.

### Step 5: estimate your own product

Copy the template, and pick a product you know, or a feature you work on:

```bash
cp estimates/template.md estimates/my-product.md
```

Fill in the assumptions table first, with a reason for every input. Then work out each claim by hand, on paper, before you add it to the JSON block: the checker is there to catch slips, not to do the arithmetic for you. Run `node check.mjs estimates/my-product.md` until every line says `ok` and no result is left without a claim, then write the last section: which numbers change the design, and which input, if it were wrong, would change it most.

## Break it

1. **Forget the peak factor.** `testdata/forgot-the-peak.md` claims the day's averages as the peak. `node check.mjs testdata/forgot-the-peak.md` prints `WRONG peakReadsPerSecond: you wrote 2315, the model says 6,944` and exits with 1. Servers sized for 2,315 a second would be about a third of what the busiest hour needs.
2. **Forget the copies.** In a copy of `estimates/notes-app.md`, claim `"storageBytes": "73 TB"`, the data before replication. The checker prints `WRONG storageBytes: you wrote 73 TB, the model says 219 TB`. Replicas, backups and indexes each multiply storage, and they're the easiest inputs to leave out.
3. **Measure the whole run.** Take the first snapshot before starting k6 with `-e RATE=100 -e DURATION=1m`, and the second after it ends. Give both only the `app` and `postgres` labels: k6 isn't running then, and `cpu-seconds.mjs` stops with `no process matches k6=k6`. The reference then measured 12.8 seconds of app CPU for 6,714 requests, 1.9 ms each, more than twice the 0.85 ms its windows gave, and a predicted ceiling of about 525 requests a second. Most of the difference is the 50 sign-ins in k6's setup. Each checks a password with scrypt, which is slow on purpose (Chapter 6): on their own, the 50 cost about 4.5 seconds of CPU, 90 ms each. Measure in a window of steady load.
4. **Run past the ceiling.** At `RATE=1200`, k6 prints `level=error msg="thresholds on metrics 'http_req_duration{name:GET /notes/:id}, http_req_duration{name:GET /notes?limit}, http_req_duration{name:GET /notes?tag}, http_req_duration{name:POST /notes}' have been crossed"` and exits with 99. In the reference's run, every p99 was over 2 seconds, and k6 dropped 20,214 iterations, because its virtual users were all waiting for answers. Past the ceiling, the queue grows for as long as the load lasts.

## Check

**1. About how many requests a second is 50 million a day? And at a peak factor of 3?**

<details><summary>Answer</summary>

50,000,000 ÷ 86,400 ≈ 580 a second on average. With a day as about 10^5 seconds, the quick version is 500. At a peak factor of 3, about 1,700 a second.

</details>

**2. A service handles 3,000 requests a second, and each takes 40 ms. How many are in progress at once, and what does that number size?**

<details><summary>Answer</summary>

By Little's law, 3,000 × 0.040 = 120 requests in progress at any moment. That's the number of things that must exist to hold them: connections in a pool, threads, sockets, or slots in an in-flight limit. If each request holds a database connection for its whole 40 ms, a pool of 20 can't keep up at all. By the utilization law, 20 connections held for 40 ms each serve at most 20 / 0.040 = 500 requests a second, a sixth of the 3,000 arriving, so the queue for a connection grows every second until requests time out. Holding 120 at once takes at least 120 connections, plus headroom, or less time on each connection.

</details>

**3. Your measurements say one server's ceiling is 1,000 requests a second. Why plan for about 700, not 1,000?**

<details><summary>Answer</summary>

Because latency rises long before a resource is 100% busy. With requests arriving at random, and their work varying at random too, the average wait is about ρ / (1 − ρ) times the average service time. At 70% busy, that's about 2.3 times as long as the work itself, at 90% about 9 times, and at 100% the queue grows without end. Running at about 70% keeps p99 within a few times its low-load value, and leaves room for a bad minute, a slow dependency, or a server lost in a deploy.

</details>

**4. You claimed 219 TiB where the model says 219 TB, and the checker passed it. Why, and when would the same mistake fail?**

<details><summary>Answer</summary>

219 TiB is 219 × 2^40 bytes, about 240.8 TB, which is 9.95% over 219 TB: just inside the checker's 10%. The gap between powers of 1,024 and 1,000 grows with each prefix: 2.4% at K, 7.4% at G, 10% at T and 12.6% at P. The same mix-up fails at PB, and it fails at TB too as soon as another small slip adds to it.

</details>

**5. Twitter's peak was 12,000 new tweets a second, yet timelines were the hard part. Which load parameter decided its design, and why isn't it requests a second?**

<details><summary>Answer</summary>

Fan-out: how many followers each tweet reaches. Writing each tweet into every follower's timeline turned 4,600 tweets a second into about 345,000 timeline writes, and a user with 30 million followers turns one tweet into 30 million writes. Requests a second hid that: the cost of one request depended on who sent it. That's why an estimate names its load parameters for the system at hand, instead of reusing a generic list.

</details>

## Hard problems

**1. Put queueing into the model.** Add `waitSeconds(utilization, serviceSeconds)` to `estimate.mjs`, from the ρ / (1 − ρ) formula, and use it to predict the average latency of tag pages at each rate you ran in Step 4, from their latency at `RATE=100`. Done when your write-up has a table of predicted and measured averages at five rates (k6's `avg`: the formula gives a mean, not a median), and says where the model stops matching and why: the app isn't one simple queue, and Postgres shares its cores.

**2. Predict three copies.** Use `maxThroughput` to predict the ceiling of Chapter 13's stack: three app copies, Postgres, Redis and nginx on one machine, which all share its cores. Measure nginx's demand too. Then load-test it, with k6 against port 8080. Done when your prediction is within 25% of the measured knee, or your write-up names the resource that made them differ, with the numbers that show it.

**3. A non-abstract design.** Work through the SRE workbook's [Non-Abstract Large System Design](https://sre.google/workbook/non-abstract-design/) chapter with your own estimator: redo its estimates for one stage, as an estimate document if the model fits, or with the functions directly if it doesn't. Done when your numbers match the chapter's within 10%, or your write-up says which assumption differs.

**4. Three interview estimates.** Pick three problems from AlgoMaster's System Design Interviews, such as [Design YouTube](https://algomaster.io/learn/system-design-interviews/design-youtube), [Design WhatsApp](https://algomaster.io/learn/system-design-interviews/design-whatsapp) and [Design URL Shortener](https://algomaster.io/learn/system-design-interviews/design-url-shortener). Before reading each one, write its estimate as a document in `estimates/`, with a reason for every input. Done when all three pass `node check.mjs`, and each has a "What the numbers change" section that you then compare with the lesson's design.

**5. Puzzle: nines and tails.** A request to your service calls three other services in a row, each available 99.9% of the time, and your service is too. What availability can the whole request count on? Then: a page fans out to 100 backend calls in parallel, each with a p99 of 10 ms. What share of pages wait more than 10 ms? Done when you can show both calculations, and say what each suggests changing.

<details><summary>Answer</summary>

Calls in a row multiply, if their failures are independent: 0.999^4 ≈ 0.996, about 99.6%, or about 35 hours down a year instead of 8.8. That's also the worst case: if the four never fail at the same time, the request fails 4 × 0.1% = 0.4% of the time, so it's up 99.6% again. Failures that overlap do better, up to 99.9% when all four always fail together, but you can't plan on that. To do better, make dependencies optional, so the request can be served without them, or call two replicas, either of which will do. If their failures were independent, both would be down together only 0.1% × 0.1% of the time; shared causes, such as one bad deploy, often make them fail together. For the fan-out, each call is fast with probability 0.99, so all 100 are fast with probability 0.99^100 ≈ 0.366, and 63% of pages wait on at least one slow call. That's tail latency amplification (Ref: DDIA: chapter 1 page 16). Fixes include fewer calls per page, and hedged requests: send a second copy of a call that's slower than its p95, and take whichever answers first.

</details>

## Write-up

In `notes/ch25.md`, write three things. First, your Step 4 table, with your predicted ceiling next to the knee you measured, and the conditions of both. Second, the input your own product's estimate is most sensitive to, and how you'd measure it instead of guessing. Third, in three sentences, why a capacity plan runs servers at about 70%.

## At work

For a feature you own or know well:

1. Write its load parameters, and estimate its peak requests a second and its storage growth a year, from the top down.
2. Compare them with your team's dashboards: the real peak, and the real growth. Note which input was furthest off, and why.
3. Find the capacity section of a recent design doc on your team, and check its arithmetic the way `check.mjs` does.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
