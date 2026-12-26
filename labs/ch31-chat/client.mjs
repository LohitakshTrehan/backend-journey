import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { backoffDelay } from './backoff.mjs';
import { isBody } from './rules.mjs';

// A chat client that survives a lost connection. It keeps every message it sent until the server
// acks it, and sends them again after it reconnects; the server stores a repeat once. It hands
// received messages to onMessage exactly once each, in seq order, per conversation: it drops
// repeats, and when a seq is missing it asks the server for everything after the last one it has.
// Only a refusal ends a message (not a member, or a bad message); after any other error, which a
// server can send even when the message was stored, it sends the message again, after a backoff.
//
// urls: the servers to try, in turn. After a lost connection it waits (Chapter 28's backoff) and
// connects to the next one. The first wait is up to a second by default: when a server dies, all of
// its clients reconnect at once, and the wider the window, the fewer arrive in each second.
export function createChatClient({
  urls,
  userId,
  heartbeatMs = 5000,
  onMessage = () => {},
  reconnect = { baseMs: 1000, capMs: 30_000 },
}) {
  const pending = new Map(); // clientMsgId -> { frame, resolve, reject }, until the ack
  const lastSeq = new Map(); // conversationId -> the last seq handed to onMessage
  const syncing = new Set(); // conversations with a sync in flight
  const resync = new Set(); // conversations that saw a gap while syncing: sync again after
  const syncFailures = new Map(); // conversationId -> failed syncs in a row
  const presenceWaiters = new Map(); // requestId -> { frame, resolve, reject }, until the answer
  const timers = new Set();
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

  // Runs fn after the backoff for the n-th failure in a row (counting from 1), unless closed first.
  function later(n, fn) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!closed) fn();
    }, backoffDelay(n - 1, reconnect));
    timers.add(timer);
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
        syncFailures.delete(frame.conversationId);
        if (resync.delete(frame.conversationId)) requestSync(frame.conversationId);
        break;
      case 'presence': {
        const waiter = presenceWaiters.get(frame.requestId);
        presenceWaiters.delete(frame.requestId);
        waiter?.resolve(frame.online);
        break;
      }
      case 'error':
        if (frame.clientMsgId !== undefined) onSendError(frame);
        else if (frame.requestId !== undefined) onPresenceError(frame);
        else if (frame.conversationId !== undefined) onSyncError(frame);
        break;
    }
  }

  // A refusal ends the message: the server will never take it. Any other error may have come after
  // the message was stored (the publish failed, say), so send it again, with its clientMsgId.
  function onSendError(frame) {
    const sent = pending.get(frame.clientMsgId);
    if (!sent) return;
    if (frame.code === 'not_a_member' || frame.code === 'bad_message') {
      pending.delete(frame.clientMsgId);
      sent.reject(Object.assign(new Error(`server refused the message: ${frame.code}`), { code: frame.code }));
      return;
    }
    sent.failures = (sent.failures ?? 0) + 1;
    later(sent.failures, () => {
      if (pending.get(frame.clientMsgId) === sent) write(sent.frame);
    });
  }

  // A failed sync frees the conversation for the next one: try again after a backoff, unless the
  // server refused it, which no retry will change.
  function onSyncError(frame) {
    const { conversationId } = frame;
    syncing.delete(conversationId);
    if (frame.code === 'not_a_member' || frame.code === 'bad_sync') {
      resync.delete(conversationId);
      return;
    }
    const failures = (syncFailures.get(conversationId) ?? 0) + 1;
    syncFailures.set(conversationId, failures);
    later(failures, () => requestSync(conversationId));
  }

  function onPresenceError(frame) {
    const waiter = presenceWaiters.get(frame.requestId);
    presenceWaiters.delete(frame.requestId);
    waiter?.reject(Object.assign(new Error(`presence failed: ${frame.code}`), { code: frame.code }));
  }

  function connect() {
    const url = `${urls[next % urls.length]}/?user=${encodeURIComponent(userId)}`;
    const socket = new WebSocket(url);
    ws = socket;
    socket.on('open', () => {
      syncing.clear(); // syncs sent on the old connection will never be answered
      heartbeat = setInterval(() => {
        // Only a connection that has lasted this long ends the backoff. A server that accepts each
        // connection and closes it at once would otherwise be tried again after baseMs, forever.
        attempt = 0;
        write({ type: 'heartbeat' });
      }, heartbeatMs);
      onOpen();
      for (const { frame } of presenceWaiters.values()) write(frame); // nor will presence requests
      opened();
    });
    socket.on('message', (data) => onFrame(JSON.parse(data)));
    socket.on('error', () => {}); // 'close' follows, and reconnects
    socket.on('close', () => {
      clearInterval(heartbeat);
      if (closed || socket !== ws) return;
      stats.reconnects += 1;
      next += 1;
      attempt += 1;
      later(attempt, connect); // close() cancels the wait, so a closed client never reconnects
    });
  }

  connect();

  return {
    stats,
    ready: () => ready,
    // Starts tracking a conversation from afterSeq (0: its whole history) and catches up. A message may
    // have come before the join: a position never moves back, or onMessage would get messages twice.
    join(conversationId, afterSeq = 0) {
      lastSeq.set(conversationId, Math.max(afterSeq, lastSeq.get(conversationId) ?? 0));
      requestSync(conversationId);
    },
    // Sends a message; resolves with { seq, clientMsgId } when the server has stored it. A body the
    // server would refuse is refused here: one too long for a frame would make the server close the
    // connection, and sent again on every new one, it would close them all.
    send(conversationId, body) {
      if (!isBody(body)) {
        return Promise.reject(Object.assign(new Error('a message is 1 to 4,000 characters, with no NUL'), { code: 'bad_message' }));
      }
      const clientMsgId = randomUUID();
      const frame = { type: 'send', conversationId, clientMsgId, body };
      return new Promise((resolve, reject) => {
        pending.set(clientMsgId, { frame, resolve, reject });
        write(frame);
      });
    },
    unacked: () => pending.size,
    // { userId: online } for each id. Each answer carries the requestId of the request it answers.
    presence(userIds) {
      const frame = { type: 'presence', requestId: randomUUID(), userIds };
      return new Promise((resolve, reject) => {
        presenceWaiters.set(frame.requestId, { frame, resolve, reject });
        write(frame);
      });
    },
    close() {
      closed = true;
      clearInterval(heartbeat);
      for (const timer of timers) clearTimeout(timer);
      ws?.terminate();
    },
  };
}
