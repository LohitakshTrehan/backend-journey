import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

const PORT = 3001;
let server;

// True once something accepts connections on the port. It says nothing about the responses.
const accepting = () => new Promise((resolve) => {
  const s = net.connect(PORT, 'localhost', () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});

before(async () => {
  server = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 30; i++) {
    if (await accepting()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start on port 3001');
});
after(() => server.kill());

function rawGet(path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(PORT, 'localhost', () => {
      socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`);
    });
    const chunks = [];
    socket.on('data', (c) => chunks.push(c));
    socket.on('end', () => resolve(Buffer.concat(chunks)));
    socket.on('error', reject);
    socket.setTimeout(2000, () => reject(new Error('no response within 2s: did you end the socket?')));
  });
}

test('GET / answers 200 with a plain-text greeting', async () => {
  const res = await fetch(`http://localhost:${PORT}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/plain/);
  assert.equal(await res.text(), 'hello from a raw socket');
});

test('GET /time answers 200 with JSON holding the current time', async () => {
  const res = await fetch(`http://localhost:${PORT}/time`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  const body = await res.json();
  assert.equal(body.now, new Date(body.now).toISOString(), 'now should be an ISO 8601 string, as toISOString() writes it');
  assert.ok(Math.abs(Date.parse(body.now) - Date.now()) < 5000, 'now should be close to the current time');
});

test('an unknown path answers 404 and names the path', async () => {
  const res = await fetch(`http://localhost:${PORT}/nope`);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), 'no route for /nope');
});

test('the raw response has a status line, and Content-Length counts bytes', async () => {
  const raw = await rawGet('/caf%C3%A9');
  const text = raw.toString('utf8');
  assert.match(text, /^HTTP\/1\.1 404 Not Found\r\n/);
  const split = raw.indexOf('\r\n\r\n');
  assert.ok(split > 0, 'headers must end with a blank line (\\r\\n\\r\\n)');
  const headers = raw.subarray(0, split).toString('utf8');
  const body = raw.subarray(split + 4);
  assert.equal(body.toString('utf8'), 'no route for /café', 'decode the path before echoing it');
  const length = Number(/content-length:\s*(\d+)/i.exec(headers)?.[1]);
  assert.equal(length, body.length, 'Content-Length must equal the body size in bytes');
  assert.match(headers, /\r\nconnection: close(\r\n|$)/i, 'say Connection: close, because you close the socket');
});

test('one bad client cannot crash the server', async () => {
  const raw = (await rawGet('/%')).toString('utf8');
  assert.match(raw, /^HTTP\/1\.1 400 /, 'a path that will not decode gets 400');
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => {
      const s = net.connect(PORT, 'localhost', () => {
        s.write('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n');
        s.resetAndDestroy(); // hang up abruptly, as a crashed browser tab or a flaky network does
        resolve();
      });
      s.on('error', resolve);
    });
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(await accepting(), 'the server died: handle the socket error event');
  assert.equal((await fetch(`http://localhost:${PORT}/`)).status, 200);
});
