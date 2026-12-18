import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import pg from 'pg';
import { freshDatabase, testRedis, rawSocket, fakeServer, waitFor, sleep, TEST_REDIS_URL } from './helpers.mjs';
import { createStore, migrate } from './store.mjs';
import { startServer } from './server.mjs';
import { createChatClient } from './client.mjs';

// Every test opens sockets: a bug that waits forever fails here, not never.
const T = { timeout: 30_000 };
const TTL = 400; // presence lasts 400 ms after the last heartbeat in these tests

let databaseUrl;
let pool;
let store;
let prefix;
let cleanup;
let A;
let B;
const closers = [];
let userNumber = 0;
const user = (name) => `${name}-${(userNumber += 1)}`;

before(async () => {
  databaseUrl = await freshDatabase('ch31');
  pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  await migrate(pool);
  store = createStore(pool);
  ({ prefix, cleanup } = await testRedis());
  A = await startServer({ pool, redisUrl: TEST_REDIS_URL, prefix, serverId: 'A', presenceTtlMs: TTL });
  B = await startServer({ pool, redisUrl: TEST_REDIS_URL, prefix, serverId: 'B', presenceTtlMs: TTL });
});

after(async () => {
  for (const close of closers.reverse()) await close();
  await A?.close();
  await B?.close();
  await cleanup?.();
  await pool?.end();
});

function later(close) {
  closers.push(close);
}

async function socket(server, name) {
  const s = await rawSocket(server.url, name);
  later(() => s.close());
  return s;
}

function client(options) {
  const c = createChatClient({ heartbeatMs: 100, reconnect: { baseMs: 10, capMs: 50 }, ...options });
  later(() => c.close());
  return c;
}

const seqsOf = (messages) => messages.map((m) => m.seq);

// The promise's value, or a failure saying why if it takes longer than ms.
function within(promise, ms, why) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(why())), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// --- The store ---------------------------------------------------------------------------------

test('store: each conversation numbers its own messages 1, 2, 3', T, async () => {
  const [ann, bo] = [user('ann'), user('bo')];
  const one = await store.createConversation('one', [ann, bo]);
  const two = await store.createConversation('two', [ann]);
  const first = await store.append({ conversationId: one, senderId: ann, clientMsgId: 'c1', body: 'hello' });
  assert.equal(first.duplicate, false);
  assert.deepEqual(
    { ...first.message, sentAt: typeof first.message.sentAt },
    { conversationId: one, seq: 1, senderId: ann, clientMsgId: 'c1', body: 'hello', sentAt: 'string' },
  );
  assert.equal((await store.append({ conversationId: one, senderId: bo, clientMsgId: 'c1', body: 'hi' })).message.seq, 2, 'another sender may reuse a clientMsgId');
  assert.equal((await store.append({ conversationId: two, senderId: ann, clientMsgId: 'c2', body: 'x' })).message.seq, 1, 'each conversation counts from 1');
  assert.equal((await store.append({ conversationId: one, senderId: ann, clientMsgId: 'c3', body: 'y' })).message.seq, 3);
  assert.deepEqual(seqsOf(await store.since(one, 1)), [2, 3]);
  assert.deepEqual(seqsOf(await store.since(one, 0, 2)), [1, 2]);
});

test('store: concurrent appends get every seq once, with no gaps', T, async () => {
  const senders = [user('a'), user('b'), user('c')];
  const id = await store.createConversation('busy', senders);
  const results = await Promise.all(
    range(1, 60).map((i) => store.append({ conversationId: id, senderId: senders[i % 3], clientMsgId: `m${i}`, body: `${i}` })),
  );
  assert.deepEqual(results.map((r) => r.message.seq).sort((x, y) => x - y), range(1, 60), 'seqs 1 to 60, each once');
  assert.deepEqual(seqsOf(await store.since(id, 0)), range(1, 60));
});

test('store: a message sent again is stored once, with its first seq', T, async () => {
  const ann = user('ann');
  const id = await store.createConversation('retries', [ann]);
  const first = await store.append({ conversationId: id, senderId: ann, clientMsgId: 'same', body: 'once' });
  const again = await store.append({ conversationId: id, senderId: ann, clientMsgId: 'same', body: 'once' });
  assert.equal(again.duplicate, true, 'the second append is a duplicate');
  assert.equal(again.message.seq, first.message.seq);
  const racing = await Promise.all(
    range(1, 10).map(() => store.append({ conversationId: id, senderId: ann, clientMsgId: 'racing', body: 'twice?' })),
  );
  assert.equal(racing.filter((r) => !r.duplicate).length, 1, 'ten appends at once of one message: exactly one is new');
  assert.deepEqual(new Set(racing.map((r) => r.message.seq)), new Set([2]), 'and all ten report seq 2');
  assert.deepEqual(seqsOf(await store.since(id, 0)), [1, 2], 'two messages stored, no gap');
});

// --- The servers -------------------------------------------------------------------------------

test('servers: a message reaches its members on both servers, and the sender gets its seq', T, async () => {
  const [ann, bo, cy] = [user('ann'), user('bo'), user('cy')];
  const id = await store.createConversation('two servers', [ann, bo]);
  const annA = await socket(A, ann);
  const annB = await socket(B, ann); // ann's second device
  const annTab = await socket(A, ann); // and a second tab on the same server
  const boB = await socket(B, bo);
  const cyA = await socket(A, cy); // not a member
  annA.send({ type: 'send', conversationId: id, clientMsgId: 'k1', body: 'hi bo' });
  assert.deepEqual(await annA.next('ack'), { type: 'ack', clientMsgId: 'k1', conversationId: id, seq: 1 });
  const got = await boB.next('message');
  assert.deepEqual({ seq: got.seq, senderId: got.senderId, body: got.body, conversationId: got.conversationId }, { seq: 1, senderId: ann, body: 'hi bo', conversationId: id }, 'bo, on the other server, gets it');
  assert.equal((await annB.next('message')).seq, 1, "ann's other device gets it too");
  assert.equal((await annA.next('message')).seq, 1, 'and so does the socket that sent it');
  assert.equal((await annTab.next('message')).seq, 1, 'and her other tab, on the same server');
  await sleep(200);
  assert.deepEqual(cyA.of('message'), [], 'someone outside the conversation gets nothing');
  assert.equal(boB.of('message').length, 1, 'bo gets it once');
});

test('servers: a message from outside the conversation is refused and not stored', T, async () => {
  const [ann, cy] = [user('ann'), user('cy')];
  const id = await store.createConversation('private', [ann]);
  const annA = await socket(A, ann);
  const cyB = await socket(B, cy);
  cyB.send({ type: 'send', conversationId: id, clientMsgId: 'x1', body: 'let me in' });
  assert.deepEqual(await cyB.next('error'), { type: 'error', code: 'not_a_member', clientMsgId: 'x1' });
  cyB.send({ type: 'sync', conversationId: id, afterSeq: 0 });
  assert.equal((await cyB.next('error')).code, 'not_a_member', 'nor can an outsider read the history');
  annA.send({ type: 'send', conversationId: id, clientMsgId: 'x2', body: '' });
  assert.equal((await annA.next('error')).code, 'bad_message', 'an empty message is refused');
  assert.deepEqual(await store.since(id, 0), []);
  assert.deepEqual(annA.of('message'), []);
});

test('servers: sync sends what was missed, in order, then synced', T, async () => {
  const [ann, di] = [user('ann'), user('di')];
  const id = await store.createConversation('history', [ann, di]);
  const annA = await socket(A, ann);
  for (let i = 1; i <= 5; i += 1) {
    annA.send({ type: 'send', conversationId: id, clientMsgId: `h${i}`, body: `m${i}` });
    await annA.next('ack');
  }
  const diB = await socket(B, di);
  diB.send({ type: 'sync', conversationId: id, afterSeq: 2 });
  const synced = await diB.next('synced');
  assert.deepEqual(synced, { type: 'synced', conversationId: id, seq: 5 });
  assert.deepEqual(diB.frames.map((f) => f.type), ['message', 'message', 'message', 'synced'], 'the messages, then synced');
  assert.deepEqual(diB.of('message').map((m) => m.body), ['m3', 'm4', 'm5']);
  diB.send({ type: 'sync', conversationId: id, afterSeq: 5 });
  assert.deepEqual(await diB.next('synced'), { type: 'synced', conversationId: id, seq: 5 }, 'nothing missed: just synced');
});

test("servers: one connection's messages keep their order, and a retry keeps its seq", T, async () => {
  const [ann, bo] = [user('ann'), user('bo')];
  const id = await store.createConversation('order', [ann, bo]);
  const annA = await socket(A, ann);
  const boB = await socket(B, bo);
  for (let i = 1; i <= 30; i += 1) annA.send({ type: 'send', conversationId: id, clientMsgId: `o${i}`, body: `${i}` });
  await waitFor(() => annA.of('ack').length === 30, '30 acks');
  assert.deepEqual(annA.of('ack').map((a) => [a.clientMsgId, a.seq]), range(1, 30).map((i) => [`o${i}`, i]), 'sent back to back, stored in the order sent');
  await waitFor(() => boB.of('message').length === 30, '30 messages for bo');
  annA.send({ type: 'send', conversationId: id, clientMsgId: 'o7', body: '7' });
  const ack = await waitFor(() => annA.of('ack')[30], 'the retry\'s ack');
  assert.equal(ack.seq, 7, 'a retry is acked with the seq it was first given');
  const again = await waitFor(() => boB.of('message')[30], 'the retry published again');
  assert.equal(again.seq, 7, 'and published again, in case the first publish was lost: clients drop the repeat');
  assert.equal((await store.since(id, 0)).length, 30, 'still stored once');
});

test('presence: online while heartbeats arrive, offline soon after they stop', T, async () => {
  const [ann, eve, nobody] = [user('ann'), user('eve'), user('nobody')];
  const eveB = await socket(B, eve);
  const beat = setInterval(() => eveB.send({ type: 'heartbeat' }), 100);
  let annA;
  try {
    await sleep(TTL * 2);
    annA = await socket(A, ann);
    const annBeat = setInterval(() => annA.ws.readyState === 1 && annA.send({ type: 'heartbeat' }), 100);
    later(() => clearInterval(annBeat)); // a socket silent for the TTL is dropped: ann's stays alive
    annA.send({ type: 'presence', userIds: [eve, nobody] });
    assert.deepEqual((await annA.next('presence')).online, { [eve]: true, [nobody]: false }, 'heartbeats keep eve online, past the TTL');
  } finally {
    clearInterval(beat);
  }
  const stopped = Date.now();
  await waitFor(() => B.connections(eve) === 0, 'B drops the silent socket', 3000);
  await waitFor(async () => {
    annA.send({ type: 'presence', userIds: [eve] });
    return (await annA.next('presence')).online[eve] === false;
  }, 'eve offline', 3000);
  assert.ok(Date.now() - stopped >= TTL - 50, `eve went offline ${Date.now() - stopped} ms after her last heartbeat, before the ${TTL} ms TTL`);
});

// --- The client, against a fake server ---------------------------------------------------------

test('client: hands on each message once, in order, and drops repeats', T, async () => {
  const fake = await fakeServer();
  later(() => fake.close());
  const received = [];
  const c = client({ urls: [fake.url], userId: 'ann', onMessage: (m) => received.push([m.conversationId, m.seq]) });
  await c.ready();
  const conn = await fake.connection(1);
  for (const seq of [1, 2, 2, 3, 1, 3]) conn.push({ type: 'message', conversationId: '7', seq, senderId: 'bo', body: `${seq}` });
  conn.push({ type: 'message', conversationId: '8', seq: 1, senderId: 'bo', body: 'other' });
  await waitFor(() => received.length >= 4, 'four messages handed on');
  await sleep(100);
  assert.deepEqual(received, [['7', 1], ['7', 2], ['7', 3], ['8', 1]], 'each seq once, per conversation');
  assert.equal(c.stats.duplicates, 3, 'three repeats dropped');
  assert.deepEqual(conn.of('sync'), [], 'no gap, so no sync');
});

test('client: a missing seq makes it sync from the last one it has', T, async () => {
  const fake = await fakeServer();
  later(() => fake.close());
  const received = [];
  const c = client({ urls: [fake.url], userId: 'ann', onMessage: (m) => received.push(m.seq) });
  await c.ready();
  const conn = await fake.connection(1);
  const msg = (seq) => conn.push({ type: 'message', conversationId: '7', seq, senderId: 'bo', body: `${seq}` });
  msg(1);
  msg(4);
  await waitFor(() => conn.of('sync').length === 1, 'a sync');
  assert.deepEqual(conn.of('sync')[0], { type: 'sync', conversationId: '7', afterSeq: 1 });
  assert.deepEqual(received, [1], 'seq 4 waits: 2 and 3 are missing');
  for (const seq of [2, 3, 4]) msg(seq);
  conn.push({ type: 'synced', conversationId: '7', seq: 4 });
  await waitFor(() => received.length >= 4, 'the gap filled');
  assert.deepEqual(received, [1, 2, 3, 4], 'the gap filled in order, each seq once');
  msg(4);
  msg(6); // another gap
  await waitFor(() => conn.of('sync').length === 2, 'a second sync');
  msg(8); // a gap while that sync is in flight: one sync at a time, then another
  await sleep(100);
  assert.equal(conn.of('sync').length, 2, 'one sync at a time per conversation');
  msg(5);
  msg(6);
  conn.push({ type: 'synced', conversationId: '7', seq: 6 });
  await waitFor(() => conn.of('sync').length === 3, 'a sync again for the gap seen during the last one');
  assert.equal(conn.of('sync')[2].afterSeq, 6);
  msg(7);
  msg(8);
  conn.push({ type: 'synced', conversationId: '7', seq: 8 });
  await waitFor(() => received.length >= 8, 'everything');
  await sleep(100);
  assert.deepEqual(received, range(1, 8), 'seqs 1 to 8, each once, in order');
});

test('client: after a lost connection it sends unacked messages again and catches up', T, async () => {
  const first = await fakeServer();
  const second = await fakeServer();
  later(() => first.close());
  later(() => second.close());
  const received = [];
  const c = client({ urls: [first.url, second.url], userId: 'ann', onMessage: (m) => received.push(m.seq) });
  await c.ready();
  const one = await first.connection(1);
  one.push({ type: 'message', conversationId: '7', seq: 1, senderId: 'bo', body: 'hi' });
  await waitFor(() => received.length === 1, 'seq 1');
  const hello = c.send('7', 'hello');
  const again = c.send('7', 'again');
  await waitFor(() => one.of('send').length === 2, 'two sends');
  const ids = one.of('send').map((f) => f.clientMsgId);
  assert.equal(new Set(ids).size, 2, 'each message has its own clientMsgId');
  one.ws.terminate(); // the connection dies before either ack
  const two = await second.connection(1);
  await waitFor(() => two.of('send').length === 2 && two.of('sync').length === 1, 'resends and a sync on the next server');
  assert.deepEqual(two.of('send').map((f) => [f.clientMsgId, f.body]), [[ids[0], 'hello'], [ids[1], 'again']], 'the same ids, in the same order');
  assert.deepEqual(two.of('sync')[0], { type: 'sync', conversationId: '7', afterSeq: 1 }, 'and a sync from the last seq it has');
  two.push({ type: 'ack', clientMsgId: ids[0], conversationId: '7', seq: 2 });
  assert.deepEqual(await hello, { seq: 2, clientMsgId: ids[0] });
  assert.equal(c.unacked(), 1, '"again" waits for its ack');
  two.push({ type: 'error', code: 'not_a_member', clientMsgId: ids[1] });
  await assert.rejects(again, (err) => err.code === 'not_a_member', 'a refused message rejects');
  await waitFor(() => two.of('heartbeat').length >= 2, 'heartbeats on the new connection');
});

// --- Both together -----------------------------------------------------------------------------

test('end to end: three clients on two servers each see every message once, in order', T, async () => {
  const names = [user('ann'), user('bo'), user('cy')];
  const id = await store.createConversation('busy', names);
  const inbox = new Map(names.map((n) => [n, []]));
  const clients = names.map((name, i) =>
    client({ urls: [[A.url], [B.url], [A.url, B.url]][i], userId: name, onMessage: (m) => inbox.get(name).push(m) }),
  );
  await Promise.all(clients.map((c) => c.ready()));
  clients.forEach((c) => c.join(id));
  const acks = await Promise.all(clients.flatMap((c, i) => range(1, 40).map((k) => c.send(id, `${names[i]} ${k}`))));
  assert.deepEqual(acks.map((a) => a.seq).sort((x, y) => x - y), range(1, 120), 'acks carry seqs 1 to 120');
  for (const name of names) {
    await waitFor(() => inbox.get(name).length === 120, `${name} gets all 120`);
    assert.deepEqual(seqsOf(inbox.get(name)), range(1, 120), `${name} sees each seq once, in order`);
  }
  assert.deepEqual(new Set(inbox.get(names[0]).map((m) => m.body)).size, 120, 'every message, none twice');
});

test('end to end: a server process dies, and no message is lost or doubled', T, async () => {
  const children = [];
  later(() => children.forEach((child) => child.kill('SIGKILL')));
  async function serverProcess(serverId) {
    const child = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], {
      env: { ...process.env, PORT: '0', DATABASE_URL: databaseUrl, REDIS_URL: TEST_REDIS_URL, PREFIX: prefix, SERVER_ID: serverId, PRESENCE_TTL_MS: '500' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.push(child);
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    const url = await waitFor(() => out.match(/listening on (ws:\S+)/)?.[1], `server ${serverId} to start`, 10_000);
    return { child, url };
  }
  const [pa, pb] = [await serverProcess('PA'), await serverProcess('PB')];
  const [ann, bo, fay] = [user('ann'), user('bo'), user('fay')];
  const id = await store.createConversation('crash', [ann, bo]);
  const boInbox = [];
  const annClient = client({ urls: [pa.url, pb.url], userId: ann });
  const boClient = client({ urls: [pb.url], userId: bo, onMessage: (m) => boInbox.push(m) });
  await Promise.all([annClient.ready(), boClient.ready()]);
  boClient.join(id);
  const fayA = await rawSocket(pa.url, fay);
  later(() => fayA.close());
  const fayBeat = setInterval(() => fayA.ws.readyState === 1 && fayA.send({ type: 'heartbeat' }), 100);
  later(() => clearInterval(fayBeat));
  const sends = range(1, 20).map((k) => annClient.send(id, `m${k}`));
  await sends[0];
  pa.child.kill('SIGKILL'); // server A dies with some of ann's messages in flight
  const acks = await within(Promise.all(sends), 15_000, () => `${annClient.unacked()} of ann's 20 messages never acked`);
  assert.ok(annClient.stats.reconnects >= 1, 'ann reconnected');
  assert.deepEqual(acks.map((a) => a.seq).sort((x, y) => x - y), range(1, 20), 'every message acked once, seqs 1 to 20');
  await waitFor(() => boInbox.length === 20, 'bo gets all 20');
  assert.deepEqual(seqsOf(boInbox), range(1, 20), 'in order');
  assert.deepEqual(boInbox.map((m) => m.body), range(1, 20).map((k) => `m${k}`), 'each once, in the order ann sent them');
  assert.equal((await store.since(id, 0)).length, 20, 'stored once each');
  await waitFor(async () => (await boClient.presence([fay]))[fay] === false, 'fay, whose server died, shows offline', 5000);
});
