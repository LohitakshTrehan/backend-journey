import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
let redis;
let prefix;
let cleanup;
let A;
let B;
const closers = [];
let userNumber = 0;
const user = (name) => `${name}-${(userNumber += 1)}`;

before(async () => {
  databaseUrl = await freshDatabase('ch31');
  // A connection not free within 5 seconds is an error, not a wait: an append that takes a second
  // connection inside its transaction (pool.query instead of client.query) fails instead of hanging.
  pool = new pg.Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
  await migrate(pool);
  store = createStore(pool);
  ({ redis, prefix, cleanup } = await testRedis());
  A = await startServer({ pool, redisUrl: TEST_REDIS_URL, prefix, serverId: 'A', presenceTtlMs: TTL });
  B = await startServer({ pool, redisUrl: TEST_REDIS_URL, prefix, serverId: 'B', presenceTtlMs: TTL });
});

after(async () => {
  for (const close of closers.reverse()) await close();
  await A?.close();
  await B?.close();
  await cleanup?.();
  await pool?.end();
}, { timeout: 15_000 });

function later(close) {
  closers.push(close);
}

// A raw socket that sends a heartbeat every 100 ms, as a client would, so the server's sweep never
// drops it for silence however slowly a test runs. (The presence test opens one that stops.)
async function socket(server, name) {
  const s = await rawSocket(server.url, name);
  const beat = setInterval(() => s.ws.readyState === 1 && s.send({ type: 'heartbeat' }), 100);
  later(() => {
    clearInterval(beat);
    s.close();
  });
  return s;
}

// Runs fn, and returns, for each client given back to the test's pool meanwhile, whether it came back
// with an error: true for client.release(err), which makes the pool close that connection.
async function releasedWithError(fn) {
  const released = [];
  const record = (err) => released.push(Boolean(err));
  pool.on('release', record);
  try {
    await fn();
  } finally {
    pool.off('release', record);
  }
  return released;
}

// A pool that fails the next query whose SQL includes `match`, once: a database error on cue.
function flakyPool() {
  const failNext = [];
  return {
    failNext: (match) => failNext.push(match),
    connect: () => pool.connect(),
    query(text, values) {
      const i = failNext.findIndex((match) => text.includes(match));
      if (i >= 0) {
        failNext.splice(i, 1);
        return Promise.reject(new Error('connection terminated unexpectedly (on cue)'));
      }
      return pool.query(text, values);
    },
  };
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
  let first;
  const worked = await releasedWithError(async () => {
    first = await store.append({ conversationId: one, senderId: ann, clientMsgId: 'c1', body: 'hello' });
  });
  assert.deepEqual(worked, [false], 'an append gives its client back with no error, so the pool can lend it out again');
  const failed = await releasedWithError(() => assert.rejects(store.append({ conversationId: 2147483647, senderId: ann, clientMsgId: 'c0', body: 'nowhere' })));
  assert.deepEqual(failed, [true], 'an append that fails, here to a conversation that doesn\'t exist, gives its client back with the error, client.release(err), so the pool closes that connection instead of lending it out again');
  assert.equal(first.duplicate, false);
  assert.deepEqual(
    { ...first.message, sentAt: typeof first.message.sentAt },
    { conversationId: one, seq: 1, senderId: ann, clientMsgId: 'c1', body: 'hello', sentAt: 'string' },
  );
  assert.equal((await store.append({ conversationId: one, senderId: bo, clientMsgId: 'c1', body: 'hi' })).message.seq, 2, 'another sender may reuse a clientMsgId');
  const elsewhere = await store.append({ conversationId: two, senderId: ann, clientMsgId: 'c1', body: 'x' });
  assert.deepEqual([elsewhere.duplicate, elsewhere.message.conversationId, elsewhere.message.seq], [false, two, 1], 'each conversation counts from 1, and a clientMsgId belongs to its conversation: the same id in another one is a new message');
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
  for (const [who, s] of [['bo', boB], ["ann's first socket", annA], ["ann's other device", annB], ["ann's other tab", annTab]]) {
    assert.equal(s.of('message').length, 1, `${who} gets it once`);
  }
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
  // A conversation named, not numbered: refused, not an internal error the client would retry forever.
  cyB.send({ type: 'send', conversationId: 'two servers', clientMsgId: 'x3', body: 'by name' });
  assert.deepEqual(await cyB.next('error'), { type: 'error', code: 'not_a_member', clientMsgId: 'x3' }, 'a send to a conversation id that is not a number is refused');
  cyB.send({ type: 'sync', conversationId: 'two servers', afterSeq: 0 });
  assert.deepEqual(await cyB.next('error'), { type: 'error', code: 'not_a_member', conversationId: 'two servers' }, 'and so is a sync');
  // JSON that isn't an object: refused, and the server goes on.
  annA.ws.send('null');
  assert.deepEqual(await annA.next('error', 1000), { type: 'error', code: 'bad_json' }, 'a frame of null is refused as bad JSON');
  annA.ws.send('[1]');
  assert.deepEqual(await annA.next('error', 1000), { type: 'error', code: 'bad_json' }, 'and so is a list');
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

test('servers: the ack goes out only after the message is published', T, async () => {
  const [ann, bo] = [user('ann'), user('bo')];
  const id = await store.createConversation('lost ack', [ann, bo]);
  const boB = await socket(B, bo);
  let published = null;
  // A server whose hook, just before the ack, checks that the message has already reached Bo on
  // server B, then cuts Ann off: the ack is lost, as when her Wi-Fi drops.
  const C = await startServer({
    pool, redisUrl: TEST_REDIS_URL, prefix, serverId: 'C', presenceTtlMs: TTL,
    hooks: {
      async beforeAck({ message, ws }) {
        published = await waitFor(() => boB.of('message').some((m) => m.seq === message.seq), 'the message to reach bo', 1000)
          .then(() => 'yes', () => 'no');
        ws.terminate();
      },
    },
  });
  later(() => C.close());
  const annC = await socket(C, ann);
  annC.send({ type: 'send', conversationId: id, clientMsgId: 'lost', body: 'did it arrive?' });
  await waitFor(() => published, 'onSend to call hooks.beforeAck before the ack');
  assert.equal(published, 'yes', 'when beforeAck runs, the message has already been published to the other server');
  await sleep(100);
  assert.deepEqual(annC.of('ack'), [], 'the hook cut the connection, so no ack arrived');
  const annA = await socket(A, ann);
  annA.send({ type: 'send', conversationId: id, clientMsgId: 'lost', body: 'did it arrive?' });
  assert.equal((await annA.next('ack')).seq, 1, 'sent again, it gets its first seq');
  assert.equal((await store.since(id, 0)).length, 1, 'and is stored once');

  // A server whose Redis user may not PUBLISH: the message is stored, then its publish fails. Ann
  // must get an error, not an ack, so her client sends it again: an ack sent before the publish
  // has answered would promise a message nobody else may ever see.
  const name = `chat-test-${randomUUID().slice(0, 8)}`;
  const password = randomUUID();
  await redis.sendCommand(['ACL', 'SETUSER', name, 'on', `>${password}`, '~*', '&*', '+@all', '-publish']);
  later(() => redis.sendCommand(['ACL', 'DELUSER', name]));
  const url = new URL(TEST_REDIS_URL);
  url.username = name;
  url.password = password;
  const N = await startServer({ pool, redisUrl: url.href, prefix, serverId: 'N', presenceTtlMs: TTL });
  later(() => N.close());
  const annN = await socket(N, ann);
  annN.send({ type: 'send', conversationId: id, clientMsgId: 'unpublished', body: 'stored, not published' });
  const answer = await waitFor(() => annN.of('ack')[0] ?? annN.of('error')[0], 'an ack or an error for the send');
  assert.deepEqual(answer, { type: 'error', code: 'internal', clientMsgId: 'unpublished' },
    'when the publish fails, the sender gets an error, not an ack: wait for pub.publish before acking');
  assert.equal((await store.since(id, 1)).length, 1, 'the message was stored before its publish failed');
  annA.send({ type: 'send', conversationId: id, clientMsgId: 'unpublished', body: 'stored, not published' });
  assert.equal((await annA.next('ack')).seq, 2, 'sent again through a working server, it keeps its seq');
  await waitFor(() => boB.of('message').some((m) => m.seq === 2), 'the resend to publish it to bo');
});

test('servers: an error names the request it answers, and a retry then succeeds', T, async () => {
  const ann = user('ann');
  const id = await store.createConversation('errors', [ann]);
  const flaky = flakyPool();
  const F = await startServer({ pool: flaky, redisUrl: TEST_REDIS_URL, prefix, serverId: 'F', presenceTtlMs: TTL });
  later(() => F.close());
  const annF = await socket(F, ann);
  flaky.failNext('seq > $2'); // the next history read fails
  annF.send({ type: 'sync', conversationId: id, afterSeq: 0 });
  assert.deepEqual(await annF.next('error'), { type: 'error', code: 'internal', conversationId: id }, "a failed sync's error names its conversation");
  annF.send({ type: 'sync', conversationId: id, afterSeq: 0 });
  assert.deepEqual(await annF.next('synced'), { type: 'synced', conversationId: id, seq: 0 }, 'the next sync works');
  flaky.failNext('SELECT user_id FROM members'); // fails after the append has committed
  annF.send({ type: 'send', conversationId: id, clientMsgId: 'e1', body: 'stored, then an error' });
  assert.deepEqual(await annF.next('error'), { type: 'error', code: 'internal', clientMsgId: 'e1' }, "a failed send's error names its clientMsgId");
  annF.send({ type: 'send', conversationId: id, clientMsgId: 'e1', body: 'stored, then an error' });
  assert.equal((await annF.next('ack')).seq, 1, 'sent again, it gets the seq it was stored with');
  assert.equal((await store.since(id, 0)).length, 1, 'stored once');
});

test('presence: online while heartbeats arrive, offline one TTL after the last', T, async () => {
  const [ann, eve, nobody] = [user('ann'), user('eve'), user('nobody')];
  const annA = await socket(A, ann);
  const ask = async (userIds) => {
    annA.send({ type: 'presence', userIds });
    return (await annA.next('presence')).online;
  };
  annA.send({ type: 'presence', requestId: 'r1', userIds: [] });
  assert.deepEqual(await annA.next('presence'), { type: 'presence', requestId: 'r1', online: {} }, 'asking about nobody answers {}, with the requestId it was asked with');
  const eveB = await rawSocket(B.url, eve); // not socket(): this test decides when eve's heartbeats stop
  later(() => eveB.close());
  // Heartbeats every 130 ms, which doesn't divide the 400 ms TTL, for three TTLs: eve must be online
  // every time we look.
  const beat = setInterval(() => eveB.send({ type: 'heartbeat' }), 130);
  const samples = [];
  try {
    const until = Date.now() + 3 * TTL;
    while (Date.now() < until) {
      samples.push((await ask([eve, nobody]))[eve]);
      await sleep(25);
    }
  } finally {
    clearInterval(beat);
  }
  const offline = samples.filter((online) => !online).length;
  assert.equal(offline, 0, `eve was offline in ${offline} of ${samples.length} looks while her heartbeats arrived every 130 ms`);
  assert.deepEqual(await ask([nobody]), { [nobody]: false }, 'someone who never connected is offline');
  // A last heartbeat, then a presence request on eve's own socket: one connection's frames are
  // handled in order, so when its answer arrives, the last heartbeat's key has been set.
  eveB.send({ type: 'heartbeat' });
  eveB.send({ type: 'presence', userIds: [eve] });
  await eveB.next('presence');
  const last = Date.now();
  let after;
  while (after === undefined && Date.now() - last < 5 * TTL) {
    if (!(await ask([eve]))[eve]) after = Date.now() - last;
    else await sleep(10);
  }
  assert.ok(after !== undefined, `eve still online ${5 * TTL} ms after her last heartbeat: the key must expire after the TTL`);
  assert.ok(after >= TTL - 150 && after <= TTL + 300, `eve went offline ${after} ms after her last heartbeat; the key should last the ${TTL} ms TTL`);
  await waitFor(() => B.connections(eve) === 0, 'B drops the silent socket', 3000);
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
  const asked = c.presence(['bo']); // asked while the connection dies: it must be asked again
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
  const askedAgain = await waitFor(() => two.of('presence')[0], 'the presence request asked again on the new connection');
  const askedCy = c.presence(['cy']);
  const cyFrame = await waitFor(() => two.of('presence')[1], 'a second presence request');
  assert.deepEqual([askedAgain.userIds, cyFrame.userIds], [['bo'], ['cy']]);
  two.push({ type: 'presence', requestId: cyFrame.requestId, online: { cy: false } }); // answered out of order
  two.push({ type: 'presence', requestId: askedAgain.requestId, online: { bo: true } });
  assert.deepEqual(await asked, { bo: true }, 'each answer goes to the request that asked');
  assert.deepEqual(await askedCy, { cy: false });
});

test('client: a reconnect syncs every joined conversation, and stats count what happened', T, async () => {
  const first = await fakeServer();
  const second = await fakeServer();
  later(() => first.close());
  later(() => second.close());
  const c = client({ urls: [first.url, second.url], userId: 'ann' });
  await c.ready();
  const one = await first.connection(1);
  c.join('7');
  c.join('9'); // joined, and nothing received yet
  one.push({ type: 'message', conversationId: '7', seq: 1, senderId: 'bo', body: 'hi' });
  one.push({ type: 'synced', conversationId: '7', seq: 1 });
  await waitFor(() => c.stats.delivered === 1, 'stats.delivered to count the message handed on');
  one.push({ type: 'message', conversationId: '7', seq: 3, senderId: 'bo', body: 'after a gap' });
  await waitFor(() => c.stats.gaps === 1, 'stats.gaps to count the gap');
  one.ws.terminate(); // ann has sent nothing, so nothing is pending
  const two = await second.connection(1);
  await waitFor(() => two.of('sync').length === 2, 'a sync for each joined conversation, even with nothing to resend');
  assert.deepEqual(two.of('sync').map((f) => [f.conversationId, f.afterSeq]).sort(), [['7', 1], ['9', 0]]);
  // A reconnect's syncs are in flight like any other: a gap seen before they answer waits for them.
  two.push({ type: 'message', conversationId: '7', seq: 3, senderId: 'bo', body: 'after a gap' });
  await sleep(100);
  assert.equal(two.of('sync').length, 2, 'a gap seen while the reconnect sync is in flight waits for it: onOpen must call requestSync');
  two.push({ type: 'synced', conversationId: '7', seq: 1 });
  await waitFor(() => two.of('sync').length === 3, 'a sync again once the reconnect sync answers');
  // A client closed while it waits to reconnect stays closed. Its wait here is 297 ms.
  const third = await fakeServer();
  later(() => third.close());
  const bo = client({ urls: [third.url], userId: 'bo', reconnect: { baseMs: 300, capMs: 300, random: () => 0.99 } });
  await bo.ready();
  (await third.connection(1)).ws.terminate();
  await waitFor(() => bo.stats.reconnects === 1, "bo's client to see its connection drop");
  bo.close();
  await sleep(500);
  assert.equal(third.connections.length, 1, 'a client closed while it waited to reconnect must not connect again');
});

test('client: an error that might pass is tried again, and only a refusal ends a message or a sync', T, async () => {
  const fake = await fakeServer();
  later(() => fake.close());
  const received = [];
  const c = client({ urls: [fake.url], userId: 'ann', onMessage: (m) => received.push(m.seq) });
  await c.ready();
  const conn = await fake.connection(1);
  const msg = (seq) => conn.push({ type: 'message', conversationId: '7', seq, senderId: 'bo', body: `${seq}` });
  c.join('7');
  await waitFor(() => conn.of('sync').length === 1, 'a sync');
  conn.push({ type: 'error', code: 'internal', conversationId: '7' }); // the server's database blinked
  await waitFor(() => conn.of('sync').length === 2, 'the failed sync tried again');
  for (const seq of [1, 2, 2]) msg(seq);
  conn.push({ type: 'synced', conversationId: '7', seq: 2 });
  msg(3);
  await waitFor(() => received.length >= 3, 'the messages after the retried sync');
  await sleep(50);
  assert.deepEqual(received, [1, 2, 3], 'each seq once, in order: the conversation goes on after a failed sync');
  const hello = c.send('7', 'hello');
  await waitFor(() => conn.of('send').length === 1, 'the send');
  const { clientMsgId } = conn.of('send')[0];
  conn.push({ type: 'error', code: 'internal', clientMsgId }); // perhaps after it was stored
  await waitFor(() => conn.of('send').length === 2, 'the message sent again after an internal error');
  assert.equal(conn.of('send')[1].clientMsgId, clientMsgId, 'with the same clientMsgId');
  conn.push({ type: 'ack', clientMsgId, conversationId: '7', seq: 4 });
  assert.deepEqual(await hello, { seq: 4, clientMsgId });
  const outsider = c.send('8', 'let me in');
  await waitFor(() => conn.of('send').length === 3, 'the second send');
  conn.push({ type: 'error', code: 'not_a_member', clientMsgId: conn.of('send')[2].clientMsgId });
  await assert.rejects(outsider, (err) => err.code === 'not_a_member', 'a refusal rejects');
  c.join('8');
  await waitFor(() => conn.of('sync').some((f) => f.conversationId === '8'), "a sync of '8'");
  conn.push({ type: 'error', code: 'not_a_member', conversationId: '8' });
  await sleep(300);
  assert.equal(conn.of('send').length, 3, 'a refused message is not sent again');
  assert.equal(conn.of('sync').filter((f) => f.conversationId === '8').length, 1, 'nor is a refused sync');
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
  const acks = await within(
    Promise.all(clients.flatMap((c, i) => range(1, 40).map((k) => c.send(id, `${names[i]} ${k}`)))),
    15_000,
    () => `${clients.reduce((n, c) => n + c.unacked(), 0)} of the 120 messages never acked`,
  );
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
      env: { ...process.env, PORT: '0', DATABASE_URL: databaseUrl, PGAPPNAME: serverId, REDIS_URL: TEST_REDIS_URL, PREFIX: prefix, SERVER_ID: serverId, PRESENCE_TTL_MS: '500' },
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
  const boClient = client({ urls: [pb.url], userId: bo, onMessage: (m) => m.conversationId === id && boInbox.push(m) });
  await Promise.all([annClient.ready(), boClient.ready()]);
  // Postgres ends server B's connections: first the idle ones, then the one that is storing a message. The
  // server must outlive both.
  const side = await store.createConversation('side', [bo]);
  const drop = async (where) => (await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'PB' AND ${where}`)).rowCount;
  const admin = new pg.Pool({ connectionString: databaseUrl, max: 2 });
  later(() => admin.end());
  await within(boClient.send(side, 'one'), 10_000, () => "bo's first message never acked");
  assert.ok(await drop('true') >= 1, "server B had an idle connection to lose");
  await within(boClient.send(side, 'two'), 10_000, () => `after an idle connection was lost, server B ${pb.child.exitCode === null ? 'never acked' : 'was dead: a pool needs an error listener'}`);
  const holder = await admin.connect();
  await holder.query('BEGIN');
  await holder.query('SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE', [side]);
  const three = boClient.send(side, 'three');
  await waitFor(() => drop("wait_event_type = 'Lock'"), 'server B to wait for the conversation');
  await holder.query('ROLLBACK');
  holder.release();
  await within(three, 10_000, () => `after a connection in use was lost, server B ${pb.child.exitCode === null ? 'never acked' : 'was dead: a client taken from the pool needs an error listener of its own'}`);
  assert.deepEqual((await store.since(side, 0)).map((m) => m.body), ['one', 'two', 'three'], 'each stored once');
  boClient.join(id);
  const fayA = await rawSocket(pa.url, fay);
  later(() => fayA.close());
  const fayBeat = setInterval(() => fayA.ws.readyState === 1 && fayA.send({ type: 'heartbeat' }), 100);
  later(() => clearInterval(fayBeat));
  const sends = range(1, 20).map((k) => annClient.send(id, `m${k}`));
  await within(sends[0], 10_000, () => "ann's first message never acked, with both servers up");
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
