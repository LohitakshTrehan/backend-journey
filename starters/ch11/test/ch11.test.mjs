import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { createQueue, PermanentError } from '../queue.mjs';
import { createLogger, traceCalls, registerAppMetrics, DURATION_BUCKETS } from '../telemetry.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';
import { testTelemetry } from './telemetry.mjs';
import { testRedis } from './redis.mjs';

const quiet = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scope = { ownerId: TEST_USER.id };

function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    assert.fail(`every log line must be one JSON object, got: ${line}`);
  }
}

// Polls until find() returns something, because spans and log lines are written as a response finishes.
async function waitFor(find, what) {
  for (let i = 0; i < 200; i++) {
    const found = find();
    if (found) return found;
    await sleep(10);
  }
  assert.fail(`timed out waiting for ${what}`);
}

// An app with telemetry: its store calls are traced as store.<method>, and its log lines are kept in `lines`.
async function startApp(t, { store = createMemoryStore(), ...options } = {}) {
  const otel = testTelemetry();
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line) });
  const server = createApp({
    store: traceCalls(store, { tracer: otel.tracer, prefix: 'store' }),
    auth: fakeAuth(),
    log: quiet,
    telemetry: { tracer: otel.tracer, meter: otel.meter, logger },
    ...options,
  }).listen(0);
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await otel.shutdown();
  });
  return { url: `http://localhost:${server.address().port}`, otel, lines };
}
const serverSpan = (otel) => waitFor(() => otel.spans().find((s) => s.kind === SpanKind.SERVER), 'the request span');

test('createLogger writes one JSON object per line: time, severity, message and your fields', () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line), level: 'INFO', now: () => new Date('2027-03-01T09:00:00.000Z') });
  logger.debug('too detailed for INFO');
  logger.info('note saved', { noteId: 'n1', ms: 3.2 });
  logger.warn('slow query', { ms: 812 });
  logger.error('import failed', { error: new Error('the page answered 404') });
  assert.equal(lines.length, 3, 'DEBUG is below INFO, so it is dropped');
  assert.ok(lines.every((line) => !line.includes('\n')), 'each entry is a single line');
  const [info, warn, error] = lines.map(parse);
  assert.deepEqual(info, { time: '2027-03-01T09:00:00.000Z', severity: 'INFO', message: 'note saved', noteId: 'n1', ms: 3.2 });
  assert.equal(warn.severity, 'WARNING');
  assert.equal(error.severity, 'ERROR');
  assert.equal(error.error?.message, 'the page answered 404', 'an Error keeps its message (JSON.stringify of an Error alone gives {})');
  assert.match(error.error?.stack ?? '', /the page answered 404\n\s+at /, 'and its stack');

  lines.length = 0;
  logger.info('kept', { time: 'yesterday', severity: 'DEBUG', message: 'replaced' });
  assert.deepEqual(parse(lines[0]), { time: '2027-03-01T09:00:00.000Z', severity: 'INFO', message: 'kept' }, 'a field can\'t replace time, severity or message');
  const warnings = [];
  const strict = createLogger({ write: (line) => warnings.push(parse(line)), level: 'WARNING' });
  strict.info('routine');
  strict.warn('unusual');
  assert.deepEqual(warnings.map((entry) => entry.message), ['unusual'], 'level: WARNING drops INFO too');
});

test('inside a span, every log line carries its trace_id and span_id', async (t) => {
  const otel = testTelemetry();
  t.after(() => otel.shutdown());
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(parse(line)) });
  await otel.tracer.startActiveSpan('work', async (span) => {
    await sleep(5); // still inside the span after an await
    logger.info('inside');
    span.end();
  });
  logger.info('outside');
  const [span] = otel.spans();
  assert.equal(lines[0].trace_id, span.spanContext().traceId);
  assert.equal(lines[0].span_id, span.spanContext().spanId);
  assert.equal(lines[1].trace_id, undefined, 'no span, no trace_id');
});

test('with telemetry, each request logs one JSON line whose message is the old text line', { timeout: 10_000 }, async (t) => {
  const { url, lines } = await startApp(t);
  assert.equal((await fetch(`${url}/health`)).status, 200);
  const entry = parse(await waitFor(() => lines.find((line) => line.includes('/health')), 'the log line for /health'));
  assert.match(entry.message, /^GET \/health 200 \d+(\.\d+)?ms$/, 'the Chapter 3 text line becomes the message');
  assert.equal(entry.severity, 'INFO');
  assert.equal(entry.method, 'GET');
  assert.equal(entry.route, '/health');
  assert.equal(entry.status, 200);
  assert.equal(typeof entry.latencyMs, 'number');
  assert.match(entry.trace_id ?? '', /^[0-9a-f]{32}$/, 'the line names its trace');

  const text = [];
  const plain = createApp({ store: createMemoryStore(), auth: fakeAuth(), log: (line) => text.push(line) }).listen(0);
  await once(plain, 'listening');
  t.after(() => plain.close());
  await fetch(`http://localhost:${plain.address().port}/health`);
  assert.match(text.join('\n'), /GET \/health 200 \d+(\.\d+)?ms/, 'without telemetry, the log is exactly as before');
});

test('each request is a server span named after its route, with its store calls inside it', { timeout: 10_000 }, async (t) => {
  const store = createMemoryStore();
  const note = await store.create({ title: 'Traced', body: '', ...scope });
  const { url, otel } = await startApp(t, { store });
  assert.equal((await fetch(`${url}/notes/${note.id}`)).status, 200);
  const server = await serverSpan(otel);
  assert.equal(server.name, 'GET /notes/:id');
  assert.equal(server.attributes['http.route'], '/notes/:id');
  assert.equal(server.attributes['http.request.method'], 'GET');
  assert.equal(server.attributes['http.response.status_code'], 200);
  const get = otel.spans().find((s) => s.name === 'store.get');
  assert.ok(get, 'traceCalls makes a span named store.get');
  assert.equal(get.spanContext().traceId, server.spanContext().traceId, 'store.get is in the request\'s trace');
  assert.equal(get.parentSpanContext?.spanId, server.spanContext().spanId, 'store.get is a child of the request span');

  assert.equal((await fetch(`${url}/no-such-page`)).status, 404);
  const missing = await waitFor(() => otel.spans().find((s) => s.attributes['url.path'] === '/no-such-page'), 'the span for /no-such-page');
  assert.equal(missing.name, 'GET', 'a 404 matched no route, so its span keeps the plain method name');
  assert.equal(missing.attributes['http.route'], undefined, 'and has no http.route');
  assert.equal(missing.status.code, SpanStatusCode.UNSET, 'a 4xx is the client\'s mistake, not the server\'s: leave the status unset');
});

test('traceCalls nests: postgres.get, called inside cache.get, is its child', async (t) => {
  const otel = testTelemetry();
  t.after(() => otel.shutdown());
  const postgres = traceCalls({ get: async (id) => ({ id }) }, { tracer: otel.tracer, prefix: 'postgres' });
  const cache = traceCalls({ get: (id) => postgres.get(id) }, { tracer: otel.tracer, prefix: 'cache' }); // as server.mjs wraps the cache
  assert.deepEqual(await cache.get('n1'), { id: 'n1' }, 'a wrapped method returns what the original returns');
  const outer = otel.spans().find((s) => s.name === 'cache.get');
  const inner = otel.spans().find((s) => s.name === 'postgres.get');
  assert.ok(outer && inner, 'one span per call, named <prefix>.<method>');
  assert.equal(inner.parentSpanContext?.spanId, outer.spanContext().spanId, 'the inner call is a child: each span must be the current one while its call runs');
});

test('a request the client abandons still gets its span, its log line and its duration', { timeout: 10_000 }, async (t) => {
  const store = createMemoryStore();
  const note = await store.create({ title: 'Slow', body: '', ...scope });
  const slow = { ...store, get: async (...args) => { await sleep(300); return store.get(...args); } };
  const { url, otel, lines } = await startApp(t, { store: slow });
  await assert.rejects(fetch(`${url}/notes/${note.id}`, { signal: AbortSignal.timeout(50) }), { name: 'TimeoutError' });
  const server = await serverSpan(otel);
  assert.equal(server.name, 'GET /notes/:id', 'the route matched before the client gave up');
  assert.equal(server.attributes['error.type'], 'aborted', 'no status code was sent, so error.type says why');
  assert.equal(server.attributes['http.response.status_code'], undefined);
  assert.equal(server.status.code, SpanStatusCode.ERROR);
  const entry = parse(await waitFor(() => lines.find((line) => line.includes(' aborted ')), 'a log line for the abandoned request'));
  assert.match(entry.message, /^GET \/notes\/\S+ aborted \d+(\.\d+)?ms$/);
  assert.equal(entry.severity, 'WARNING');
  assert.equal(entry.aborted, true);
  assert.equal(entry.trace_id, server.spanContext().traceId, 'the line still leads to its trace');
  const [point] = (await otel.metric('http.server.request.duration'))?.dataPoints ?? [];
  assert.equal(point?.value.count, 1, 'and its duration still counts toward p99');
  assert.equal(point.attributes['error.type'], 'aborted');
  await waitFor(() => otel.spans().some((s) => s.name === 'store.get'), 'the slow store call to end');
});

test('a traceparent header continues the caller\'s trace', { timeout: 10_000 }, async (t) => {
  const { url, otel, lines } = await startApp(t);
  const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
  const parentId = '00f067aa0ba902b7';
  await fetch(`${url}/health`, { headers: { traceparent: `00-${traceId}-${parentId}-01` } });
  const server = await serverSpan(otel);
  assert.equal(server.spanContext().traceId, traceId, 'same trace as the caller');
  assert.equal(server.parentSpanContext?.spanId, parentId, 'the caller\'s span is the parent');
  const entry = parse(await waitFor(() => lines.find((line) => line.includes('/health')), 'the log line for /health'));
  assert.equal(entry.trace_id, traceId, 'the log line joins the same trace');
});

test('a failing request marks its span as an error and logs the error with its stack', { timeout: 10_000 }, async (t) => {
  const broken = { ...createMemoryStore(), list: async () => { throw new Error('disk on fire'); } };
  const { url, otel, lines } = await startApp(t, { store: broken });
  const res = await fetch(`${url}/notes`);
  assert.equal(res.status, 500);
  assert.ok(!(await res.text()).includes('disk on fire'), 'the client still never sees internal messages');
  const server = await serverSpan(otel);
  assert.equal(server.status.code, SpanStatusCode.ERROR, 'a 500 is an error span');
  assert.ok(server.events.some((e) => e.name === 'exception'), 'the error is recorded on the request span');
  assert.equal(otel.spans().find((s) => s.name === 'store.list')?.status.code, SpanStatusCode.ERROR, 'and on the store call that threw');
  const error = lines.map(parse).find((entry) => entry.severity === 'ERROR');
  assert.ok(error, 'one ERROR line');
  assert.equal(error.error?.message, 'disk on fire');
  assert.match(error.error?.stack ?? '', /disk on fire\n\s+at /);
  assert.equal(error.trace_id, server.spanContext().traceId, 'the error line leads to its trace');
});

test('request durations go into a histogram in seconds, with one series per route, never per URL', { timeout: 10_000 }, async (t) => {
  const store = createMemoryStore();
  const notes = [];
  for (let i = 0; i < 3; i++) notes.push(await store.create({ title: `note ${i}`, body: '', ...scope }));
  const slow = { ...store, get: async (...args) => { await sleep(20); return store.get(...args); } };
  const { url, otel } = await startApp(t, { store: slow });
  for (const note of notes) assert.equal((await fetch(`${url}/notes/${note.id}`)).status, 200);
  await waitFor(() => otel.spans().filter((s) => s.kind === SpanKind.SERVER).length === 3, 'three request spans');
  const metric = await otel.metric('http.server.request.duration');
  assert.ok(metric, 'a histogram named http.server.request.duration');
  assert.equal(metric.descriptor.unit, 's');
  const series = metric.dataPoints;
  assert.equal(series.length, 1, 'three different notes, one series: label by route, never by URL');
  const { attributes, value } = series[0];
  assert.equal(attributes['http.request.method'], 'GET');
  assert.equal(attributes['http.route'], '/notes/:id');
  assert.equal(attributes['http.response.status_code'], 200);
  assert.equal(value.count, 3);
  assert.ok(value.sum > 0.05 && value.sum < 1, `three reads of at least 20 ms each take 0.06 s or more, recorded in seconds, not ${value.sum}`);
  assert.deepEqual(value.buckets.boundaries, DURATION_BUCKETS, 'buckets in seconds, not the default ones made for milliseconds');
});

test('cache hits, misses and errors become counters; the hit rate is left to the dashboard', async (t) => {
  const otel = testTelemetry();
  t.after(() => otel.shutdown());
  const counts = { hits: 95, misses: 5, errors: 1 };
  registerAppMetrics({ meter: otel.meter, cache: { stats: () => ({ ...counts, hitRate: 0.95 }) } });
  for (const [name, value] of Object.entries(counts)) {
    const metric = await otel.metric(`notes.cache.${name}`);
    assert.ok(metric, `a metric named notes.cache.${name}`);
    assert.equal(metric.isMonotonic, true, `${name} only goes up, so it's a counter and a dashboard can take its rate`);
    assert.equal(metric.dataPoints[0].value, value);
  }
  counts.hits = 120;
  assert.equal((await otel.metric('notes.cache.hits')).dataPoints[0].value, 120, 'read fresh on every collection');
});

test('queue.depth() counts waiting, pending, retrying and dead jobs, and becomes a gauge', { timeout: 10_000 }, async (t) => {
  const { redis, prefix, cleanup } = await testRedis();
  t.after(cleanup);
  const name = `${prefix}jobs`;
  const queue = createQueue({ redis, name, log: quiet, retryDelayMs: () => 60_000 });
  assert.deepEqual(await queue.depth(), { waiting: 0, pending: 0, retrying: 0, dead: 0 }, 'nothing queued yet, and no error');
  await queue.setup();
  for (let i = 0; i < 5; i++) await queue.enqueue({ type: 'flaky', payload: {}, ownerId: TEST_USER.id });
  let runs = 0;
  const handlers = {
    flaky: async () => {
      if (++runs === 1) throw new Error('timed out'); // the first job will retry in a minute
      throw new PermanentError('the page answered 404'); // the second is dead at once
    },
  };
  await queue.processOnce(handlers);
  await queue.processOnce(handlers);
  // A third job is delivered to a worker that never acknowledges it, as if it crashed.
  await redis.xReadGroup('workers', 'crashed-worker', { key: name, id: '>' }, { COUNT: 1 });
  assert.deepEqual(await queue.depth(), { waiting: 2, pending: 1, retrying: 1, dead: 1 });

  const otel = testTelemetry();
  t.after(() => otel.shutdown());
  registerAppMetrics({ meter: otel.meter, queue });
  const metric = await otel.metric('notes.queue.depth');
  assert.ok(metric, 'a metric named notes.queue.depth');
  const byState = Object.fromEntries(metric.dataPoints.map((p) => [p.attributes.state, p.value]));
  assert.deepEqual(byState, { waiting: 2, pending: 1, retrying: 1, dead: 1 });
});
