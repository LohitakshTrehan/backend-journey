import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import dns from 'node:dns/promises';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createQueue, PermanentError } from '../queue.mjs';
import { createJobHandlers, fetchTitle } from '../jobs.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';
import { testRedis } from './redis.mjs';

const ADA = TEST_USER;
const BOB = Object.freeze({ id: '00000000-0000-4000-8000-000000000002', email: 'bob@example.com', role: 'user' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let redis, prefix, cleanup, pool, store;

before(async () => {
  ({ redis, prefix, cleanup } = await testRedis());
  const url = await freshDatabase('ch09');
  await migrate(url, { log: () => {} });
  pool = new pg.Pool({ connectionString: url });
  for (const user of [ADA, BOB]) await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  store = createPgStore(pool);
});
after(async () => {
  await cleanup();
  await pool.end();
});

// Each test gets its own queue, named under this file's Redis prefix.
let queues = 0;
const queueName = () => `${prefix}jobs${++queues}`;
async function newQueue(options = {}) {
  const queue = createQueue({ redis, name: options.name ?? queueName(), log: () => {}, ...options });
  await queue.setup();
  return queue;
}
// Runs jobs until there's nothing left to do right now.
async function drain(queue, handlers) {
  while (await queue.processOnce(handlers));
}
// The import handler, with a fake fetch, so these tests never touch the network.
const importHandlers = () => createJobHandlers({ store, fetchPage: async (url) => ({ url: new URL(url), title: 'Example page' }) });

test('a job runs once, records its result and is acknowledged', { timeout: 10_000 }, async () => {
  const name = queueName();
  const queue = await newQueue({ name });
  const seen = [];
  const id = await queue.enqueue({ type: 'double', payload: { n: 21 }, ownerId: ADA.id });
  assert.equal((await queue.status(id)).status, 'queued');
  const statuses = [];
  const handlers = { double: async (job) => { seen.push(job); statuses.push((await queue.status(job.id)).status); return { result: job.payload.n * 2 }; } };
  await drain(queue, handlers);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].id, id);
  assert.deepEqual(seen[0].payload, { n: 21 });
  assert.deepEqual([seen[0].type, seen[0].ownerId, seen[0].attempt], ['double', ADA.id, 1]);
  assert.deepEqual(statuses, ['running']);
  const job = await queue.status(id);
  assert.equal(job.status, 'succeeded');
  assert.equal(job.attempts, 1);
  assert.deepEqual(job.result, { result: 42 });
  assert.equal((await redis.xPending(name, 'workers')).pending, 0, 'a finished job must be acknowledged');

  // A duplicate delivery of a finished job is acknowledged and not run. So is an entry whose record is gone, but that one leaves a dead letter.
  const gone = randomUUID();
  for (const entry of [id, gone]) await redis.xAdd(name, '*', { id: entry });
  for (let i = 0; i < 3; i++) await queue.processOnce(handlers);
  assert.equal(seen.length, 1, 'a finished job must not run again');
  assert.deepEqual([(await queue.status(id)).status, (await queue.status(id)).attempts], ['succeeded', 1]);
  assert.deepEqual((await redis.xRange(`${name}:dead`, '-', '+')).map((e) => e.message.id), [gone], 'a job whose record is gone must not vanish without a trace');
  assert.equal((await redis.xPending(name, 'workers')).pending, 0);

  // One call takes one job, and leaves the others for other workers.
  for (const n of [1, 2, 3]) await queue.enqueue({ type: 'double', payload: { n }, ownerId: ADA.id });
  assert.equal(await queue.processOnce(handlers), 1);
  assert.equal(seen.length, 2, 'one call runs at most one job');
  await drain(queue, handlers);
  assert.deepEqual(seen.map((job) => job.payload.n), [21, 1, 2, 3], 'every job runs');
});

test('a failing job waits out its backoff, then runs again', { timeout: 10_000 }, async () => {
  let clock = 1_000_000;
  const name = queueName();
  const delays = [];
  const queue = await newQueue({ name, now: () => clock, retryDelayMs: (attempt) => { delays.push(attempt); return 5000; } });
  let calls = 0;
  const handlers = { flaky: async () => { if (++calls === 1) throw new Error('upstream answered 503'); return 'ok'; } };
  const id = await queue.enqueue({ type: 'flaky', payload: {}, ownerId: ADA.id });
  await drain(queue, handlers);
  let job = await queue.status(id);
  assert.equal(calls, 1);
  assert.equal(job.status, 'retrying');
  assert.equal(job.lastError, 'upstream answered 503');
  assert.deepEqual(delays, [1], 'retryDelayMs gets the number of the attempt that failed');
  assert.equal((await redis.xPending(name, 'workers')).pending, 0, 'a retry is scheduled and its entry acknowledged, or the job runs twice');
  clock += 4000;
  await drain(queue, handlers);
  assert.equal(calls, 1, 'a retry must not run before its backoff is over');
  clock += 1001;
  await drain(queue, handlers);
  job = await queue.status(id);
  assert.equal(calls, 2);
  assert.equal(job.status, 'succeeded');
  assert.equal(job.attempts, 2);
});

test('after maxAttempts, or at once for a permanent error, a job goes to the dead-letter stream', { timeout: 10_000 }, async () => {
  const name = queueName();
  const queue = await newQueue({ name, maxAttempts: 3, retryDelayMs: () => 0 });
  let calls = 0;
  const broken = await queue.enqueue({ type: 'broken', payload: {}, ownerId: ADA.id });
  await drain(queue, { broken: async () => { calls++; throw new Error(`attempt ${calls} failed`); } });
  assert.equal(calls, 3);
  assert.equal((await queue.status(broken)).status, 'dead');
  assert.equal((await queue.status(broken)).lastError, 'attempt 3 failed');

  let permanentCalls = 0;
  const hopeless = await queue.enqueue({ type: 'gone', payload: {}, ownerId: ADA.id });
  await drain(queue, { gone: async () => { permanentCalls++; throw new PermanentError('The page answered 404'); } });
  assert.equal(permanentCalls, 1, 'a permanent error is never retried');
  assert.equal((await queue.status(hopeless)).status, 'dead');

  const unknown = await queue.enqueue({ type: 'nobody-handles-this', payload: {}, ownerId: ADA.id });
  await drain(queue, {});
  assert.deepEqual([(await queue.status(unknown)).status, (await queue.status(unknown)).attempts], ['dead', 1], 'no handler for a type is a permanent error');

  await redis.xAdd(name, '*', { id: hopeless }); // a duplicate delivery of a dead job
  await queue.processOnce({ gone: async () => { permanentCalls++; } });
  assert.equal(permanentCalls, 1, 'a dead job must not run again');

  // Each outcome is one transaction. With separate commands, a crash between two of them loses the job, or runs it twice.
  let handled = false;
  const WRITES = ['xAck', 'xAdd', 'zAdd', 'hSet', 'expire'];
  const connection = new Proxy(redis, {
    get(client, key) {
      if (handled && WRITES.includes(key)) return async () => { throw new Error(`the worker crashed at a ${key} outside MULTI`); };
      return typeof client[key] === 'function' ? client[key].bind(client) : client[key];
    },
  });
  const fragile = createQueue({ redis: connection, name: `${name}-tx`, log: () => {} });
  await fragile.setup();
  const outcomes = { fine: 'succeeded', flaky: 'retrying', gone: 'dead' };
  const after = (fn) => async () => { handled = true; return fn(); };
  const handlers = { fine: after(() => 'ok'), flaky: after(() => { throw new Error('503'); }), gone: after(() => { throw new PermanentError('404'); }) };
  for (const [type, expected] of Object.entries(outcomes)) {
    handled = false;
    const id = await fragile.enqueue({ type, payload: {}, ownerId: ADA.id });
    await fragile.processOnce(handlers);
    assert.equal((await fragile.status(id)).status, expected);
  }

  const dead = await redis.xRange(`${name}:dead`, '-', '+');
  assert.deepEqual(dead.map((e) => e.message.id), [broken, hopeless, unknown]);
  assert.equal(dead[0].message.error, 'attempt 3 failed');
  assert.equal((await redis.xPending(name, 'workers')).pending, 0, 'a dead job must be acknowledged');
  assert.equal(dead[1].message.error, 'The page answered 404');
});

test("another worker takes over a job whose worker crashed, once it's been idle for claimIdleMs", { timeout: 10_000 }, async () => {
  const name = queueName();
  const a = await newQueue({ name, consumer: 'worker-a', claimIdleMs: 100 });
  const b = await newQueue({ name, consumer: 'worker-b', claimIdleMs: 100 });
  const id = await a.enqueue({ type: 'task', payload: {}, ownerId: ADA.id });
  const second = await a.enqueue({ type: 'task', payload: {}, ownerId: ADA.id });
  // Worker A reads two jobs, then dies before finishing them.
  await redis.xReadGroup('workers', 'worker-a', { key: name, id: '>' }, { COUNT: 2 });
  let runs = 0;
  const ran = [];
  const handlers = { task: async (job) => { runs++; ran.push(job.id); } };
  assert.equal(await b.processOnce(handlers), 0, 'too early: worker A may still be busy with it');
  await sleep(150);
  assert.equal(await b.processOnce(handlers), 1);
  assert.equal(runs, 1);
  assert.equal((await a.status(id)).status, 'succeeded');
  const fresh = await a.enqueue({ type: 'task', payload: {}, ownerId: ADA.id });
  await drain(b, handlers);
  assert.deepEqual(ran, [id, second, fresh], 'crashed jobs come first, or a busy stream would keep them waiting forever');

  // Worker A is slow, not dead: B takes its job over, A finishes it, and then B fails. The job is still done.
  const slow = await a.enqueue({ type: 'task', payload: {}, ownerId: ADA.id });
  let finishA, failB;
  const first = a.processOnce({ task: () => new Promise((resolve) => (finishA = resolve)) });
  await sleep(150);
  let again;
  const taken = new Promise((resolve) => {
    again = b.processOnce({ task: () => new Promise((_, reject) => { failB = reject; resolve(); }) });
  });
  await Promise.race([taken, again]);
  assert.ok(failB, 'a job that ran past claimIdleMs without an ack is taken over');
  finishA('done');
  await first;
  failB(new Error('upstream answered 503'));
  await again;
  assert.equal((await a.status(slow)).status, 'succeeded', "a late failure must not undo another worker's success");
  assert.equal(await redis.zCard(`${name}:delayed`), 0);
  assert.equal((await redis.xPending(name, 'workers')).pending, 0);

  // One XAUTOCLAIM looks at only ten entries. Behind twelve that another worker is busy with, a crashed job is still found.
  const crowded = queueName();
  const c = await newQueue({ name: crowded, consumer: 'worker-c' }); // claimIdleMs is 60 s
  const ids = [];
  for (let i = 0; i < 13; i++) ids.push(await c.enqueue({ type: 'task', payload: {}, ownerId: ADA.id }));
  const read = await redis.xReadGroup('workers', 'worker-a', { key: crowded, id: '>' }, { COUNT: 13 });
  await redis.xClaim(crowded, 'workers', 'worker-a', 0, read[0].messages.at(-1).id, { IDLE: 120_000 });
  for (let i = 0; i < 3; i++) await c.processOnce(handlers);
  assert.deepEqual(ran.slice(3), [ids.at(-1)], 'pass the nextId of one XAUTOCLAIM to the next');
});

test('a job that crashes its worker every time is dead-lettered instead of looping forever', { timeout: 10_000 }, async () => {
  const name = queueName();
  const options = { name, maxAttempts: 2, claimIdleMs: 50 };
  let starts = 0;
  const handlers = { poison: () => { starts++; return new Promise(() => {}); } }; // never finishes, like a crash
  const first = await newQueue({ ...options, consumer: 'w1' });
  const id = await first.enqueue({ type: 'poison', payload: {}, ownerId: ADA.id });
  first.processOnce(handlers).catch(() => {}); // worker 1 "crashes" mid-job
  await sleep(100);
  (await newQueue({ ...options, consumer: 'w2' })).processOnce(handlers).catch(() => {}); // so does worker 2
  await sleep(100);
  assert.equal(await (await newQueue({ ...options, consumer: 'w3' })).processOnce(handlers), 1);
  assert.equal(starts, 2, 'the job ran maxAttempts times, and no more');
  const job = await first.status(id);
  assert.equal(job.status, 'dead');
  assert.match(job.lastError, /gave up after 2 attempts/);
  assert.equal(await redis.xLen(`${name}:dead`), 1);
});

test('on shutdown, work() finishes the job in hand, then stops', { timeout: 15_000 }, async (t) => {
  const name = queueName();
  // A connection that's down at first, counts its calls, and comes back to a Redis that lost the consumer group.
  let down = true, failed = 0, reads = 0;
  const connection = new Proxy(redis, {
    get(client, key) {
      if (typeof client[key] !== 'function') return client[key];
      if (down) return async () => { failed++; await sleep(1); throw new Error('The client is offline'); };
      if (key === 'xReadGroup') reads++;
      return client[key].bind(client);
    },
  });
  const logged = [];
  const queue = createQueue({ redis: connection, name, log: (line) => logged.push(line) });
  const stop = new AbortController();
  t.after(() => stop.abort());
  let started;
  const running = new Promise((r) => (started = r));
  const working = queue.work({ slow: async () => { started(); await sleep(200); return 'done'; } }, { signal: stop.signal, blockMs: 100 });
  // Another worker, on a Redis that lost the group and can't make it again: it's out of memory, say.
  let tries = 0;
  const full = new Proxy({}, { get: () => async () => { tries++; await sleep(1); throw new Error('NOGROUP No such consumer group'); } });
  const stopStuck = new AbortController();
  t.after(() => stopStuck.abort());
  const stuck = createQueue({ redis: full, name, log: () => {} }).work({}, { signal: stopStuck.signal });
  await sleep(300);
  assert.ok(tries <= 2, `when setup() fails too, work() must wait a second, not try ${tries} times in 0.3 s`);
  stopStuck.abort();
  assert.ok(failed <= 1, `work() must wait a second after an error, not try ${failed} times in 0.3 s`);
  assert.equal(logged.length, 1, 'and log it');
  down = false;
  await sleep(1200);
  assert.ok(reads > 0 && reads < 20, `an idle worker must block in XREADGROUP, not read ${reads} times in half a second`);

  const id = await queue.enqueue({ type: 'slow', payload: {}, ownerId: ADA.id });
  await Promise.race([running, working]); // work() must have started the job
  const next = await queue.enqueue({ type: 'slow', payload: {}, ownerId: ADA.id });
  stop.abort(); // SIGTERM arrives mid-job
  await working;
  assert.equal((await queue.status(id)).status, 'succeeded');
  assert.equal((await queue.status(next)).status, 'queued', 'no new job after SIGTERM');
  await stuck;
  assert.equal((await redis.xPending(name, 'workers')).pending, 0);
});

test('running the same import job twice creates exactly one note', { timeout: 10_000 }, async (t) => {
  const handlers = importHandlers();
  const job = { id: randomUUID(), type: 'import', payload: { url: 'https://example.com/a' }, ownerId: ADA.id, attempt: 1 };
  const first = await handlers.import(job);
  const again = await handlers.import({ ...job, attempt: 2 }); // redelivered: the worker died before its ack
  assert.deepEqual(first, { noteId: job.id });
  assert.deepEqual(again, first);
  const { rows } = await pool.query('SELECT id, title FROM notes WHERE owner_id = $1', [ADA.id]);
  assert.deepEqual(rows, [{ id: job.id, title: 'Example page' }]);
  const note = await store.get(job.id, { ownerId: ADA.id });
  assert.deepEqual([note.body, note.tags], ['https://example.com/a', ['imported']]);
  await assert.rejects(store.create({ id: job.id, title: 'copy', body: '', ownerId: ADA.id }), (err) => err.code === 'already_exists' && err.status === 409);
  // Only that error means "already done". Any other failure must reach the queue, so the job is retried.
  await assert.rejects(store.create({ id: 'not-a-uuid', title: 'x', body: '', ownerId: ADA.id }), (err) => err.code !== 'already_exists');
  await assert.rejects(store.create({ id: randomUUID(), title: null, body: '', ownerId: ADA.id }), (err) => err.code !== 'already_exists');
  const broken = createJobHandlers({ store: { get: async () => null, create: async () => { throw new Error('connection refused'); } }, fetchPage: async (url) => ({ url: new URL(url), title: 'x' }) });
  await assert.rejects(broken.import({ ...job, id: randomUUID() }), /connection refused/, 'a note that was not saved is not a success');
  // Two workers at once: neither finds the note, so Postgres refuses the second one's insert.
  const racing = createJobHandlers({ store: { ...store, get: async () => null }, fetchPage: async (url) => ({ url: new URL(url), title: 'x' }) });
  assert.deepEqual(await racing.import(job), { noteId: job.id }, "'already_exists' means the work is done");
  // A worker made the note, then died before its ack. The page may be gone by the time the job runs again.
  const gone = createJobHandlers({ store, fetchPage: async () => { throw new PermanentError('The page answered 404'); } });
  assert.deepEqual(await gone.import(job), { noteId: job.id }, 'the note exists, so the work is done: look for it before you fetch');
  // Trouble with DNS passes, so it must be retried. A blocked address never will.
  const lookup = t.mock.method(dns, 'lookup', async () => { throw Object.assign(new Error('getaddrinfo EAI_AGAIN example.com'), { code: 'EAI_AGAIN' }); });
  await assert.rejects(fetchTitle('https://example.com/'), (err) => !err.permanent);
  lookup.mock.mockImplementation(async () => [{ address: '10.0.0.7', family: 4 }]);
  await assert.rejects(fetchTitle('https://example.com/'), (err) => err.permanent === true);
});

test('POST /imports answers 202 with a job; GET /jobs/:id shows it finish, to its owner only', { timeout: 15_000 }, async (t) => {
  const name = queueName();
  const queue = await newQueue({ name });
  const start = async (user, q = queue) => {
    const server = createApp({ store, auth: fakeAuth(user), log: () => {}, queue: q }).listen(0);
    await once(server, 'listening');
    t.after(() => server.close());
    const base = `http://localhost:${server.address().port}`;
    return (method, path, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  };
  const [ada, bob] = await Promise.all([start(ADA), start(BOB)]);

  const res = await ada('POST', '/imports', { url: 'http://93.184.215.14/page', ownerId: BOB.id }); // the owner comes from the session
  assert.equal(res.status, 202);
  const { id, status } = await res.json();
  assert.equal(status, 'queued');
  assert.equal(res.headers.get('location'), `/jobs/${id}`);
  assert.equal((await (await ada('GET', `/jobs/${id}`)).json()).status, 'queued');

  await drain(queue, importHandlers());
  const job = await (await ada('GET', `/jobs/${id}`)).json();
  assert.deepEqual(job, { id, type: 'import', status: 'succeeded', attempts: 1, result: { noteId: id } });
  assert.equal((await (await ada('GET', `/notes/${id}`)).json()).title, 'Example page');
  assert.equal((await bob('GET', `/jobs/${id}`)).status, 404, "another user's job looks missing");

  const blocked = await ada('POST', '/imports', { url: 'http://127.0.0.1/admin' });
  assert.equal(blocked.status, 400, 'a bad URL is refused before anything is queued');
  assert.equal(await redis.xLen(name), 1);

  const { id: lost } = await (await ada('POST', '/imports', { url: 'http://93.184.215.14/gone' })).json();
  await drain(queue, { import: async () => { throw new PermanentError('The page answered 404'); } });
  const failed = await (await ada('GET', `/jobs/${lost}`)).json();
  assert.deepEqual([failed.status, failed.error], ['dead', 'The page answered 404']);

  // A job that fails once, then succeeds, shows its result, and no longer its old error.
  const quick = await newQueue({ retryDelayMs: () => 0 });
  const retrying = await start(ADA, quick);
  const { id: second } = await (await retrying('POST', '/imports', { url: 'http://93.184.215.14/page' })).json();
  await quick.processOnce({ import: async () => { throw new Error('The page answered 503'); } });
  assert.equal((await (await retrying('GET', `/jobs/${second}`)).json()).error, 'The page answered 503');
  await drain(quick, { import: async () => 'done' });
  assert.deepEqual(await (await retrying('GET', `/jobs/${second}`)).json(), { id: second, type: 'import', status: 'succeeded', attempts: 2, result: 'done' });

  // Fail closed: with no queue, or one that can't store the job, the client must hear about it.
  const down = async () => { throw new Error('The client is offline'); };
  const offline = { enqueue: down, status: down };
  const silent = { exec: () => new Promise(() => {}) }; // a Redis that takes the commands and never answers
  for (const command of ['hSet', 'expire', 'xAdd']) silent[command] = () => silent;
  const hung = createQueue({ redis: { multi: () => silent }, timeoutMs: 50 });
  for (const send of [await start(ADA, null), await start(ADA, offline), await start(ADA, hung)]) {
    const refused = await send('POST', '/imports', { url: 'http://93.184.215.14/page' });
    assert.deepEqual([refused.status, refused.headers.get('retry-after'), (await refused.json()).error.code], [503, '5', 'unavailable']);
  }
  const unreadable = await (await start(ADA, offline))('GET', `/jobs/${id}`);
  assert.deepEqual([unreadable.status, unreadable.headers.get('retry-after'), (await unreadable.json()).error.code], [503, '5', 'unavailable'], 'nobody knows how the job is doing, so ask the client to come back');
  assert.equal((await (await start(ADA, null))('GET', `/jobs/${id}`)).status, 404);
});
