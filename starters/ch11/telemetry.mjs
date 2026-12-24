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
