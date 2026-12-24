import { context, propagation, trace, SpanKind, SpanStatusCode } from '@opentelemetry/api';

// Severity names that Cloud Logging understands, from least to most serious.
const SEVERITIES = ['DEBUG', 'INFO', 'WARNING', 'ERROR'];

// Histogram buckets in seconds, from OpenTelemetry's HTTP conventions. The SDK's default buckets
// (0, 5, 10, 25 ... 10000) are meant for milliseconds: in seconds, every request lands below 5.
export const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];

// JSON.stringify(new Error('x')) is '{}': an Error's message and stack aren't enumerable.
// Node's AggregateError, for a host whose every address refused, has an empty message: its code and its errors say why.
const messageOf = (err) => err.message || err.code || err.name;
function plain(value) {
  if (!(value instanceof Error)) return value;
  const { name, code, stack, cause, errors } = value;
  return { name, message: messageOf(value), code, stack, cause: plain(cause), errors: errors?.map(messageOf) };
}

// Structured logs: one JSON object per line, with time, severity, message and any fields you pass.
// Inside a span, each line also carries trace_id and span_id, so a log line leads to its trace.
export function createLogger({ write = (line) => process.stdout.write(`${line}\n`), level = 'INFO', now = () => new Date() } = {}) {
  const min = SEVERITIES.indexOf(level);
  if (min < 0) throw new Error(`level must be one of ${SEVERITIES.join(', ')}`);
  const at = (severity) => (message, fields = {}) => {
    if (SEVERITIES.indexOf(severity) < min) return;
    const entry = { time: now().toISOString(), severity, message };
    for (const [key, value] of Object.entries(fields)) if (!(key in entry)) entry[key] = plain(value);
    const span = trace.getActiveSpan()?.spanContext();
    if (span && trace.isSpanContextValid(span)) Object.assign(entry, { trace_id: span.traceId, span_id: span.spanId });
    write(JSON.stringify(entry));
  };
  return { debug: at('DEBUG'), info: at('INFO'), warn: at('WARNING'), error: at('ERROR') };
}

// Express middleware: for every request, one server span, one histogram point and one log line.
export function requestTelemetry({ tracer, meter, logger }) {
  const duration = meter.createHistogram('http.server.request.duration', {
    unit: 's',
    description: 'How long the server took to answer each request',
    advice: { explicitBucketBoundaries: DURATION_BUCKETS },
  });
  return (req, res, next) => {
    const start = performance.now();
    const { method, path, originalUrl } = req; // now: inside app.use('/notes', ...), Express cuts '/notes' off req.path
    // Continue the caller's trace when it sent a traceparent header; otherwise start a new one.
    const parent = propagation.extract(context.active(), req.headers);
    const span = tracer.startSpan(req.method, { kind: SpanKind.SERVER, attributes: { 'http.request.method': req.method, 'url.path': req.path } }, parent);
    const active = trace.setSpan(parent, span);
    // 'close' fires once the response is sent, and also when the client hangs up before it.
    // Listen for 'finish' alone, and the requests that time out vanish from your logs, traces and p99.
    res.on('close', () => {
      const ms = performance.now() - start;
      const sent = res.writableFinished; // false: the client gave up first, so no status code was sent
      // The route template, such as /notes/:id. Never the raw path: every note id would be a new time series.
      const route = req.route ? `${req.baseUrl}${req.route.path}` : undefined;
      const attributes = {
        'http.request.method': req.method,
        ...(sent ? { 'http.response.status_code': res.statusCode } : { 'error.type': 'aborted' }),
        ...(route && { 'http.route': route }),
      };
      span.setAttributes(attributes);
      if (route) span.updateName(`${req.method} ${route}`);
      if (!sent || res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      duration.record(ms / 1000, attributes);
      // An aborted request's 'close' comes from its socket, outside the request's context: set it here.
      context.with(active, () => {
        const latencyMs = Number(ms.toFixed(1));
        if (sent) logger.info(`${method} ${originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`, { method, path, route, status: res.statusCode, latencyMs });
        else logger.warn(`${method} ${originalUrl} aborted ${ms.toFixed(1)}ms`, { method, path, route, aborted: true, latencyMs });
      });
      span.end();
    });
    // Everything the request does from here runs inside its span, so store calls become its children.
    context.with(active, next);
  };
}

// For the app's error handler: put the error on the current span, and log it with its stack.
export function reportError({ logger }, err) {
  const span = trace.getActiveSpan();
  span?.recordException(err);
  span?.setStatus({ code: SpanStatusCode.ERROR });
  logger.error(`unhandled error: ${messageOf(err)}`, { error: err });
}

// Wraps every method of an object, such as a store, so each call is a span named "<prefix>.<method>".
// Calls made inside a request's span become its children.
export function traceCalls(target, { tracer, prefix }) {
  const wrapped = {};
  for (const [name, value] of Object.entries(target)) {
    if (typeof value !== 'function') {
      wrapped[name] = value;
      continue;
    }
    wrapped[name] = (...args) => tracer.startActiveSpan(`${prefix}.${name}`, async (span) => {
      try {
        return await value.apply(target, args);
      } catch (err) {
        span.recordException(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message: err.message });
        throw err;
      } finally {
        span.end();
      }
    });
  }
  return wrapped;
}

// Turns the cache's stats() (Chapter 8) and the queue's depth() (Chapter 9) into metrics.
// Export counts, not ratios: a dashboard computes the hit rate over any window from the counts.
export function registerAppMetrics({ meter, cache = null, queue = null }) {
  if (cache) {
    const hits = meter.createObservableCounter('notes.cache.hits', { description: 'Reads answered from Redis' });
    const misses = meter.createObservableCounter('notes.cache.misses', { description: 'Reads that had to go to the store' });
    const errors = meter.createObservableCounter('notes.cache.errors', { description: 'Redis calls that failed or timed out' });
    meter.addBatchObservableCallback((result) => {
      const stats = cache.stats();
      result.observe(hits, stats.hits);
      result.observe(misses, stats.misses);
      result.observe(errors, stats.errors);
    }, [hits, misses, errors]);
  }
  if (queue) {
    const depth = meter.createObservableGauge('notes.queue.depth', { description: 'Jobs in the queue, by state' });
    depth.addCallback(async (result) => {
      for (const [state, count] of Object.entries(await queue.depth())) result.observe(count, { state });
    });
  }
}
