# 11 · Observability

Your app starts reporting what it does: a structured log line, a trace and a set of metrics for every request, with one trace id joining the log line to the trace. You'll build them with OpenTelemetry, an open standard for recording and sending all three, and look at them in Grafana, an open-source dashboard tool, on your laptop. Then you'll use them to answer "why was that request slow?" without adding a single `console.log`.

## You already have DevTools

In the browser, you open DevTools when something is slow. A server has no DevTools, and it serves thousands of people at once, so it has to record what you'll want to know before anyone asks (Ref: DDIA: chapter 1 page 10). Those records come in three kinds, called signals, and you've used each of them from the browser side:

| In the browser | On the server | The question it answers |
| --- | --- | --- |
| `console.log` | A **log line**: one JSON object per event | What happened to this one request? |
| The Network tab's waterfall | A **trace**: one span per step, nested, with its timing | Where did this request spend its time? |
| Web Vitals in a dashboard, such as p75 LCP | **Metrics**: counts and histograms, by route | How is the whole service doing, now and over weeks? |

A trace id, a random number that stands for one request, joins them. Every log line written during a request carries that request's trace id, so a slow line in the logs leads straight to its trace. Metrics don't carry trace ids, because one number sums up thousands of requests. Metrics answer "how many, how fast, how often" for the whole service, and you search the logs and traces by route and time to find examples. In the picture, Tempo is the database that keeps this lab's traces, and Prometheus the one that keeps its metrics.

![One request, three signals: a trace id joins the first two](../images/ch11-request-signals.png)

The first 3 ms of this real request have no span of their own, only the request's: that's mostly the sign-in check, which this lab doesn't trace. Time without a span shows up as a gap in the waterfall, and a gap is a question to ask.

## Structured logs

Chapter 3's log line, `GET /health 200 1.2ms`, is for a person reading a terminal. A structured log line is the same event as one JSON object on one line, for a machine to search:

```json
{"time":"2026-12-16T11:32:23.319Z","severity":"INFO","message":"GET /notes/770e… 200 7.1ms","method":"GET","route":"/notes/:id","status":200,"latencyMs":7.1,"trace_id":"0f9089991c568ffa1916981581381d08","span_id":"2db23948ee98a861"}
```

Cloud Run sends what your app writes to stdout into Cloud Logging, Google Cloud's searchable log store. It reads `severity` and `message` from each JSON line, and keeps the other fields under `jsonPayload`, for queries such as `jsonPayload.latencyMs > 500`. That's why the old text line survives as `message`: people still read it, and Chapter 3's log test still finds it. Chapter 5's Hard problem 5 was a first pass at this; this chapter does it properly, with levels and trace ids.

`severity` is the line's level. DEBUG is detail for hunting a bug, INFO is routine, WARNING is something odd that the app coped with, and ERROR is a failure someone should look into. A logger has a minimum level, here INFO, and drops every line below it.

Three rules keep logs useful:

- **One event per line.** A stack trace printed over 20 lines becomes 20 log entries. Put it in a field instead.
- **Errors need care.** `JSON.stringify(new Error('boom'))` is `{}`, because an Error's message and stack aren't enumerable. Copy them into a plain object. Some errors have no message at all. `localhost` can stand for two addresses, and when both refuse a connection, Node throws an `AggregateError` with an empty message and a `code`, `ECONNREFUSED`. So fall back to the code. `JSON.stringify` also throws on a BigInt, or on an object that contains itself, so pass plain values.
- **No secrets.** Never log passwords, tokens or whole cookies (Chapter 7, Hard problem 4), nor request bodies or people's email addresses: a user id is enough. Logs get copied to more places, and kept longer, than your database. Your own request log bends this rule: it logs the whole URL, so Chapter 6's sign-in callback writes Google's one-time code into it. That code works once, and only with your client secret and PKCE verifier, but strip query strings from logged URLs wherever one could carry a secret.

## Traces and spans

A **span** is one timed step: a name, a start and an end, attributes such as the route and status code, a status that says whether it failed, and the id of its parent span. A **trace** is the tree of spans that one request made, across every process it touched.

Inside one process, the hard part is knowing which span is current, so that a new span gets the right parent. Node runs every request on one thread, and they take turns: while Ada's request waits for Postgres, Bob's code runs. A global variable for the current span would hold Bob's by the time Ada's request resumes.

So OpenTelemetry keeps it in a **context**, a small object that follows each chain of async calls, using Node's `AsyncLocalStorage`. Whatever you start inside `context.with(...)` sees that context, through every `await` and callback. It works like React context, but for async calls instead of components. Call `next()` outside it, and a store call finds no current span. Its span has no parent, so it starts a trace of its own.

Here are those two requests, taking turns. At step 5, ask each column on the right whose span Ada's `store.get` goes under.

![One thread, two requests: a global variable forgets whose turn it is](../images/ch11-context.png)

*[Click here to play with this interaction](../assets/ch11-context/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a3d4119d-a853).*

Between processes, the trace travels in a header. The W3C Trace Context standard defines `traceparent`, as in `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`: a version, the trace id, the caller's span id, and a flag that says whether it's sampled. A busy service cannot keep every trace, so it samples: it keeps some traces and drops the rest. The decision is made once, where the trace starts, and this flag carries it, so every service keeps or drops its spans together. This lab keeps every trace, which is the SDK's default. A server that receives a `traceparent` continues the caller's trace instead of starting a new one. On a public server that caller can be anyone, so an edge you control usually sets the header itself. Cloud Run does, and it samples at most one request every 10 seconds per instance. There, most requests have a trace id in the log and no trace.

This lab creates spans by hand: one for each request, from Express middleware, and one for each store call, from a wrapper like Chapter 8's cache. OpenTelemetry can also do this for Express, pg and Redis by itself, by swapping their functions for wrapped ones as Node loads them, which is called auto-instrumentation. For ES modules, that takes a loader hook, a function Node calls for every module it imports. So it's Hard problem 2, after you know what a span is.

## Metrics, histograms and cardinality

A metric is a number recorded over time, with a few labels. A label is a name and a value, such as `http.route` and `/notes/:id`, so a query can pick one route or compare them all. Prometheus, the database that keeps this lab's metrics, says label; OpenTelemetry, and so the lab's code, says attribute. Three kinds cover nearly everything:

| Kind | Goes | Example in this lab |
| --- | --- | --- |
| Counter | Only up | `notes.cache.hits` |
| Gauge | Up and down | `notes.queue.depth`, labeled by state |
| Histogram | Counts values into buckets, such as up to 5 ms, then 5 to 10 ms | `http.server.request.duration`, in seconds |

Google's SRE book names four signals to watch for any service, the **four golden signals**: latency, traffic, errors and saturation. The request histogram gives the first three: its values are latency, its count is traffic, and its status-code label separates errors. Saturation is how full the service is, such as a CPU at 90%, or all 10 database connections in use. Queue depth is this lab's sign of it: when jobs pile up, the workers are full.

**Histograms estimate percentiles.** In Chapter 8 you kept every latency and computed an exact p99. A histogram keeps only a count per bucket, so Prometheus estimates p99 by assuming values spread evenly inside the bucket where p99 falls. Say 100 requests came in: 60 took up to 5 ms, 35 took 5 to 10 ms, and 5 took 10 to 25 ms. The histogram keeps only 60, 35 and 5. The 99th fastest request is the 4th of the 5 in the last bucket, so Prometheus answers 10 + 4/5 × 15 = 22 ms. The true p99 could be anything from 10 to 25 ms.

The picture draws that guess. Drag from p95 to p99: the answer more than doubles, from 10 to 22 ms, on the word of four requests.

![A histogram knows the bucket, and guesses the place inside it](../images/ch11-histogram.png)

*[Click here to play with this interaction](../assets/ch11-histogram/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a3d4119d-a853).*

The buckets decide how good that guess is. OpenTelemetry's default buckets end at 0, 5, 10, 25 and so on up to 10,000, which suits milliseconds. Record seconds with them, and every request lands in the bucket from 0 to 5. In this lab's sandbox, 300 reads that took about 2 ms each were reported with a p99 of 4.95 seconds. With OpenTelemetry's recommended HTTP buckets, starting at 5 ms, the same reads were reported at 5.0 ms: the right scale, though still a guess at the top of the first bucket, where nearly all of them fell. For an app this fast, buckets at 1 and 2.5 ms would sharpen it. A histogram can also keep **exemplars**, the trace ids of a few sample requests in each bucket, which lead from a slow bucket to a real trace. Prometheus and Grafana can show them, but the OpenTelemetry JavaScript SDK this lab uses doesn't record them.

**Histograms add up; percentiles don't.** You can't average the p99 of three copies of the app into one p99. Say copy A answered 990 requests in 10 ms each, and copy B 10 requests in 1 second each. Their p99s, 10 ms and 1,000 ms, average 505 ms. Yet 990 of the 1,000 requests took 10 ms, so the real p99 is 10 ms. You can add their bucket counts, then take the percentile of the sum, which is what the queries below do (Ref: DDIA: chapter 1 page 16).

**Every label value makes a time series.** A time series is a list of values with their times, and Prometheus keeps one for each distinct combination of a metric's labels. The number of combinations is the metric's **cardinality**. Label by route, `/notes/:id`, and the duration histogram has a few dozen, one for each method, route and status code seen together. Each is stored as 17 series: 15 bucket counts (the last, +Inf, has no upper limit), a sum and a count. So 36 combinations make 612 series. Label by URL, and 200,000 notes make 3.4 million, and the count keeps growing until the metrics store runs out of memory. OpenTelemetry's SDK has a safety net: past 2,000 label combinations for one metric, it merges the new ones into a single series labeled `otel.metric.overflow`. That protects the store, but your routes get lost in it too. Keep user ids, note ids and raw URLs out of metric labels; they belong in logs and spans.

**Export counts, not ratios.** The cache exports hits and misses as counters. A dashboard divides them over any window it likes. A hit rate computed inside the app can't be combined across copies, or recomputed for the last 5 minutes. One copy with 90 hits in 100 reads and another with 1 in 2 average 70%, but together they hit 91 times in 102 reads, which is 89%.

These are the queries you'll run in Grafana. Prometheus renames OpenTelemetry's metrics on the way in: dots become underscores, the unit is added (`_seconds`), and counters end in `_total`. PromQL is the query language of Prometheus, the metrics database inside the Grafana stack. `rate(x[5m])` turns a counter, which only goes up, into its average increase per second over 5 minutes. A histogram is stored as one counter per bucket, labeled `le`, for "less than or equal", with the bucket's upper bound. Each counter includes the smaller buckets too: in the example above, the one for 10 ms holds 95. `sum by (le)` adds each bucket across copies, and with `http_route` in the list, each route keeps its own sums. `histogram_quantile` then estimates the percentile from them. Braces pick series by label, and `=~` compares with a regular expression, so `5..` is any status from 500 to 599.

| Question | PromQL |
| --- | --- |
| p99 latency by route, last 5 minutes | `histogram_quantile(0.99, sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket[5m])))` |
| Requests per second that failed with a 5xx | `sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))` |
| Cache hit rate | `sum(rate(notes_cache_hits_total[5m])) / (sum(rate(notes_cache_hits_total[5m])) + sum(rate(notes_cache_misses_total[5m])))` |
| Jobs waiting in the queue | `max by (state) (notes_queue_depth)` |

Read the first query from the inside out, like nested function calls. Press **Back** to its innermost layer, then follow the two copies from above through it with **Next**.

![The query adds the copies first, and takes the percentile last](../images/ch11-p99-query.png)

*[Click here to play with this interaction](../assets/ch11-p99-query/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a3d4119d-a853).*

The last query uses `max`, not `sum`, because every copy of the app reports the same queue. Chapter 13 runs three copies, and summing would count each waiting job three times.

## OpenTelemetry, and where the data goes

OpenTelemetry is a vendor-neutral standard: an API your code calls, an SDK that batches and exports what it records, and a protocol for sending it, OTLP, the OpenTelemetry Protocol. It also fixes the names, such as `http.route`, so that every tool reads your data the same way. Those names are its **semantic conventions**. They ask for a little more than this lab records, such as `url.scheme`, and `error.type` on a 5xx. OpenTelemetry came from a merger of two earlier projects, OpenTracing and OpenCensus, and the second of those grew out of Google's own Census library. In JavaScript, its traces and metrics have been stable for years. Its logs became stable only with version 3, in October 2026, and the packages that send them are still marked experimental. So this lab writes logs as JSON to stdout, where Cloud Run and Docker already collect them.

On your laptop, one container plays the whole backend. A **container** is a program running with its own private files and network. It's started from an **image**, a package that holds everything the program needs. Chapter 13 takes both apart. Grafana's `otel-lgtm` image runs an OpenTelemetry Collector, which receives OTLP on port 4318 and passes each kind of data to its store: Prometheus for metrics, Tempo for traces, Loki for logs. Grafana shows all three on port 3000. Loki gets nothing from this lab, because your log lines go to stdout. Your app sends spans in batches and metrics every 10 seconds.

At Google, tracing began with Dapper, whose 2010 paper is in the reading below. It introduced the model this chapter uses: one trace id for every span, a parent id on each span, and sampling to keep the cost low. Metrics live in [Monarch](https://research.google/pubs/monarch-googles-planet-scale-in-memory-time-series-database/), Google's own time series database. Your team's dashboards and traces come from systems built on the same ideas.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, section "Reliability", subsection "Human Errors", page 9-10, on detailed monitoring, which other fields of engineering call telemetry. Then section "Maintainability", subsection "Operability: Making Life Easy for Operations", page 19-20.
- **The SRE book**: [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/), which defines the four golden signals.
- **AlgoMaster** System Design: [Three Pillars of Observability](https://algomaster.io/learn/system-design/three-pillars-observability), [Logging Best Practices](https://algomaster.io/learn/system-design/logging), [Metrics and Instrumentation](https://algomaster.io/learn/system-design/metrics-instrumentation) and [Distributed Tracing](https://algomaster.io/learn/system-design/distributed-tracing). API Design: [API Observability: Logs, Metrics, and Tracing](https://algomaster.io/learn/api-design/api-observability-logs-metrics-and-tracing).
- **Free:** OpenTelemetry's [Observability primer](https://opentelemetry.io/docs/concepts/observability-primer/), and the W3C's [Trace Context](https://www.w3.org/TR/trace-context/) standard, which defines `traceparent`.

**Go deeper:**

- **AlgoMaster** System Design: [Alerts and Monitoring](https://algomaster.io/learn/system-design/alert-monitoring) and [Log Aggregation](https://algomaster.io/learn/system-design/log-aggregation). Microservices: [Distributed Tracing](https://algomaster.io/learn/microservices/distributed-tracing) and [Metrics, Health Checks, and Monitoring](https://algomaster.io/learn/microservices/metrics-health-checks-monitoring). API Design: [SLIs, SLOs, and Error Budgets](https://algomaster.io/learn/api-design/slis-slos-and-error-budgets).
- **Free:** [Dapper, a Large-Scale Distributed Systems Tracing Infrastructure](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/), Google's tracing paper. The SRE book's [Practical Alerting from Time-Series Data](https://sre.google/sre-book/practical-alerting/), on Borgmon, the Google monitoring system that inspired Prometheus.
- **Free:** Prometheus on [histograms and summaries](https://prometheus.io/docs/practices/histograms/), OpenTelemetry's [semantic conventions for HTTP metrics](https://opentelemetry.io/docs/specs/semconv/http/http-metrics/), where the bucket boundaries come from, Google Cloud on [structured logging](https://cloud.google.com/logging/docs/structured-logging), and OpenTelemetry's [JavaScript docs](https://opentelemetry.io/docs/languages/js/).
- **Jordan has no life** (YouTube): [Google Dapper](https://www.youtube.com/watch?v=x-0gZiR2yqg), a walk through the tracing paper above, and [How are Time Series Databases SO FAST?](https://www.youtube.com/watch?v=fUpYLwzGtW0), on where metrics end up.

## Lab

This chapter needs Docker, the tool that runs containers, for Grafana's stack, so install it now. Containers need Linux, so on a Mac they run inside a small Linux virtual machine. Docker Desktop is an app that sets all of that up. Colima is a free command-line tool that runs the machine, and you use it with Homebrew's Docker tools. Pick one, not both; this book assumes Colima:

```bash
brew install colima docker docker-compose docker-buildx
colima start
```

Homebrew also installed two plugins for the `docker` command, and Chapter 13 needs both: Compose, which starts several containers from one file, and Buildx, which builds images. Tell Docker where they are, by adding `cliPluginsExtraDirs` to `~/.docker/config.json`. `colima start` has probably made that file already, with a `currentContext` entry that points `docker` at Colima. Keep that entry, and add the new one after a comma. If there's no file, create it with just this. The folder starts with what `brew --prefix` prints (`/opt/homebrew` on Apple silicon, `/usr/local` on Intel Macs):

```json
{
  "cliPluginsExtraDirs": ["/opt/homebrew/lib/docker/cli-plugins"]
}
```

Then `docker compose version` prints a version, and `docker run --rm hello-world` downloads a tiny image and prints `Hello from Docker!`. If you see `failed to connect to the docker API` instead, Docker's background service, its daemon, isn't running: run `colima start`. You'll need that after restarting your Mac, too.

Now, from the repo root:

```bash
cp -R starters/ch11/. notes-app/
cd notes-app
npm install @opentelemetry/api@1.10 @opentelemetry/sdk-trace@3.1 @opentelemetry/sdk-metrics@3.1 @opentelemetry/context-async-hooks@3.1 @opentelemetry/core@3.1 @opentelemetry/resources@3.1 @opentelemetry/exporter-trace-otlp-http@0.302 @opentelemetry/exporter-metrics-otlp-http@0.302
npm test
```

The versions are pinned to the ones this lab was tested with: OpenTelemetry's JavaScript packages move fast, and version 3 renamed several of them. The copy adds four files and replaces none:

- `telemetry.mjs`, the starter, with stand-ins so the app keeps running while you build it
- `otel.mjs`, which starts OpenTelemetry for a process, and is complete
- `test/ch11.test.mjs`, the 11 new tests
- `test/telemetry.mjs`, which gives each test in-memory exporters, so the tests need no Grafana and no network

All 85 earlier tests still pass, and the 11 new ones fail. Run only the new ones with `node --test test/ch11.test.mjs`: Steps 1 to 5 bring them to 2, 4, 8, 10 and 11 passing. One of them uses Redis, through its own key prefix.

`telemetry.mjs`, the starter:

```js
import { context, propagation, trace, SpanKind, SpanStatusCode } from '@opentelemetry/api';

// Severity names that Cloud Logging understands, from least to most serious.
const SEVERITIES = ['DEBUG', 'INFO', 'WARNING', 'ERROR'];

// Histogram buckets in seconds, from OpenTelemetry's HTTP conventions. The SDK's default buckets
// (0, 5, 10, 25 ... 10000) are meant for milliseconds: in seconds, every request lands below 5.
export const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];

// TODO: structured logs. Return { debug, info, warn, error }; each takes (message, fields = {}) and
//   calls write() with ONE line of JSON: { time: now().toISOString(), severity, message, ...fields }.
//   - severity is DEBUG, INFO, WARNING (for warn) or ERROR. Drop anything below level.
//   - A field can't replace time, severity or message.
//   - An Error, in any field, becomes { name, message, stack }: JSON.stringify(new Error('x')) is '{}'.
//     Add its code, cause and errors when it has them. If its message is empty, use its code: when every
//     address of a host refuses a connection, Node throws an AggregateError with no message.
//   - Inside a span, add trace_id and span_id from trace.getActiveSpan()?.spanContext(), when
//     trace.isSpanContextValid() says it's a real one.
export function createLogger({ write = (line) => process.stdout.write(`${line}\n`), level = 'INFO', now = () => new Date() } = {}) {
  const text = (message) => write(message); // a stand-in, so the app keeps running while you build this
  return { debug: text, info: text, warn: text, error: text };
}

// TODO: Express middleware that gives every request one span, one histogram point and one log line.
//   Once, outside the middleware: a histogram named http.server.request.duration, with unit 's' and
//     advice: { explicitBucketBoundaries: DURATION_BUCKETS }.
//   For each request:
//   - Continue the caller's trace: propagation.extract(context.active(), req.headers) gives the parent.
//   - Start a span with tracer.startSpan(req.method, { kind: SpanKind.SERVER, attributes }, parent),
//     with attributes 'http.request.method' and 'url.path' (req.path).
//   - Call next() inside context.with(trace.setSpan(parent, span), ...), so everything the request
//     does runs inside its span.
//   - On res 'close', which fires once the response is sent, and also when the client hangs up
//     first. ('finish' fires only for a sent response: abandoned requests would leave no trace. And
//     req's own 'close' fires as soon as the request's body has been read.)
//     - res.writableFinished is true once Node has handed over the whole response, and false if the
//       client gave up before that.
//     - The route is req.baseUrl + req.route.path, such as /notes/:id. There's no route for a 404, or
//       for a request refused before its route ran, such as a 401.
//     - Use 'http.request.method', 'http.response.status_code' and, when there's a route, 'http.route'
//       as attributes: set them on the span, and record the duration in SECONDS with them.
//       Never the raw URL: every note id would become its own time series.
//       If the client gave up, no status code was sent: use 'error.type': 'aborted' in its place.
//     - Rename the span to "GET /notes/:id". Set status ERROR for a 5xx or an abandoned request,
//       but not for a 4xx, which is the client's mistake.
//     - Log inside context.with(the span's context, ...): when the client hangs up, 'close' comes
//       from the socket, outside the request's context. A sent response logs at INFO, with the
//       Chapter 3 text line as the message, "GET /health 200 1.2ms", and fields method, path, route,
//       status and latencyMs (a number). An abandoned one logs at WARNING, "GET /notes/... aborted
//       50.2ms", with aborted: true in place of status. Read req.path when the request arrives:
//       inside app.use('/notes', ...), Express cuts '/notes' off it.
//     - End the span.
export function requestTelemetry({ tracer, meter, logger }) {
  return (req, res, next) => next();
}

// TODO: for the app's error handler. Record err on the active span (recordException), set its status
//   to ERROR, and log at ERROR with the error in a field named error.
export function reportError({ logger }, err) {
  logger.error(err.stack);
}

// TODO: return an object with the same properties as target, in which every method call is a span
//   named "<prefix>.<method name>", such as store.get. tracer.startActiveSpan(name, async (span) => ...)
//   makes the span current, so calls inside it become its children. If the call throws, record the
//   exception, set status ERROR, and throw it again. Always end the span. Keep the arguments out of
//   it: a note's body has no place in a trace. The wrapped methods return promises, so use this on
//   objects whose methods are async, like a store.
export function traceCalls(target, { tracer, prefix }) {
  return target; // a stand-in: no spans yet
}

// TODO: metrics read at every collection, from the cache's stats() and the queue's depth().
//   - cache (optional): observable counters notes.cache.hits, notes.cache.misses and notes.cache.errors.
//     meter.addBatchObservableCallback() reads stats() once for all three. Export the counts, not the
//     hit rate: a dashboard computes the rate over any time window from the counts.
//   - queue (optional): an observable gauge notes.queue.depth, with one value per state from
//     await queue.depth(), and the attribute { state }.
export function registerAppMetrics({ meter, cache = null, queue = null }) {}
```

### Step 1: structured logs

Write `createLogger`. The first test passes a fixed clock, so its expected output is exact. The second runs a span, and expects the log lines inside it to carry that span's ids.

### Step 2: a span, a histogram point and a log line per request

Write `requestTelemetry`, then use it in `app.mjs`. `createApp` takes a seventh option, `telemetry = null`, an object `{ tracer, meter, logger }`. The tracer starts spans, the meter makes counters, gauges and histograms, and the logger is Step 1's. `SpanKind.SERVER`, in the starter's notes, marks a span as the receiving side of a request, where this service's part of a trace begins. Without `telemetry`, the app logs exactly as before, so Chapter 3's log test still passes:

```js
import { requestTelemetry, reportError } from './telemetry.mjs';

if (telemetry) app.use(requestTelemetry(telemetry)); // Chapter 11: spans, metrics and JSON logs
else app.use((req, res, next) => {
  const start = performance.now();
  res.on('finish', () => log(`${req.method} ${req.originalUrl} ${res.statusCode} ${(performance.now() - start).toFixed(1)}ms`));
  next();
});
```

That `else` branch is your existing logging middleware, unchanged. In the error handler, replace `log(err.stack);` with:

```js
if (telemetry) reportError(telemetry, err);
else log(err.stack);
```

### Step 3: trace the store

Write `reportError` and `traceCalls`. In the tests, `traceCalls(store, { tracer, prefix: 'store' })` turns every store call into a span named `store.get`, `store.list` and so on, as a child of the request's span. When one traced object calls another, as the cache calls the Postgres store, the inner call's span must be a child of the outer one.

### Step 4: metrics from the cache and the queue

First, give the queue in `queue.mjs` a new method, `depth()`, beside `status`. It answers `{ waiting, pending, retrying, dead }`:

- `waiting` and `pending` come from `redis.xInfoGroups(keys.stream)`: the entry whose `name` is your `group`, its `lag` (entries never delivered) and its `pending` (delivered but not acknowledged).
- When that group doesn't exist yet, no worker has ever started, so every entry is still waiting: `waiting` is `redis.xLen(keys.stream)`, and `pending` is 0.
- `XINFO GROUPS` on a stream that doesn't exist fails with `ERR no such key`. Treat that as no groups: nothing was ever queued, and `xLen` answers 0.
- `retrying` is `redis.zCard(keys.delayed)`, the number of members in the sorted set of retries, and `dead` is `redis.xLen(keys.dead)`, the number of entries in the dead-letter stream.

Return it from `createQueue` with the other methods. Then write `registerAppMetrics`. Its counters and its gauge are **observable**: nothing adds to them as events happen. You give each one a callback, and the SDK runs it before every export, here every 10 seconds, to read the current number. That suits the cache and the queue, which already keep their own counts.

### Step 5: wire it into the server and the worker

Add an optional setting to `loadConfig` in `config.mjs`, and return it as `otlpEndpoint`. Its name is the standard one that every OpenTelemetry SDK reads:

```js
const otlpEndpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT ?? null;
if (otlpEndpoint && !/^https?:\/\/[^/]+$/.test(otlpEndpoint)) problems.push('OTEL_EXPORTER_OTLP_ENDPOINT must look like http://localhost:4318, with no path');
```

In `server.mjs`, add two imports, and start OpenTelemetry straight after `loadConfig()`:

```js
import { startTelemetry } from './otel.mjs';
import { createLogger, traceCalls, registerAppMetrics } from './telemetry.mjs';

const otel = startTelemetry({ serviceName: 'notes-app', otlpEndpoint: config.otlpEndpoint });
const logger = createLogger();
```

Then change the store setup from Chapter 8, so both stores are traced and the metrics can read the cache:

```js
let store = traceCalls(createPgStore(pool), { tracer: otel.tracer, prefix: 'postgres' });
let redis = null;
let cache = null;
if (config.redisUrl) {
  redis = createClient({ url: config.redisUrl, disableOfflineQueue: true }); // fail fast while disconnected
  redis.on('error', (err) => logger.warn(`redis: ${err.message || err.code}`)); // without a listener, one Redis error crashes the process
  redis.connect().catch((err) => logger.warn(`redis: ${err.message || err.code}`)); // don't wait: the app runs without its cache until Redis answers
  cache = createCachedStore(store, { redis, log: (message) => logger.warn(message) });
  store = traceCalls(cache, { tracer: otel.tracer, prefix: 'cache' });
}
const queue = redis ? createQueue({ redis, log: (message) => logger.info(message) }) : null; // the web server only adds jobs; worker.mjs runs them
registerAppMetrics({ meter: otel.meter, cache, queue });
```

Finally, in the `startServer(...)` call:

- give `createApp` two more options: `telemetry: { tracer: otel.tracer, meter: otel.meter, logger }`, and `log: (message) => logger.warn(message)`, for the few lines that still use `log`
- pass `log: (message) => logger.info(message)` to `startServer` itself
- make `onShutdown` end with `await otel.shutdown();`, which sends the spans and metrics still buffered

Chapter 10's gRPC server logs an error's stack with `console.log` unless you tell it otherwise, so pass it `log: (message) => logger.error(message)` where `server.mjs` calls `createGrpcServer`. `requestTelemetry` covers HTTP only: a gRPC call gets no span and no log line of its own, and each store call it makes starts a trace.

Anywhere else that `server.mjs` calls `console.log`, use `logger.info` instead. The pool's `error` listener, which used `console.error`, becomes `logger.error('idle database client failed', { error: err })`; the line below it, for a client in use, stays as it is. Do the same in `worker.mjs`, with `serviceName: 'notes-worker'`, and give its queue `log: (message) => logger.warn(message)`, because the worker's queue logs only dead jobs and errors. Wrap its job handlers so each job becomes a span named `job.import`:

```js
const handlers = traceCalls(createJobHandlers({ store: traceCalls(createPgStore(pool), { tracer: otel.tracer, prefix: 'postgres' }) }), { tracer: otel.tracer, prefix: 'job' });
```

The worker has no `onShutdown`, so add `await otel.shutdown();` after `queue.work(...)` returns and the pool and Redis are closed. Without it, the spans of its last jobs, still waiting to be sent in a batch, are lost.

### Step 6: see it in Grafana

Start Grafana's stack, which is about a 1 GB download the first time:

```bash
docker run -d --name lgtm -p 127.0.0.1:3000:3000 -p 127.0.0.1:4318:4318 grafana/otel-lgtm
```

`-d` runs the container in the background, and `--name` is what later commands call it. `-p 127.0.0.1:3000:3000` publishes a port: port 3000 on your Mac now leads to port 3000 inside the container. The `127.0.0.1` means that only your Mac can reach it. Without it, anyone on the same Wi-Fi could open this Grafana, which lets every visitor in as an admin. The command prints a long id. Within a minute, `docker ps` shows `(healthy)` beside `lgtm`, and Grafana is ready.

If port 3000 is taken, for example by a frontend dev server, publish Grafana on another port with `-p 127.0.0.1:3001:3000`, and use that port below instead.

Start the app and the worker with `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` added to their usual settings. Sign in, read a few notes, and queue an import. Then open `http://localhost:3000`. The image lets you straight in as an admin; if it ever asks, the name and the password are both `admin`.

- **A trace:** open Explore, in the left menu, and choose Tempo in the list at the top. Set Service Name to `notes-app`, press the blue button at the top right to search, and click the Trace ID of a `GET /notes/:id`. A first read shows `cache.get` with `postgres.get` inside it; a second read of the same note shows `cache.get` alone. The import ran in the worker, so its trace, `job.import`, is under `notes-worker`.

  A first read looks like this in Grafana 13.4 (December 2026). The time before `cache.get` starts is mostly the sign-in check. The black lines are the critical path: at each moment, the span the request was waiting on. **Related logs** finds nothing here, because your logs go only to your terminal.

  ![Grafana showing the trace of one GET /notes/:id: cache.get inside the request, and postgres.get inside cache.get](../images/ch11-grafana-trace.png)
- **A log line:** in your app's terminal, find the line whose `trace_id` matches that trace.
- **Metrics:** these need steady traffic. `rate` compares exports, which come 10 seconds apart, so a short burst of reads shows as `NaN` or nothing. In the console of your signed-in tab, run `setInterval(() => fetch('/notes/<a note id>'), 500)` and wait half a minute. Then choose Prometheus in Explore, switch the query box from Builder to Code, paste a query from the table above, and press Shift+Enter. The p99 query draws one line per route, in seconds, and one with no route, for requests that no route answered, such as a 404 or a 401. The 5xx query says `No data` until a request fails, because its series doesn't exist yet.

Stop the stack with `docker stop lgtm` when you're done, and start it again with `docker start lgtm`. While it's stopped, start the app and the worker without `OTEL_EXPORTER_OTLP_ENDPOINT`. With it, and nothing listening there, they still work, but their spans and metrics are dropped without a word, and each takes about 3 seconds longer to stop.

<details><summary>Hint 1: the route, not the URL</summary>

Express sets `req.route` once a route matches, so read it in the `close` listener, not when the request arrives. `req.route.path` is the pattern, such as `/notes/:id`, and `req.baseUrl` is where its router was mounted, usually `''`. A 404 matched no route, and neither did a request that was refused before its route, such as a 401. Then `req.route` is undefined: leave `http.route` out.

</details>

<details><summary>Hint 2: the request's context</summary>

`context.with(trace.setSpan(parent, span), next)` runs the rest of the request inside its span: every store call, and the error handler. The `close` listener is different. For a response that was sent, it runs inside that context; but when the client hangs up, the socket fires it from outside, and a log line written there has no `trace_id`. So wrap the log call in `context.with(...)` too.

</details>

<details><summary>Hint 3: an async gauge</summary>

An observable instrument's callback may be `async`: the SDK waits for it at each collection. `depth.addCallback(async (result) => { ... result.observe(count, { state }) ... })`. If Redis is down, the callback throws, and the SDK sends the last values it saw, again and again: the graph goes flat instead of empty. So never trust a flat queue depth on its own. `notes.cache.errors` climbs while Redis is down.

</details>

## Break it

1. **Lose the context.** In `requestTelemetry`, call `next()` directly instead of inside `context.with(...)`. The span test fails with `store.get is in the request's trace`: the store call found no current span, so it started a trace of its own. The error test fails too, with `the error is recorded on the request span`. In Grafana you'd see two unrelated traces for one request.
2. **Label by URL.** Set `route` to `req.originalUrl`. The histogram test fails with `three different notes, one series: label by route, never by URL`, because 3 notes made 3 series. On a real service, every note id would add another. Both span tests fail too, because each span is now named after its URL, `GET /notes/` and a note id, instead of `GET /notes/:id`.
3. **Keep the default buckets.** Remove the `advice` from the histogram. The test fails with `buckets in seconds, not the default ones made for milliseconds`. Now look at what that does to a dashboard. With the default buckets, 300 reads that took about 2 ms put all 300 counts in the bucket from 0 to 5 seconds, and `histogram_quantile(0.99, ...)` reported 4.95 seconds. Prometheus can only guess inside a bucket, and that bucket was 2,500 times too wide.
4. **Log an Error as it is.** In `createLogger`, store a field's value without turning an Error into a plain object. The first test fails with `an Error keeps its message (JSON.stringify of an Error alone gives {})`, the failing-request test fails because its logged error has no message, and your logs would say `"error":{}` at the worst possible moment.

## Check

**1. What does each signal answer that the other two can't?**

<details><summary>Answer</summary>

A log line says what happened to one request, in detail. A trace shows where one request spent its time, step by step, across processes. Metrics show the whole service over time, cheaply enough to keep for months and to alert on. A trace id joins logs and traces; metrics lead you to a route and a time window to search.

</details>

**2. Why label the duration histogram with `http.route`, and never with the URL or the user id?**

<details><summary>Answer</summary>

Every distinct set of label values is a separate time series that the metrics store keeps in memory. A route has a handful of values; URLs and user ids are unbounded, so the number of series grows with your traffic until the store falls over. Details about one request belong in its log line and its span.

</details>

**3. Three copies of the app each report a p99. How do you get the p99 of the whole service?**

<details><summary>Answer</summary>

Not by averaging: percentiles don't add up. Sum the three copies' histogram buckets, then compute the percentile of the sum, which is what `histogram_quantile(0.99, sum by (le) (...))` does. That's the reason to export histograms rather than percentiles computed in the app.

</details>

**4. With the default buckets, reads that took 2 ms showed a p99 of 4.95 seconds. Why?**

<details><summary>Answer</summary>

The default buckets start at 0, 5 and 10, which is sensible for milliseconds. Recorded in seconds, every read was between 0 and 5, so all of them landed in one bucket. Prometheus assumes values spread evenly inside a bucket, so it put the 99th percentile 99% of the way to 5 seconds. A histogram is only as precise as its buckets.

</details>

**5. The p99 of `GET /notes` doubled at 14:00. Which signal do you open first, and what do you look for in the other two?**

<details><summary>Answer</summary>

Metrics first: they show which route slowed, when exactly, and whether errors or saturation, such as queue depth, rose with it. Then traces for that route and time window, slowest first, to see which span grew. Then the log lines that share those traces' ids, for the details a span doesn't hold, such as an error message.

</details>

## Hard problems

**1. Follow a job across the queue.** A job runs in the worker, in a trace of its own. Make it join the trace of the request that queued it. In `enqueue`, store the current context as a `traceparent` field in the job's hash, with `propagation.inject`. In the worker, read it back with `propagation.extract` and start the job's span inside it. Build it as a child. Then say in your write-up whether you'd keep it one, or give the job a trace of its own with a span link, a pointer that says which span caused it without making that span its parent. Done when a test shows the `job.import` span has the same trace id as the `POST /imports` request.

**2. Auto-instrumentation.** OpenTelemetry's `@opentelemetry/auto-instrumentations-node` patches Express, pg, Redis and outgoing HTTP for you. In a copy of the app, install it, and use it instead of `otel.mjs` and `traceCalls`:

```bash
npm install @opentelemetry/auto-instrumentations-node
OTEL_SERVICE_NAME=notes-auto node --experimental-loader=@opentelemetry/instrumentation/hook.mjs --import @opentelemetry/auto-instrumentations-node/register server.mjs
```

`--import` loads a module before your program, early enough to wrap the others. `--experimental-loader` adds the loader hook that ES modules need: without it, Express isn't patched, and the request spans have no route. Node warns that the flag is experimental. Compare the traces. Done when your write-up shows one trace from each version side by side, names a span that only auto-instrumentation produced, such as the SQL query, and says what each version costs you.

**3. An alert.** An [alert rule](https://grafana.com/docs/grafana/latest/alerting/fundamentals/alert-rules/) is a query that Grafana runs on a schedule, such as every minute. It fires when the answer crosses a limit you set, and resolves when the answer comes back. In Grafana, under Alerting, Alert rules, make one that fires when more than 1% of requests fail with a 5xx over 5 minutes. Done when stopping Postgres makes it fire within 5 minutes of the first failed request, and starting Postgres again makes it resolve. Until something has failed, the query for the failures returns nothing, and Grafana treats no data as an alert of its own. End the numerator with `or vector(0)`, which stands in a 0. In your write-up, say why the rule uses a rate over 5 minutes instead of a single failure.

**4. Logs that Cloud Logging links to traces.** Cloud Logging reads `logging.googleapis.com/trace` and `logging.googleapis.com/spanId` from a JSON log line, and links the entry to its trace. Add both fields beside `trace_id` and `span_id`. Both take the bare ids. Done when a test checks both fields inside a span, and neither outside one.

**5. How much tracing can you afford?** A service handles 1,000 requests per second. Each request makes 5 spans, and each span takes about 500 bytes in the trace store. How much does a day of traces take? You keep 1% of traces, chosen when each request starts. About 0.1% of requests fail. How many failed requests a day have a trace you can open?

<details><summary>Answer</summary>

1,000 × 5 × 500 bytes = 2.5 MB per second, about 216 GB per day. Keeping 1% costs about 2.2 GB a day. There are 86.4 million requests a day, so 86,400 fail, but a sample chosen before anyone knows the outcome keeps only 1% of them: about 864 traces of failures. Tail-based sampling decides after a trace ends, so it can keep every error and every slow request, and sample the rest. These sizes are approximate; the trade-off is the point.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [Design Monitoring and Alerting System](https://algomaster.io/learn/system-design-interviews/design-monitoring-and-alerting-system). Jordan has no life: [Distributed Logging & Metrics Framework](https://www.youtube.com/watch?v=p_q-n09B8KA).

## Write-up

In `notes/ch11.md`, pick one trace from Grafana and tell its story to a frontend colleague, the way you'd walk them through a Network tab waterfall. Where did the time go, what was untraced, and which log line and metric belong to the same request?

## At work

Open the dashboards and traces for the service behind the request you traced in Chapter 1:

1. Find its four golden signals: latency (which percentile?), traffic, errors and saturation.
2. Find one trace of that request in your tracing tool, and the log lines that share its trace id.
3. Find one alert on the service, and what it measures.
4. Ask the owner which signal they look at first when something goes wrong.

Log what you found, without system names or dashboard links.
