import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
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
async function waitFor(find, what, ms = 2_000) {
  for (const end = performance.now() + ms; performance.now() < end;) {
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
  const old = []; // what the app still sends to log, the old text logger
  const logger = createLogger({ write: (line) => lines.push(line) });
  const server = createApp({
    store: traceCalls(store, { tracer: otel.tracer, prefix: 'store' }),
    auth: fakeAuth(),
    log: (line) => old.push(line),
    telemetry: { tracer: otel.tracer, meter: otel.meter, logger },
    ...options,
  }).listen(0);
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await otel.shutdown();
  });
  return { url: `http://localhost:${server.address().port}`, otel, lines, old };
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
  assert.equal(error.error.name, 'Error', 'and its name');

  lines.length = 0;
  logger.info('kept', { time: 'yesterday', severity: 'DEBUG', message: 'replaced' });
  assert.deepEqual(parse(lines[0]), { time: '2027-03-01T09:00:00.000Z', severity: 'INFO', message: 'kept' }, 'a field can\'t replace time, severity or message');
  logger.warn('retrying', { cause: new TypeError('no such host') });
  assert.equal(parse(lines[1]).cause?.message, 'no such host', 'an Error in any field, not only one named error');
  const refused = Object.assign(new AggregateError([Object.assign(new Error('connect ECONNREFUSED ::1:5432'), { code: 'ECONNREFUSED' })]), { code: 'ECONNREFUSED' });
  logger.error('no database', { error: refused });
  const { message, code } = parse(lines[2]).error;
  assert.deepEqual([message, code], ['ECONNREFUSED', 'ECONNREFUSED'], 'an Error with an empty message is logged with its code');
  let ms = 0;
  const ticking = createLogger({ write: (line) => lines.push(line), now: () => new Date(ms++) });
  ticking.info('first');
  ticking.info('second');
  assert.notEqual(parse(lines[3]).time, parse(lines[4]).time, 'each line has its own time');
  const errorsOnly = createLogger({ write: () => assert.fail('level: ERROR drops WARNING'), level: 'ERROR' });
  errorsOnly.warn('unusual');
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
  // Without an SDK, the API hands out spans whose ids are all zeros.
  trace.getTracer('no SDK').startActiveSpan('nothing', () => logger.info('not a real span'));
  assert.equal(lines[2].trace_id, undefined, 'an invalid span context is no trace: trace.isSpanContextValid()');
});

test('with telemetry, each request logs one JSON line whose message is the old text line', { timeout: 10_000 }, async (t) => {
  const refuse = { ...fakeAuth(), requireUser: (req, res) => res.status(401).json({}) };
  const { url, lines, old, otel } = await startApp(t, { auth: refuse });
  assert.equal((await fetch(`${url}/health`, { headers: { cookie: 'sid=s3cret', authorization: 'Bearer s3cret' } })).status, 200);
  const entry = parse(await waitFor(() => lines.find((line) => line.includes('/health')), 'the log line for /health'));
  assert.match(entry.message, /^GET \/health 200 \d+(\.\d+)?ms$/, 'the Chapter 3 text line becomes the message');
  assert.equal(entry.severity, 'INFO');
  assert.equal(entry.method, 'GET');
  assert.equal(entry.path, '/health');
  assert.equal(entry.route, '/health');
  assert.equal(entry.status, 200);
  assert.equal(typeof entry.latencyMs, 'number');
  assert.ok(Math.abs(entry.latencyMs - parseFloat(entry.message.split(' ').at(-1))) < 0.1, 'latencyMs is the message\'s number, in milliseconds');
  assert.match(entry.trace_id ?? '', /^[0-9a-f]{32}$/, 'the line names its trace');

  // POST: req's own 'close' fires once the body is read, long before the response is sent.
  const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal((await post('/notes/42?from=app', '{"title":"s3cret"}')).status, 401);
  const refused = parse(await waitFor(() => lines.find((line) => line.includes('/notes/42')), 'the log line for a refused request'));
  assert.match(refused.message, /^POST \/notes\/42\?from=app 401 /, 'the message has the URL as it arrived');
  assert.equal(refused.severity, 'INFO', 'a 4xx is the client\'s mistake: every response that was sent logs at INFO');
  assert.equal(refused.status, 401, 'logged when the response is sent, not when the request has been read');
  assert.equal(refused.path, '/notes/42', 'the whole path: inside app.use(\'/notes\', ...), Express shortens req.path to /42');
  assert.equal((await post('/notes', '{"title": ')).status, 400);
  await waitFor(() => lines.find((line) => line.includes('POST /notes 400')), 'the log line for a body that isn\'t JSON: telemetry comes before express.json()');
  assert.equal(lines.length, 3, 'one line per request');
  assert.ok(!lines.join().includes('s3cret'), 'cookies, tokens and bodies never reach the log');
  assert.ok(!JSON.stringify(otel.spans().map((s) => s.attributes)).includes('s3cret'), 'nor the spans');
  assert.deepEqual(old, [], 'the old text line is not logged as well');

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
  const auth = fakeAuth();
  auth.router.use('/admin', express.Router().get('/users/:id', (req, res) => res.json({}))); // a router mounted at a path
  const { url, otel, lines } = await startApp(t, { store, auth });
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

  await fetch(`${url}/admin/users/7`);
  await waitFor(() => otel.spans().some((s) => s.name === 'GET /admin/users/:id'), 'a span named with the router\'s own path, req.baseUrl');
  assert.ok(!lines.join().includes(TEST_USER.email), 'and no email in the log');

  assert.equal((await fetch(`${url}/no-such-page?code=s3cret`)).status, 404);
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

  const boom = Object.assign(new Error('boom'), { status: 400 });
  const target = { size: 3, update: async (...args) => { await sleep(20); return args; }, fail: async () => { throw boom; } };
  const original = target.update;
  const traced = traceCalls(target, { tracer: otel.tracer, prefix: 't' });
  assert.equal(traced.size, 3, 'a property that isn\'t a method is kept');
  assert.equal(target.update, original, 'the target itself is left as it was');
  assert.deepEqual(await traced.update('id', { body: 's3cret' }, scope), ['id', { body: 's3cret' }, scope], 'every argument is passed on');
  assert.ok(!JSON.stringify(otel.spans().map((s) => s.attributes)).includes('s3cret'), 'and none of them ends up in the span');
  const [seconds, nanos] = otel.spans().find((s) => s.name === 't.update').duration;
  assert.ok(seconds * 1000 + nanos / 1e6 > 15, 'the span ends when the call does, not when it starts');
  await assert.rejects(traced.fail(), (err) => err === boom, 'the same error is thrown again, with its status and code');
  assert.ok(otel.spans().find((s) => s.name === 't.fail').events.some((e) => e.name === 'exception'), 'and recorded on the span');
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
  assert.equal(entry.status, undefined, 'no status was sent, so none is logged');
  assert.equal(entry.trace_id, server.spanContext().traceId, 'the line still leads to its trace');
  const [point] = (await otel.metric('http.server.request.duration'))?.dataPoints ?? [];
  assert.equal(point?.value.count, 1, 'and its duration still counts toward p99');
  assert.equal(point.attributes['error.type'], 'aborted');
  assert.ok(!Object.values(point.attributes).join().includes(note.id), 'no id in a label');
  await waitFor(() => otel.spans().some((s) => s.name === 'store.get'), 'the slow store call to end');
});

// Runs the real server.mjs, as Step 5 wires it, for one GET /health and a SIGTERM. Returns its exit code and its output.
async function runServer(t, endpoint) {
  const probe = http.createServer().listen(0);
  await once(probe, 'listening');
  const PORT = String(probe.address().port);
  await new Promise((r) => probe.close(r));
  const child = spawn(process.execPath, ['server.mjs'], { env: { PATH: process.env.PATH, PORT, DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none', OTEL_EXPORTER_OTLP_ENDPOINT: endpoint } });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  // On a busy machine, loading telemetry can take seconds. A server that ended won't start, so say so at once.
  await waitFor(() => {
    assert.equal(child.exitCode, null, `server.mjs ended before it was listening:\n${output}`);
    return output.includes('listening on port');
  }, 'server.mjs to start', 10_000);
  await fetch(`http://127.0.0.1:${PORT}/health`);
  child.kill('SIGTERM');
  const [code] = await once(child, 'exit');
  return { code, output };
}

test('a traceparent header continues the caller\'s trace', { timeout: 40_000 }, async (t) => {
  const { url, otel, lines } = await startApp(t);
  const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
  const parentId = '00f067aa0ba902b7';
  await fetch(`${url}/health`, { headers: { traceparent: `00-${traceId}-${parentId}-01` } });
  const server = await serverSpan(otel);
  assert.equal(server.spanContext().traceId, traceId, 'same trace as the caller');
  assert.equal(server.parentSpanContext?.spanId, parentId, 'the caller\'s span is the parent');
  const entry = parse(await waitFor(() => lines.find((line) => line.includes('/health')), 'the log line for /health'));
  assert.equal(entry.trace_id, traceId, 'the log line joins the same trace');

  // Step 5: server.mjs sends its spans and metrics to the endpoint, the last ones when it stops.
  const received = {};
  const collector = http.createServer(async (req, res) => {
    received[req.url] = (received[req.url] ?? '') + (await req.setEncoding('utf8').toArray()).join('');
    res.end('{}');
  }).listen(0);
  t.after(() => collector.close());
  await once(collector, 'listening');
  const run = await runServer(t, `http://127.0.0.1:${collector.address().port}`);
  assert.equal(run.code, 0, run.output);
  assert.match(received['/v1/traces'] ?? '', /notes-app[^]*GET \/health/, 'onShutdown ends with otel.shutdown(), which sends the last spans');
  assert.match(received['/v1/metrics'] ?? '', /http\.server\.request\.duration/, 'and the last metrics');
  assert.ok(run.output.trim().split('\n').map(parse).some((e) => e.message.startsWith('GET /health 200') && e.trace_id), 'every line server.mjs prints is JSON');
  const alone = await runServer(t, `http://127.0.0.1:1`);
  assert.equal(alone.code, 0, `a collector that's down mustn't fail a deploy:\n${alone.output}`);
});

test('a failing request marks its span as an error and logs the error with its stack', { timeout: 10_000 }, async (t) => {
  const broken = { ...createMemoryStore(), list: async () => { throw new Error('disk on fire'); } };
  const { url, otel, lines, old } = await startApp(t, { store: broken });
  const res = await fetch(`${url}/notes`);
  assert.equal(res.status, 500);
  assert.ok(!(await res.text()).includes('disk on fire'), 'the client still never sees internal messages');
  const server = await serverSpan(otel);
  assert.equal(server.status.code, SpanStatusCode.ERROR, 'a 500 is an error span');
  assert.equal(server.attributes['http.response.status_code'], 500, 'reportError leaves the span open: the close listener ends it');
  assert.ok(server.events.some((e) => e.name === 'exception'), 'the error is recorded on the request span');
  assert.equal(otel.spans().find((s) => s.name === 'store.list')?.status.code, SpanStatusCode.ERROR, 'and on the store call that threw');
  const error = lines.map(parse).find((entry) => entry.severity === 'ERROR');
  assert.ok(error, 'one ERROR line');
  assert.equal(error.error?.message, 'disk on fire');
  assert.match(error.error?.stack ?? '', /disk on fire\n\s+at /);
  assert.equal(error.trace_id, server.spanContext().traceId, 'the error line leads to its trace');
  assert.deepEqual(old, [], 'and is logged once');

  const importUrl = (address) => fetch(`${url}/imports`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: address }) });
  assert.equal((await importUrl('http://127.0.0.1/')).status, 400);
  assert.equal((await importUrl('http://8.8.8.8/')).status, 503, 'no queue');
  const imports = await waitFor(() => { const found = otel.spans().filter((s) => s.name === 'POST /imports'); return found.length === 2 && found; }, 'two spans for POST /imports');
  assert.deepEqual(imports.map((s) => s.status.code), [SpanStatusCode.UNSET, SpanStatusCode.ERROR], 'an error with a 4xx status is the client\'s; a 503 no error handler saw is still an error span');
  assert.equal(lines.map(parse).filter((entry) => entry.severity === 'ERROR').length, 1, 'a 4xx is not logged as an error');
});

test('request durations go into a histogram in seconds, with one series per route, never per URL', { timeout: 10_000 }, async (t) => {
  const store = createMemoryStore();
  const notes = [];
  for (let i = 0; i < 3; i++) notes.push(await store.create({ title: `note ${i}`, body: '', ...scope }));
  const slow = { ...store, get: async (...args) => { await sleep(20); return store.get(...args); } };
  const { url, otel } = await startApp(t, { store: slow });
  for (const note of notes) assert.equal((await fetch(`${url}/notes/${note.id}`)).status, 200);
  await waitFor(() => otel.spans().filter((s) => s.kind === SpanKind.SERVER).length === 3, 'three request spans');
  for (const path of ['/nope-1', '/nope-2']) assert.equal((await fetch(url + path)).status, 404);
  await waitFor(() => otel.spans().filter((s) => s.kind === SpanKind.SERVER).length === 5, 'two more request spans');
  const metric = await otel.metric('http.server.request.duration');
  assert.ok(metric, 'a histogram named http.server.request.duration');
  assert.equal(metric.descriptor.unit, 's');
  const missing = metric.dataPoints.filter((p) => p.attributes['http.response.status_code'] === 404);
  const series = metric.dataPoints.filter((p) => !missing.includes(p));
  assert.equal(series.length, 1, 'three different notes, one series: label by route, never by URL');
  assert.deepEqual(missing.map((p) => [p.value.count, p.attributes['http.route']]), [[2, undefined]], 'two unknown URLs, one series: a 404 is counted too, with no route');
  assert.ok(!/nope|test@example|00000001/.test(JSON.stringify(metric.dataPoints.map((p) => p.attributes))), 'no path and no user in a label');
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
  for (let i = 0; i < 5; i++) await queue.enqueue({ type: 'flaky', payload: {}, ownerId: TEST_USER.id });
  assert.deepEqual(await queue.depth(), { waiting: 5, pending: 0, retrying: 0, dead: 0 }, 'no worker has ever started, so there is no group yet: all 5 are waiting');
  await redis.xGroupCreate(name, 'another-group', '$'); // some other consumer of the stream, with nothing left to read
  await queue.setup();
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
  assert.equal(metric.isMonotonic, undefined, 'a gauge: it goes up and down');
  const byState = Object.fromEntries(metric.dataPoints.map((p) => [p.attributes.state, p.value]));
  assert.deepEqual(byState, { waiting: 2, pending: 1, retrying: 1, dead: 1 });
  await queue.enqueue({ type: 'flaky', payload: {}, ownerId: TEST_USER.id });
  const waiting = (await otel.metric('notes.queue.depth')).dataPoints.find((p) => p.attributes.state === 'waiting');
  assert.equal(waiting.value, 3, 'read fresh on every collection');

  const down = testTelemetry();
  t.after(() => down.shutdown());
  registerAppMetrics({ meter: down.meter, queue: { depth: async () => { throw new Error('redis is down'); } } });
  assert.deepEqual((await down.metric('notes.queue.depth'))?.dataPoints ?? [], [], 'a depth nobody could read is not reported as 0');
});
