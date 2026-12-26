import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import pg from 'pg';
import { createClient } from 'redis';
import { WebSocketServer } from 'ws';
import { isBody, isClientMsgId } from './rules.mjs';
import { createStore, migrate } from './store.mjs';

// What one connection may make this server hold in memory.
const MAX_UNSENT = 1024 * 1024; // bytes of frames written to a socket that haven't left yet
const MAX_WAITING = 100; // frames received and not yet handled
// A sync's page. The longest message is about 24 KB as JSON (4,000 characters, each written as six,
// such as \u0001), so a page is at most 600 KB, which leaves room under MAX_UNSENT for live messages.
const SYNC_PAGE = 25;

// A chat server: clients hold a WebSocket open to it, and it holds two Redis connections, one to
// publish and one to listen. Every server listens to every conversation's channel and passes each
// message to the members connected to it, so a message sent through one server reaches members on
// any other.
//
// Frames are JSON. From a client: send, sync, heartbeat and presence. To a client: ack, message,
// synced, presence and error. An error names the request it answers: a send's clientMsgId, a
// sync's conversationId, or a presence request's requestId.
export async function startServer({
  port = 0,
  pool,
  redisUrl = 'redis://localhost:6379',
  prefix = '',
  serverId = randomUUID().slice(0, 8),
  presenceTtlMs = 15_000,
  hooks = {},
  log = () => {},
} = {}) {
  const store = createStore(pool);
  // While Redis is down, a command to pub fails at once, instead of waiting for Redis to come back:
  // the sender hears of the error, and the frames behind it aren't held up.
  const pub = createClient({ url: redisUrl, disableOfflineQueue: true });
  const sub = createClient({ url: redisUrl });
  pub.on('error', (err) => log(`redis: ${err.message}`));
  sub.on('error', (err) => log(`redis: ${err.message}`));
  await Promise.all([pub.connect(), sub.connect()]);

  const local = new Map(); // userId -> the Set of that user's sockets on this server
  // A conversation's id is a whole number, sent as a string such as '42'. Any other value names no
  // conversation, so nobody is a member of it.
  const isConversationId = (id) => typeof id === 'string' && /^[1-9]\d{0,17}$/.test(id);
  // The seq of the last message a client has, 0 for none. Anything but a whole number would fail in
  // Postgres as an internal error, which a client tries again, forever.
  const isSeq = (seq) => Number.isSafeInteger(seq) && seq >= 0;
  const channel = (conversationId) => `${prefix}conversation:${conversationId}`;
  const presenceKey = (userId) => `${prefix}presence:${userId}`;

  // Sends a frame if the socket is open. ws.send never waits: what the network can't take yet stays in
  // this server's memory. So a client that reads too slowly, or not at all, is cut off once MAX_UNSENT
  // bytes wait for it. It loses nothing: it reconnects, and syncs from the last seq it has. done, if
  // given, is called once the frame has left for the network, or never will.
  function sendFrame(ws, frame, done) {
    if (ws.readyState !== ws.OPEN) {
      done?.();
    } else if (ws.bufferedAmount > MAX_UNSENT) {
      log(`socket: ${ws.bufferedAmount} bytes unsent: dropping a client that reads too slowly`);
      ws.terminate();
      done?.();
    } else {
      ws.send(JSON.stringify(frame), () => done?.());
    }
  }

  // An error frame for a request that failed, naming that request so the client knows which one.
  function errorFor(frame, code) {
    if (frame.type === 'send') return { type: 'error', code, clientMsgId: frame.clientMsgId };
    if (frame.type === 'sync') return { type: 'error', code, conversationId: frame.conversationId };
    if (frame.type === 'presence') return { type: 'error', code, requestId: frame.requestId };
    return { type: 'error', code };
  }

  // Stores the message, publishes it for every server, then acks the sender with its seq. A retry of
  // a message already stored gets the same seq, and is published again: receivers drop repeats.
  async function onSend(ws, userId, { conversationId, clientMsgId, body }) {
    // TODO (Chapter 31):
    // 1. If the user isn't a member (store.isMember), send { type: 'error', code: 'not_a_member',
    //    clientMsgId } and stop.
    // 2. Store it with store.append, take the members with store.members, and publish
    //    JSON.stringify({ message, to: members }) on channel(conversationId) with pub.publish. A
    //    duplicate is published too: a server may have died before publishing it the first time.
    // 3. Once the publish has answered (await it), call hooks.beforeAck?.({ userId, message, ws }),
    //    then send { type: 'ack', clientMsgId, conversationId, seq }. If the publish fails, let it
    //    throw: the sender gets an error instead of an ack, and its client sends the message again.
    throw new Error('TODO: onSend');
  }

  // Called with each event published on any conversation's channel, by any server: sends the message
  // to every socket on this server whose user is in event.to.
  function deliver(event) {
    // TODO (Chapter 31): for each userId in event.to, send { type: 'message', ...event.message } to
    // every socket in local.get(userId), if there are any: a user can have several tabs and devices.
    // Send with sendFrame, not ws.send: it cuts off a client that reads too slowly.
  }

  // Sends the messages after afterSeq, in order, then a synced frame with the last seq sent. A history
  // can be far bigger than MAX_UNSENT, so each page waits until the one before it has left.
  async function onSync(ws, userId, { conversationId, afterSeq = 0 }) {
    if (!(await store.isMember(conversationId, userId))) {
      sendFrame(ws, { type: 'error', code: 'not_a_member', conversationId });
      return;
    }
    let seq = afterSeq;
    while (ws.readyState === ws.OPEN) {
      const page = await store.since(conversationId, seq, SYNC_PAGE);
      await Promise.all(page.map((message) => new Promise((left) => sendFrame(ws, { type: 'message', ...message }, left))));
      if (page.length) seq = page.at(-1).seq;
      if (page.length < SYNC_PAGE) break;
      ws.lastSeen = Date.now(); // it took a page, so it's there, even if its heartbeats wait behind a pause
    }
    sendFrame(ws, { type: 'synced', conversationId, seq });
  }

  // A heartbeat keeps the user's presence key alive for presenceTtlMs more.
  async function onHeartbeat(userId) {
    // TODO (Chapter 31): set presenceKey(userId) to serverId, expiring after presenceTtlMs
    // milliseconds: pub.set(key, value, { expiration: { type: 'PX', value: presenceTtlMs } }). Await
    // it: when Redis is down it fails, and an error nobody awaits ends the whole server.
  }

  // { userId: true or false } for each id: online means a heartbeat arrived within presenceTtlMs.
  async function isOnline(userIds) {
    // TODO (Chapter 31): read every user's presence key in one round trip (pub.mGet), and map each
    // id to whether its key exists (mGet gives null for a missing key). For an empty list, return {}
    // without asking: Redis refuses an MGET with no keys.
    return Object.fromEntries(userIds.map((userId) => [userId, false]));
  }

  async function handle(ws, userId, frame) {
    switch (frame.type) {
      case 'send':
        if (!isClientMsgId(frame.clientMsgId) || !isBody(frame.body)) {
          sendFrame(ws, errorFor(frame, 'bad_message'));
          return;
        }
        // An id such as 'general' would fail in Postgres, and the client sends again after any
        // error but a refusal, forever: refuse it as a stranger's send is refused.
        if (!isConversationId(frame.conversationId)) {
          sendFrame(ws, errorFor(frame, 'not_a_member'));
          return;
        }
        return onSend(ws, userId, frame);
      case 'sync':
        if (!isConversationId(frame.conversationId)) {
          sendFrame(ws, errorFor(frame, 'not_a_member'));
          return;
        }
        if (frame.afterSeq !== undefined && !isSeq(frame.afterSeq)) { // left out: the whole history
          sendFrame(ws, errorFor(frame, 'bad_sync'));
          return;
        }
        return onSync(ws, userId, frame);
      case 'heartbeat':
        return onHeartbeat(userId);
      case 'presence': {
        const online = await isOnline(Array.isArray(frame.userIds) ? frame.userIds.map(String) : []);
        sendFrame(ws, { type: 'presence', requestId: frame.requestId, online });
        return;
      }
      default:
        sendFrame(ws, { type: 'error', code: 'unknown_type' });
    }
  }

  const httpServer = http.createServer((req, res) => {
    const ok = req.url === '/health';
    res.writeHead(ok ? 200 : 426, { 'content-type': 'text/plain' });
    res.end(ok ? 'ok\n' : 'connect with a WebSocket\n');
  });
  const wss = new WebSocketServer({ server: httpServer, maxPayload: 64 * 1024 });

  wss.on('connection', (ws, req) => {
    // First of all: an 'error' event nobody listens for ends the whole server, and even a socket that's
    // refused below can still send a bad frame.
    ws.on('error', (err) => log(`socket: ${err.message}`));
    // A stand-in for real sign-in: Chapter 6's session cookie would arrive with this request. With
    // cookies, also refuse an upgrade whose Origin header isn't your own site's, in the HTTP
    // server's 'upgrade' event (ws's noServer option): WebSockets aren't covered by CORS, so another
    // page could otherwise open a socket as its visitor.
    // Not new URL(req.url, ...), which throws on a path such as '//', and a throw here ends the server.
    const userId = new URLSearchParams(req.url.split('?')[1]).get('user');
    if (!userId) {
      ws.close(1008, 'say who you are: ?user=<id>');
      return;
    }
    if (!local.has(userId)) local.set(userId, new Set());
    local.get(userId).add(ws);
    ws.lastSeen = Date.now();
    ws.waiting = 0; // frames received and not yet handled
    ws.queue = onHeartbeat(userId).catch((err) => log(`heartbeat: ${err.message}`));
    ws.syncs = Promise.resolve();
    ws.on('message', (data) => {
      ws.lastSeen = Date.now();
      let frame = null;
      try {
        frame = JSON.parse(data);
      } catch {
        // Not JSON at all: frame stays null, and is refused below.
      }
      // A frame is a JSON object. Anything else, even JSON such as null or [], is refused here:
      // handle reads frame.type, and a throw on that would end the whole server and its sockets.
      if (frame === null || typeof frame !== 'object' || Array.isArray(frame)) {
        sendFrame(ws, { type: 'error', code: 'bad_json' });
        return;
      }
      // One connection's frames are handled one at a time, in the order they came, so a sender's
      // messages are stored in the order they were sent. Syncs have a line of their own: one waits for
      // a slow phone to read, and the messages and heartbeats that phone sends mustn't wait behind it.
      const line = frame.type === 'sync' ? 'syncs' : 'queue';
      ws[line] = ws[line]
        .then(() => handle(ws, userId, frame))
        .catch((err) => {
          log(`${frame.type}: ${err.message}`);
          sendFrame(ws, errorFor(frame, 'internal'));
        })
        .then(() => {
          ws.waiting -= 1;
          if (ws.isPaused && ws.waiting <= MAX_WAITING / 2) ws.resume();
        });
      // A client can send faster than Postgres stores. Past MAX_WAITING frames the server stops reading
      // its socket, and TCP makes the client wait, until half of them are handled.
      ws.waiting += 1;
      if (ws.waiting >= MAX_WAITING) ws.pause();
    });
    ws.on('close', () => {
      local.get(userId)?.delete(ws);
      if (!local.get(userId)?.size) local.delete(userId);
    });
  });

  // A client sends a heartbeat every few seconds. A socket silent for presenceTtlMs belongs to a
  // client that's gone without closing (a laptop lid shut, a phone in a tunnel): drop it.
  const sweep = setInterval(() => {
    for (const ws of wss.clients) if (Date.now() - ws.lastSeen > presenceTtlMs) ws.terminate();
  }, Math.max(25, Math.floor(presenceTtlMs / 4)));

  await sub.pSubscribe(`${prefix}conversation:*`, (message) => {
    try {
      deliver(JSON.parse(message));
    } catch (err) {
      log(`deliver: ${err.message}`);
    }
  });
  await new Promise((resolve) => httpServer.listen(port, '127.0.0.1', resolve));
  const actualPort = httpServer.address().port;

  return {
    serverId,
    port: actualPort,
    url: `ws://127.0.0.1:${actualPort}`,
    // How many sockets this server holds for a user.
    connections: (userId) => local.get(userId)?.size ?? 0,
    // Cuts a user's connections without a closing handshake, as a network failure would.
    dropConnections(userId) {
      for (const ws of local.get(userId) ?? []) ws.terminate();
    },
    async close() {
      clearInterval(sweep);
      for (const ws of wss.clients) ws.terminate();
      await new Promise((resolve) => wss.close(resolve));
      const closed = new Promise((resolve) => httpServer.close(resolve));
      httpServer.closeAllConnections(); // close() waits for one that never sent a request: browsers keep spare ones
      await closed;
      await sub.close().catch(() => {});
      await pub.close().catch(() => {});
    },
  };
}

// node server.mjs: one chat server. Run two, on two ports, to chat across them.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) { // also through a symbolic link
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://localhost/chat' });
  // Without these, one connection Postgres ends crashes the server: an idle one, then one a query is using.
  pool.on('error', (err) => console.error(`idle database client failed: ${err.message}`));
  pool.on('connect', (dbClient) => dbClient.on('error', () => {}));
  await migrate(pool);
  const server = await startServer({
    port: Number(process.env.PORT ?? 8031),
    pool,
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    prefix: process.env.PREFIX ?? 'chat:',
    serverId: process.env.SERVER_ID,
    presenceTtlMs: Number(process.env.PRESENCE_TTL_MS ?? 15_000),
    log: (line) => console.error(line),
  });
  console.log(`server ${server.serverId} listening on ${server.url}`);
  const stop = async () => {
    await server.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
