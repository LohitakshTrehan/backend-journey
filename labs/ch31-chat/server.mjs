import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { createClient } from 'redis';
import { WebSocketServer } from 'ws';
import { createStore, migrate } from './store.mjs';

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
  const pub = createClient({ url: redisUrl });
  const sub = pub.duplicate();
  pub.on('error', (err) => log(`redis: ${err.message}`));
  sub.on('error', (err) => log(`redis: ${err.message}`));
  await Promise.all([pub.connect(), sub.connect()]);

  const local = new Map(); // userId -> the Set of that user's sockets on this server
  // A conversation's id is a whole number, sent as a string such as '42'. Any other value names no
  // conversation, so nobody is a member of it.
  const isConversationId = (id) => typeof id === 'string' && /^[1-9]\d{0,17}$/.test(id);
  const channel = (conversationId) => `${prefix}conversation:${conversationId}`;
  const presenceKey = (userId) => `${prefix}presence:${userId}`;

  function sendFrame(ws, frame) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(frame));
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
  }

  // Sends the messages after afterSeq, in order, then a synced frame with the last seq sent.
  async function onSync(ws, userId, { conversationId, afterSeq = 0 }) {
    if (!(await store.isMember(conversationId, userId))) {
      sendFrame(ws, { type: 'error', code: 'not_a_member', conversationId });
      return;
    }
    let seq = afterSeq;
    for (;;) {
      const page = await store.since(conversationId, seq, 500);
      for (const message of page) sendFrame(ws, { type: 'message', ...message });
      if (page.length) seq = page.at(-1).seq;
      if (page.length < 500) break;
    }
    sendFrame(ws, { type: 'synced', conversationId, seq });
  }

  // A heartbeat keeps the user's presence key alive for presenceTtlMs more.
  async function onHeartbeat(userId) {
    // TODO (Chapter 31): set presenceKey(userId) to serverId, expiring after presenceTtlMs
    // milliseconds: pub.set(key, value, { expiration: { type: 'PX', value: presenceTtlMs } }).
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
        if (typeof frame.clientMsgId !== 'string' || typeof frame.body !== 'string' || !frame.body || frame.body.length > 4000) {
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
    // A stand-in for real sign-in: Chapter 6's session cookie would arrive with this request. With
    // cookies, also refuse an upgrade whose Origin header isn't your own site's, in the HTTP
    // server's 'upgrade' event (ws's noServer option): WebSockets aren't covered by CORS, so another
    // page could otherwise open a socket as its visitor.
    const userId = new URL(req.url, 'http://chat').searchParams.get('user');
    if (!userId) {
      ws.close(1008, 'say who you are: ?user=<id>');
      return;
    }
    if (!local.has(userId)) local.set(userId, new Set());
    local.get(userId).add(ws);
    ws.lastSeen = Date.now();
    ws.queue = onHeartbeat(userId).catch((err) => log(`heartbeat: ${err.message}`));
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
      // messages are stored in the order they were sent.
      ws.queue = ws.queue.then(() =>
        handle(ws, userId, frame).catch((err) => {
          log(`${frame.type}: ${err.message}`);
          sendFrame(ws, errorFor(frame, 'internal'));
        }),
      );
    });
    ws.on('error', (err) => log(`socket: ${err.message}`));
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
      await new Promise((resolve) => httpServer.close(resolve));
      await sub.close().catch(() => {});
      await pub.close().catch(() => {});
    },
  };
}

// node server.mjs: one chat server. Run two, on two ports, to chat across them.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
