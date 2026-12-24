# 11 · Observability

Your app starts reporting what it does: a structured log line, a trace and a set of metrics for every request, with one trace id joining the log line to the trace. You'll build them with OpenTelemetry, send them to Grafana on your laptop, and use them to answer "why was that request slow?" without adding a single `console.log`.

## You already have DevTools

In the browser, you open DevTools when something is slow. A server has no DevTools, and it serves thousands of people at once, so it has to record what you'll want to know before anyone asks (Ref: DDIA: chapter 1 page 10). Those records come in three kinds, called signals, and you've used each of them from the browser side:

| In the browser | On the server | The question it answers |
| --- | --- | --- |
| `console.log` | A **log line**: one JSON object per event | What happened to this one request? |
| The Network tab's waterfall | A **trace**: one span per step, nested, with its timing | Where did this request spend its time? |
| Web Vitals in a dashboard, such as p75 LCP | **Metrics**: counts and histograms, by route | How is the whole service doing, now and over weeks? |

A trace id joins them. Every log line written during a request carries that request's trace id, so a slow line in the logs leads straight to its trace. Metrics don't carry trace ids, because one number sums up thousands of requests. The exception is exemplars, a few sample trace ids attached to a histogram's buckets, which Prometheus and Grafana can show; the OpenTelemetry JavaScript SDK this lab uses doesn't record them. They answer "how many, how fast, how often" for the whole service, and you search the logs and traces by route and time to find examples.

![One request, three signals, joined by one trace id](../images/ch11-request-signals.png)

The first 3 ms of this real request belong to no span: that's mostly the sign-in check, which this lab doesn't trace. Time without a span shows up as a gap in the waterfall, and a gap is a question to ask.

## Structured logs

Chapter 3's log line, `GET /health 200 1.2ms`, is for a person reading a terminal. A structured log line is the same event as one JSON object on one line, for a machine to search:

```json
{"time":"2026-12-16T11:32:23.319Z","severity":"INFO","message":"GET /notes/770e… 200 7.1ms","method":"GET","route":"/notes/:id","status":200,"latencyMs":7.1,"trace_id":"0f9089991c568ffa1916981581381d08","span_id":"2db23948ee98a861"}
```

Cloud Run sends what your app writes to stdout into Cloud Logging, which reads `severity` and `message` from each JSON line and keeps the other fields for queries such as `jsonPayload.latencyMs > 500`. That's why the old text line survives as `message`: people still read it, and Chapter 3's log test still finds it. Chapter 5's Hard problem 5 was a first pass at this; this chapter does it properly, with levels and trace ids.

Three rules keep logs useful:

- **One event per line.** A stack trace printed over 20 lines becomes 20 log entries. Put it in a field instead.
- **Errors need care.** `JSON.stringify(new Error('boom'))` is `{}`, because an Error's message and stack aren't enumerable. Copy them into a plain object.
- **No secrets.** Never log passwords, tokens or whole cookies (Chapter 7, Hard problem 4). Logs get copied to more places, and kept longer, than your database. Your own request log bends this rule: it logs the whole URL, so Chapter 6's sign-in callback writes Google's one-time code into it. That code works once, and only with your client secret and PKCE verifier, but strip query strings from logged URLs wherever one could carry a secret.

## Traces and spans

A **span** is one timed step: a name, a start and an end, attributes such as the route and status code, a status that says whether it failed, and the id of its parent span. A **trace** is the tree of spans that one request made, across every process it touched.

Inside one process, the hard part is knowing which span is current. JavaScript has no thread per request, so OpenTelemetry keeps the current span in Node's `AsyncLocalStorage`: whatever you start inside `context.with(...)` sees that context, through every `await` and callback. It works like React context, but for async calls instead of components. Call `next()` outside it, and every store call starts a trace of its own.

Between processes, the trace travels in a header. The W3C Trace Context standard defines `traceparent`, as in `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`: a version, the trace id, the caller's span id, and a flag that says whether it's sampled. A busy service cannot keep every trace, so it samples: it keeps some traces and drops the rest. The decision is made once, where the trace starts, and this flag carries it, so every service keeps or drops its spans together. A server that receives one continues the caller's trace instead of starting a new one.

This lab creates spans by hand: one for each request, from Express middleware, and one for each store call, from a wrapper like Chapter 8's cache. OpenTelemetry can also patch Express, pg and Redis for you, which is called auto-instrumentation. It needs a loader hook for ES modules, so it's Hard problem 2, after you know what a span is.

## Metrics, histograms and cardinality

A metric is a number recorded over time, with a few labels. Three kinds cover nearly everything:

| Kind | Goes | Example in this lab |
| --- | --- | --- |
| Counter | Only up | `notes.cache.hits` |
| Gauge | Up and down | `notes.queue.depth`, labeled by state |
| Histogram | Counts values into buckets | `http.server.request.duration`, in seconds |

Google's SRE book names four signals to watch for any service, the **four golden signals**: latency, traffic, errors and saturation. The request histogram gives the first three: its values are latency, its count is traffic, and its status-code label separates errors. Queue depth measures saturation: how much work is waiting.

**Histograms estimate percentiles.** In Chapter 8 you kept every latency and computed an exact p99. A histogram keeps only a count per bucket, so Prometheus estimates p99 by assuming values spread evenly inside the bucket where p99 falls. The buckets decide how good that guess is. OpenTelemetry's default buckets are 0, 5, 10, 25 and so on up to 10,000, which suits milliseconds. Record seconds with them, and every request lands in the first bucket. In this lab's sandbox, 300 reads that took about 2 ms each were reported with a p99 of 4.95 seconds. With OpenTelemetry's recommended HTTP buckets, starting at 5 ms, the same reads were reported at 5.0 ms: the right scale, though still a guess at the top of the first bucket, where nearly all of them fell. For an app this fast, buckets at 1 and 2.5 ms would sharpen it.

**Histograms add up; percentiles don't.** You can't average the p99 of three copies of the app into one p99. You can add their bucket counts, then take the percentile of the sum, which is what the queries below do (Ref: DDIA: chapter 1 page 16).

**Every label value makes a time series.** Prometheus stores each distinct combination of a metric's labels as its own series. Label by route, `/notes/:id`, and the duration histogram has a few dozen label combinations, each stored as 17 series: 15 bucket counts (the last is +Inf), a sum and a count. Label by URL, and every note id makes a new one, until the metrics store runs out of memory. Keep user ids, note ids and raw URLs out of metric labels; they belong in logs and spans.

**Export counts, not ratios.** The cache exports hits and misses as counters. A dashboard divides them over any window it likes. A hit rate computed inside the app can't be summed across copies, or recomputed for the last 5 minutes.

These are the queries you'll run in Grafana. Prometheus renames OpenTelemetry's metrics on the way in: dots become underscores, the unit is added (`_seconds`), and counters end in `_total`. PromQL is the query language of Prometheus, the metrics database inside the Grafana stack. `rate(x[5m])` turns a counter, which only goes up, into its average increase per second over 5 minutes. A histogram is stored as one counter per bucket, labeled `le` with the upper bound of the bucket, so `sum by (le)` adds each bucket across copies, and `histogram_quantile` estimates the percentile from the summed buckets.

| Question | PromQL |
| --- | --- |
| p99 latency by route, last 5 minutes | `histogram_quantile(0.99, sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket[5m])))` |
| Requests per second that failed with a 5xx | `sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))` |
| Cache hit rate | `sum(rate(notes_cache_hits_total[5m])) / (sum(rate(notes_cache_hits_total[5m])) + sum(rate(notes_cache_misses_total[5m])))` |
| Jobs waiting in the queue | `max by (state) (notes_queue_depth)` |

The last query uses `max`, not `sum`, because every copy of the app reports the same queue. Chapter 13 runs three copies, and summing would count each waiting job three times.

## OpenTelemetry, and where the data goes

OpenTelemetry is a vendor-neutral standard: an API your code calls, an SDK that batches and exports what it records, and a protocol, OTLP, for sending it. It came from a merger of two earlier projects, OpenTracing and OpenCensus, and the second of those grew out of Google's own Census library. In JavaScript, its traces and metrics are stable; its logs are still in development, so this lab writes logs as JSON to stdout, where Cloud Run and Docker already collect them.

On your laptop, one container plays the whole backend. Grafana's `otel-lgtm` image runs an OpenTelemetry Collector that receives OTLP on port 4318, Prometheus for metrics, Tempo for traces, Loki for logs, and Grafana to look at all three on port 3000. Your app sends spans in batches and metrics every 10 seconds.

At Google, tracing began with Dapper, whose 2010 paper is in the reading below. It introduced the model this chapter uses: one trace id for every span, a parent id on each span, and sampling to keep the cost low. Metrics live in Monarch. Your team's dashboards and traces come from systems built on the same ideas.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, section "Reliability", subsection "Human Errors", page 9-10, on detailed monitoring, which other fields of engineering call telemetry. Then section "Maintainability", subsection "Operability: Making Life Easy for Operations", page 19-20.
- **The SRE book**: [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/), which defines the four golden signals.
- **AlgoMaster** System Design: [Three Pillars of Observability](https://algomaster.io/learn/system-design/three-pillars-observability), [Logging Best Practices](https://algomaster.io/learn/system-design/logging), [Metrics and Instrumentation](https://algomaster.io/learn/system-design/metrics-instrumentation) and [Distributed Tracing](https://algomaster.io/learn/system-design/distributed-tracing). API Design: [API Observability: Logs, Metrics, and Tracing](https://algomaster.io/learn/api-design/api-observability-logs-metrics-and-tracing).
- **Free:** OpenTelemetry's [Observability primer](https://opentelemetry.io/docs/concepts/observability-primer/), and the W3C's [Trace Context](https://www.w3.org/TR/trace-context/) standard, which defines `traceparent`.

**Go deeper:**

- **AlgoMaster** System Design: [Alerts and Monitoring](https://algomaster.io/learn/system-design/alert-monitoring) and [Log Aggregation](https://algomaster.io/learn/system-design/log-aggregation). Microservices: [Distributed Tracing](https://algomaster.io/learn/microservices/distributed-tracing) and [Metrics, Health Checks, and Monitoring](https://algomaster.io/learn/microservices/metrics-health-checks-monitoring). API Design: [SLIs, SLOs, and Error Budgets](https://algomaster.io/learn/api-design/slis-slos-and-error-budgets).
- **Free:** [Dapper, a Large-Scale Distributed Systems Tracing Infrastructure](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/), Google's tracing paper. The SRE book's [Practical Alerting from Time-Series Data](https://sre.google/sre-book/practical-alerting/), on Borgmon, which inspired Prometheus.
- **Free:** Prometheus on [histograms and summaries](https://prometheus.io/docs/practices/histograms/), OpenTelemetry's [semantic conventions for HTTP metrics](https://opentelemetry.io/docs/specs/semconv/http/http-metrics/), where the bucket boundaries come from, Google Cloud on [structured logging](https://cloud.google.com/logging/docs/structured-logging), and OpenTelemetry's [JavaScript docs](https://opentelemetry.io/docs/languages/js/).
- **Jordan has no life** (YouTube): [Google Dapper](https://www.youtube.com/watch?v=x-0gZiR2yqg), a walk through the tracing paper above, and [How are Time Series Databases SO FAST?](https://www.youtube.com/watch?v=fUpYLwzGtW0), on where metrics end up.

## Lab

This chapter needs Docker, to run Grafana's stack, so install it now: Docker Desktop, which comes with everything, or Colima with Homebrew's Docker tools. Chapter 13 explains what a container is. With Colima:

```bash
brew install colima docker docker-compose docker-buildx
colima start
```

Homebrew installs Compose and Buildx as plugins, and Chapter 13 needs both. Tell Docker where they are: add `cliPluginsExtraDirs` to `~/.docker/config.json`, or create the file with just this, using the folder that `brew --prefix` prints (`/opt/homebrew` on Apple silicon, `/usr/local` on Intel Macs):

```json
{
  "cliPluginsExtraDirs": ["/opt/homebrew/lib/docker/cli-plugins"]
}
```

Then `docker compose version` prints a version. From the repo root:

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

All 85 earlier tests still pass, and the 11 new ones fail. One of them uses Redis, through its own key prefix.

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
//   - An Error becomes { name, message, stack }: JSON.stringify(new Error('x')) is '{}'.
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
//     first. ('finish' fires only for a sent response: abandoned requests would leave no trace.)
//     - res.writableFinished is true if the response was sent, false if the client gave up.
//     - The route is req.baseUrl + req.route.path, such as /notes/:id. There's no route for a 404.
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
//       50.2ms", with aborted: true in place of status.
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
//   exception, set status ERROR, and throw it again. Always end the span. The wrapped methods return
//   promises, so use this on objects whose methods are async, like a store.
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

Write `requestTelemetry`, then use it in `app.mjs`. `createApp` takes a seventh option, `telemetry = null`, an object `{ tracer, meter, logger }`. Without it, the app logs exactly as before, so Chapter 3's log test still passes:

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

- `waiting` and `pending` come from `redis.xInfoGroups(keys.stream)`: the group's `lag` (entries never delivered) and `pending` (delivered but not acknowledged). Both are 0 when the group doesn't exist yet.
- `XINFO GROUPS` on a stream that doesn't exist fails with `ERR no such key`. Treat that as no groups: nothing was ever queued.
- `retrying` is `redis.zCard(keys.delayed)`, and `dead` is `redis.xLen(keys.dead)`.

Return it from `createQueue` with the other methods. Then write `registerAppMetrics`.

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
  redis.on('error', (err) => logger.warn(`redis: ${err.message}`)); // without a listener, one Redis error crashes the process
  redis.connect().catch((err) => logger.warn(`redis: ${err.message}`)); // don't wait: the app runs without its cache until Redis answers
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

Anywhere else that `server.mjs` calls `console.log`, use `logger.info` instead. The pool's `error` listener, which used `console.error`, becomes `logger.error('idle database client failed', { error: err })`; the line below it, for a client in use, stays as it is. Do the same in `worker.mjs`, with `serviceName: 'notes-worker'`, and give its queue `log: (message) => logger.warn(message)`, because the worker's queue logs only dead jobs and errors. Wrap its job handlers so each job becomes a span named `job.import`:

```js
const handlers = traceCalls(createJobHandlers({ store: traceCalls(createPgStore(pool), { tracer: otel.tracer, prefix: 'postgres' }) }), { tracer: otel.tracer, prefix: 'job' });
```

The worker has no `onShutdown`, so add `await otel.shutdown();` after `queue.work(...)` returns and the pool and Redis are closed. Without it, the spans of its last jobs, still waiting to be sent in a batch, are lost.

### Step 6: see it in Grafana

Start Grafana's stack, which is about a 1 GB download the first time:

```bash
docker run -d --name lgtm -p 3000:3000 -p 4317:4317 -p 4318:4318 grafana/otel-lgtm
```

If port 3000 is taken, for example by a frontend dev server, publish Grafana on another port with `-p 3001:3000`, and use that port below instead.

Start the app and the worker with `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` added to their usual settings. Sign in, read a few notes, and queue an import. Then open `http://localhost:3000` and sign in as admin, with the password admin.

- **A trace:** in Explore, choose the Tempo data source and search for the service `notes-app`. Open a `GET /notes/:id` trace. A first read shows `cache.get` with `postgres.get` inside it; a second read of the same note shows `cache.get` alone.
- **A log line:** in your app's terminal, find the line whose `trace_id` matches that trace.
- **Metrics:** in Explore, choose Prometheus, and run the queries from the table above.

Stop the stack with `docker stop lgtm` when you're done, and start it again with `docker start lgtm`.

<details><summary>Hint 1: the route, not the URL</summary>

Express sets `req.route` once a route matches, so read it in the `close` listener, not when the request arrives. `req.route.path` is the pattern, such as `/notes/:id`, and `req.baseUrl` is where its router was mounted, usually `''`. A 404 matched no route, so `req.route` is undefined: leave `http.route` out.

</details>

<details><summary>Hint 2: the request's context</summary>

`context.with(trace.setSpan(parent, span), next)` runs the rest of the request inside its span: every store call, and the error handler. The `close` listener is different. For a response that was sent, it runs inside that context; but when the client hangs up, the socket fires it from outside, and a log line written there has no `trace_id`. So wrap the log call in `context.with(...)` too.

</details>

<details><summary>Hint 3: an async gauge</summary>

An observable instrument's callback may be `async`: the SDK waits for it at each collection. `depth.addCallback(async (result) => { ... result.observe(count, { state }) ... })`. If Redis is down, the callback throws, and that collection skips the gauge.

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

**1. Follow a job across the queue.** A job runs in the worker, in a trace of its own. Make it join the trace of the request that queued it. In `enqueue`, store the current context as a `traceparent` field in the job's hash, with `propagation.inject`. In the worker, read it back with `propagation.extract` and start the job's span inside it. Decide whether the job should be a child of the request or only linked to it, and say why in your write-up. Done when a test shows the `job.import` span has the same trace id as the `POST /imports` request.

**2. Auto-instrumentation.** OpenTelemetry's `@opentelemetry/auto-instrumentations-node` patches Express, pg, Redis and outgoing HTTP for you. In a copy of the app, start it with `node --import @opentelemetry/auto-instrumentations-node/register server.mjs` instead of `otel.mjs` and `traceCalls`, and compare the traces. Done when your write-up shows one trace from each version side by side, names a span that only auto-instrumentation produced, such as the SQL query, and says what each version costs you.

**3. An alert.** In Grafana, make an alert rule that fires when more than 1% of requests fail with a 5xx over 5 minutes. Done when stopping Postgres makes it fire within 5 minutes of the first failed request, and starting Postgres again makes it resolve. In your write-up, say why the rule uses a rate over 5 minutes instead of a single failure.

**4. Logs that Cloud Logging links to traces.** Cloud Logging reads `logging.googleapis.com/trace` and `logging.googleapis.com/spanId` from a JSON log line, and links the entry to its trace. Add both fields beside `trace_id` and `span_id`. Done when a test checks both fields inside a span, and neither outside one.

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
