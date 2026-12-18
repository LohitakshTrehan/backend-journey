import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { backoffDelay } from './backoff.mjs';

// A chat client that survives a lost connection. It keeps every message it sent until the server
// acks it, and sends them again after it reconnects; the server stores a repeat once. It hands
// received messages to onMessage exactly once each, in seq order, per conversation: it drops
// repeats, and when a seq is missing it asks the server for everything after the last one it has.
//
// urls: the servers to try, in turn. After a lost connection it waits (Chapter 28's backoff) and
// connects to the next one.
export function createChatClient({
  urls,
  userId,
  heartbeatMs = 5000,
  onMessage = () => {},
  reconnect = { baseMs: 100, capMs: 5000 },
}) {
  const pending = new Map(); // clientMsgId -> { frame, resolve, reject }, until the ack
  const lastSeq = new Map(); // conversationId -> the last seq handed to onMessage
  const syncing = new Set(); // conversations with a sync in flight
  const resync = new Set(); // conversations that saw a gap while syncing: sync again after
  const presenceWaiters = [];
  const stats = { delivered: 0, duplicates: 0, gaps: 0, reconnects: 0 };
  let ws = null;
  let attempt = 0;
  let next = 0;
  let closed = false;
  let heartbeat = null;
  let opened;
  const ready = new Promise((resolve) => {
    opened = resolve;
  });

  function write(frame) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
  }

  // Asks for everything after the last seq handed on. If a sync is already in flight, its answer
  // may end before the message that showed the gap, so remember to sync again when it ends.
  function requestSync(conversationId) {
    if (syncing.has(conversationId)) {
      resync.add(conversationId);
      return;
    }
    syncing.add(conversationId);
    write({ type: 'sync', conversationId, afterSeq: lastSeq.get(conversationId) ?? 0 });
  }

  // Runs on every (re)connection: send again every message not yet acked, with its original
  // clientMsgId, and catch up on every conversation, from the last seq handed on.
  function onOpen() {
    // TODO (Chapter 31): write every pending message's frame again, as it was (the same
    // clientMsgId, so the server stores it once), then requestSync each conversation in lastSeq.
  }

  // Hands a message on only if it's the next one for its conversation: drops a seq it already has,
  // and on a gap asks for the missing ones instead.
  function receive(message) {
    // TODO (Chapter 31): compare message.seq with the last seq handed on for its conversation
    // (lastSeq, 0 if none). At or below it: a repeat, so count it in stats.duplicates and drop it.
    // More than one above it: a gap, so count it in stats.gaps, requestSync, and drop it (the sync
    // sends it again, in order). Exactly one above: record it in lastSeq, count stats.delivered, and
    // call onMessage(message).
    onMessage(message);
  }

  function onFrame(frame) {
    switch (frame.type) {
      case 'message':
        receive(frame);
        break;
      case 'ack': {
        const sent = pending.get(frame.clientMsgId);
        pending.delete(frame.clientMsgId);
        sent?.resolve({ seq: frame.seq, clientMsgId: frame.clientMsgId });
        break;
      }
      case 'synced':
        syncing.delete(frame.conversationId);
        if (resync.delete(frame.conversationId)) requestSync(frame.conversationId);
        break;
      case 'presence':
        presenceWaiters.shift()?.(frame.online);
        break;
      case 'error': {
        const sent = pending.get(frame.clientMsgId);
        if (sent) {
          pending.delete(frame.clientMsgId);
          sent.reject(Object.assign(new Error(`server refused the message: ${frame.code}`), { code: frame.code }));
        } else if (frame.conversationId !== undefined) {
          syncing.delete(frame.conversationId);
        }
        break;
      }
    }
  }

  function connect() {
    const url = `${urls[next % urls.length]}/?user=${encodeURIComponent(userId)}`;
    const socket = new WebSocket(url);
    ws = socket;
    socket.on('open', () => {
      attempt = 0;
      syncing.clear(); // syncs sent on the old connection will never be answered
      heartbeat = setInterval(() => write({ type: 'heartbeat' }), heartbeatMs);
      onOpen();
      opened();
    });
    socket.on('message', (data) => onFrame(JSON.parse(data)));
    socket.on('error', () => {}); // 'close' follows, and reconnects
    socket.on('close', () => {
      clearInterval(heartbeat);
      if (closed || socket !== ws) return;
      stats.reconnects += 1;
      next += 1;
      setTimeout(connect, backoffDelay(attempt++, reconnect));
    });
  }

  connect();

  return {
    stats,
    ready: () => ready,
    // Starts tracking a conversation from afterSeq (0: its whole history) and catches up.
    join(conversationId, afterSeq = 0) {
      lastSeq.set(conversationId, afterSeq);
      requestSync(conversationId);
    },
    // Sends a message; resolves with { seq, clientMsgId } when the server has stored it.
    send(conversationId, body) {
      const clientMsgId = randomUUID();
      const frame = { type: 'send', conversationId, clientMsgId, body };
      return new Promise((resolve, reject) => {
        pending.set(clientMsgId, { frame, resolve, reject });
        write(frame);
      });
    },
    unacked: () => pending.size,
    // { userId: online } for each id.
    presence(userIds) {
      return new Promise((resolve) => {
        presenceWaiters.push(resolve);
        write({ type: 'presence', userIds });
      });
    },
    close() {
      closed = true;
      clearInterval(heartbeat);
      ws?.terminate();
    },
  };
}
