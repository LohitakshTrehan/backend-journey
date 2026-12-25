import net from 'node:net';
import { once } from 'node:events';
import pg from 'pg';
import { createClient } from 'redis';
import { randomUUID } from 'node:crypto';
import WebSocket, { WebSocketServer } from 'ws';

// Test helpers: a database and a Redis key prefix of the test file's own, a Redis a test can cut off, a
// raw WebSocket that records what it receives, and a fake server for testing the client on its own.

const BASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test';
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';

// Drops and recreates an empty database named after TEST_DATABASE_URL's, such as notes_test_ch31.
export async function freshDatabase(name) {
  const url = new URL(BASE_URL);
  const database = `${decodeURIComponent(url.pathname.slice(1))}_${name}`;
  const admin = new pg.Client({ connectionString: BASE_URL });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(database)} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(database)}`);
  } finally {
    await admin.end();
  }
  url.pathname = `/${encodeURIComponent(database)}`;
  return url.toString();
}

// A Redis client and a random key prefix; cleanup() deletes the prefix's keys and disconnects.
export async function testRedis() {
  const redis = createClient({ url: TEST_REDIS_URL });
  await redis.connect();
  const prefix = `test:${randomUUID()}:`;
  async function cleanup() {
    for await (const keys of redis.scanIterator({ MATCH: `${prefix}*` })) {
      if (keys.length) await redis.del(keys);
    }
    await redis.close();
  }
  return { redis, prefix, cleanup };
}

// A Redis of the test's own to lose: a proxy in front of the real one. cut() drops its connections and
// refuses new ones, as when Redis is down, and mend() takes them again.
export async function cuttableRedis() {
  const real = new URL(TEST_REDIS_URL);
  const sockets = new Set();
  const proxy = net.createServer((near) => {
    const far = net.connect(Number(real.port || 6379), real.hostname);
    for (const [socket, other] of [[near, far], [far, near]]) {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => {
        sockets.delete(socket);
        other.destroy();
      });
      socket.pipe(other);
    }
  });
  const listen = async (port) => {
    proxy.listen(port, '127.0.0.1');
    await once(proxy, 'listening');
  };
  await listen(0);
  const { port } = proxy.address();
  const url = new URL(TEST_REDIS_URL);
  url.hostname = '127.0.0.1';
  url.port = String(port);
  const cut = () => {
    const closed = new Promise((resolve) => proxy.close(resolve));
    for (const socket of sockets) socket.destroy();
    return closed;
  };
  return { url: url.href, cut, mend: () => listen(port), close: cut };
}

// Opens a WebSocket by hand, so a test can send what no WebSocket library would: any path, then any
// bytes. Resolves with the TCP socket, once the server has answered.
export async function rawUpgrade(port, path) {
  const socket = net.connect(port, '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  const headers = ['Host: chat', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='];
  socket.write(`GET ${path} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
  await once(socket, 'data');
  return socket;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Polls until check() returns something truthy, or fails with message after ms.
export async function waitFor(check, message, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > until) throw new Error(`timed out: ${message}`);
    await sleep(20);
  }
}

// A WebSocket to a chat server as `user`, which keeps every frame it receives. next(type) waits for
// the next frame of that type it hasn't returned yet. Each type keeps its own place, so reading one
// type never skips a frame of another: the server may send an ack and a copy in either order.
export async function rawSocket(url, user) {
  const ws = new WebSocket(`${url}/?user=${encodeURIComponent(user)}`);
  const frames = [];
  const read = new Map(); // type -> how many frames of that type next() has returned
  ws.on('message', (data) => frames.push(JSON.parse(data)));
  ws.on('error', () => {});
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return {
    ws,
    frames,
    send: (frame) => ws.send(JSON.stringify(frame)),
    of: (type) => frames.filter((f) => f.type === type),
    async next(type, ms = 5000) {
      return waitFor(() => {
        const done = read.get(type) ?? 0;
        const frame = frames.filter((f) => f.type === type)[done];
        if (!frame) return null;
        read.set(type, done + 1);
        return frame;
      }, `a frame of type ${type} for ${user}`, ms);
    },
    close: () => ws.terminate(),
  };
}

// A WebSocket server that plays a chat server's part by hand: it records each connection's frames,
// and the test sends frames back with conn.push(frame). While fake.refusing is true, it closes each
// connection as soon as it opens, as a server with something wrong might.
export async function fakeServer() {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => wss.once('listening', resolve));
  const connections = [];
  wss.on('connection', (ws, req) => {
    const conn = {
      ws,
      user: new URL(req.url, 'http://x').searchParams.get('user'),
      frames: [],
      push: (frame) => ws.send(JSON.stringify(frame)),
      of: (type) => conn.frames.filter((f) => f.type === type),
    };
    ws.on('message', (data) => conn.frames.push(JSON.parse(data)));
    connections.push(conn);
    if (fake.refusing) ws.terminate();
  });
  const fake = {
    refusing: false,
    url: `ws://127.0.0.1:${wss.address().port}`,
    connections,
    // Waits for the n-th connection (counting from 1).
    connection: (n) => waitFor(() => connections[n - 1], `connection ${n}`),
    close: () =>
      new Promise((resolve) => {
        for (const ws of wss.clients) ws.terminate();
        wss.close(resolve);
      }),
  };
  return fake;
}
