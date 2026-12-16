import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createApp } from '../app.mjs';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createQueue, PermanentError } from '../queue.mjs';
import { createJobHandlers } from '../jobs.mjs';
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

test('a job runs once, records its result and is acknowledged', async () => {
  const name = queueName();
  const queue = await newQueue({ name });
  const seen = [];
  const id = await queue.enqueue({ type: 'double', payload: { n: 21 }, ownerId: ADA.id });
  assert.equal((await queue.status(id)).status, 'queued');
  await drain(queue, { double: async (job) => (seen.push(job), { result: job.payload.n * 2 }) });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].id, id);
  assert.deepEqual(seen[0].payload, { n: 21 });
  const job = await queue.status(id);
  assert.equal(job.status, 'succeeded');
  assert.equal(job.attempts, 1);
  assert.deepEqual(job.result, { result: 42 });
  assert.equal((await redis.xPending(name, 'workers')).pending, 0, 'a finished job must be acknowledged');
});

test('a failing job waits out its backoff, then runs again', async () => {
  let clock = 1_000_000;
  const queue = await newQueue({ now: () => clock, retryDelayMs: () => 5000 });
  let calls = 0;
  const handlers = { flaky: async () => { if (++calls === 1) throw new Error('upstream answered 503'); return 'ok'; } };
  const id = await queue.enqueue({ type: 'flaky', payload: {}, ownerId: ADA.id });
  await drain(queue, handlers);
  let job = await queue.status(id);
  assert.equal(calls, 1);
  assert.equal(job.status, 'retrying');
  assert.equal(job.lastError, 'upstream answered 503');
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

test('after maxAttempts, or at once for a permanent error, a job goes to the dead-letter stream', async () => {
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

  const dead = await redis.xRange(`${name}:dead`, '-', '+');
  assert.deepEqual(dead.map((e) => e.message.id), [broken, hopeless]);
  assert.equal(dead[1].message.error, 'The page answered 404');
});

test("another worker takes over a job whose worker crashed, once it's been idle for claimIdleMs", async () => {
  const name = queueName();
  const a = await newQueue({ name, consumer: 'worker-a', claimIdleMs: 100 });
  const b = await newQueue({ name, consumer: 'worker-b', claimIdleMs: 100 });
  const id = await a.enqueue({ type: 'task', payload: {}, ownerId: ADA.id });
  // Worker A reads the job, then dies before finishing it.
  await redis.xReadGroup('workers', 'worker-a', { key: name, id: '>' }, { COUNT: 1 });
  let runs = 0;
  const handlers = { task: async () => { runs++; } };
  assert.equal(await b.processOnce(handlers), 0, 'too early: worker A may still be busy with it');
  await sleep(150);
  assert.equal(await b.processOnce(handlers), 1);
  assert.equal(runs, 1);
  assert.equal((await a.status(id)).status, 'succeeded');
});

test('a job that crashes its worker every time is dead-lettered instead of looping forever', async () => {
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

test('on shutdown, work() finishes the job in hand, then stops', async () => {
  const name = queueName();
  const queue = await newQueue({ name });
  const stop = new AbortController();
  let started;
  const running = new Promise((r) => (started = r));
  const id = await queue.enqueue({ type: 'slow', payload: {}, ownerId: ADA.id });
  const working = queue.work({ slow: async () => { started(); await sleep(200); return 'done'; } }, { signal: stop.signal, blockMs: 50 });
  await Promise.race([running, working]); // work() must have started the job
  stop.abort(); // SIGTERM arrives mid-job
  await working;
  assert.equal((await queue.status(id)).status, 'succeeded');
  assert.equal((await redis.xPending(name, 'workers')).pending, 0);
});

test('running the same import job twice creates exactly one note', async () => {
  const handlers = importHandlers();
  const job = { id: randomUUID(), type: 'import', payload: { url: 'https://example.com/a' }, ownerId: ADA.id, attempt: 1 };
  const first = await handlers.import(job);
  const again = await handlers.import({ ...job, attempt: 2 }); // redelivered: the worker died before its ack
  assert.deepEqual(first, { noteId: job.id });
  assert.deepEqual(again, first);
  const { rows } = await pool.query('SELECT id, title FROM notes WHERE owner_id = $1', [ADA.id]);
  assert.deepEqual(rows, [{ id: job.id, title: 'Example page' }]);
  await assert.rejects(store.create({ id: job.id, title: 'copy', body: '', ownerId: ADA.id }), (err) => err.code === 'already_exists');
});

test('POST /imports answers 202 with a job; GET /jobs/:id shows it finish, to its owner only', async (t) => {
  const name = queueName();
  const queue = await newQueue({ name });
  const start = async (user) => {
    const server = createApp({ store, auth: fakeAuth(user), log: () => {}, queue }).listen(0);
    await once(server, 'listening');
    t.after(() => server.close());
    const base = `http://localhost:${server.address().port}`;
    return (method, path, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  };
  const [ada, bob] = await Promise.all([start(ADA), start(BOB)]);

  const res = await ada('POST', '/imports', { url: 'http://93.184.215.14/page' });
  assert.equal(res.status, 202);
  const { id, status } = await res.json();
  assert.equal(status, 'queued');
  assert.equal(res.headers.get('location'), `/jobs/${id}`);
  assert.equal((await (await ada('GET', `/jobs/${id}`)).json()).status, 'queued');

  await drain(queue, importHandlers());
  const job = await (await ada('GET', `/jobs/${id}`)).json();
  assert.equal(job.status, 'succeeded');
  assert.deepEqual(job.result, { noteId: id });
  assert.equal((await (await ada('GET', `/notes/${id}`)).json()).title, 'Example page');
  assert.equal((await bob('GET', `/jobs/${id}`)).status, 404, "another user's job looks missing");

  const blocked = await ada('POST', '/imports', { url: 'http://127.0.0.1/admin' });
  assert.equal(blocked.status, 400, 'a bad URL is refused before anything is queued');
  assert.equal(await redis.xLen(name), 1);
});
