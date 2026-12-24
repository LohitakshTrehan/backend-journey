import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

const PORT = 3001;
let server, stderr = ''; // what the server prints to stderr, such as the error that killed it

// True once something accepts connections on the port. It says nothing about the responses.
const accepting = () => new Promise((resolve) => {
  const s = net.connect(PORT, 'localhost', () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});

before(async () => {
  if (await accepting()) throw new Error(`port ${PORT} is taken, so the tests would reach another server: stop it first`);
  server = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', (d) => { stderr += d; });
  for (let i = 0; i < 30; i++) {
    if (await accepting()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start on port ${PORT}\n${stderr}`);
});
after(() => server?.kill());

const rawGet = (path) => rawSend(`GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`);

function rawSend(request) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(PORT, 'localhost', () => socket.write(request));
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
  await new Promise((r) => setTimeout(r, 20));
  const later = await (await fetch(`http://localhost:${PORT}/time`)).json();
  assert.ok(later.now > body.now, 'read the clock on every request');
});

test('an unknown path answers 404 and names the path', async () => {
  const res = await fetch(`http://localhost:${PORT}/nope`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type') ?? '', /^text\/plain/);
  assert.equal(await res.text(), 'no route for /nope');
  for (const [method, path, decoded] of [['GET', '/times', '/times'], ['GET', '/a%2Fb', '/a/b'], ['POST', '/', '/'], ['DELETE', '/time', '/time']]) {
    const other = await fetch(`http://localhost:${PORT}${path}`, { method });
    assert.equal(other.status, 404, `${method} ${path} is not in the table, so it gets 404`);
    assert.equal(await other.text(), `no route for ${decoded}`);
  }
});

test('the raw response has a status line, and Content-Length counts bytes', async () => {
  for (const [path, status, expected] of [
    ['/', '200 OK', /^hello from a raw socket$/],
    ['/time', '200 OK', /^{"now":"[^"]+"}$/],
    ['/caf%C3%A9', '404 Not Found', /^no route for \/café$/], // decode the path before echoing it
    ['/%', '400 Bad Request', /^bad path$/],
  ]) {
    const raw = await rawGet(path);
    const split = raw.indexOf('\r\n\r\n');
    assert.ok(split > 0, 'headers must end with a blank line (\\r\\n\\r\\n)');
    const [statusLine, ...headers] = raw.subarray(0, split).toString('utf8').split('\r\n');
    const body = raw.subarray(split + 4);
    assert.equal(statusLine, `HTTP/1.1 ${status}`, `the status line for ${path}`);
    assert.match(body.toString('utf8'), expected);
    const length = Number(/^content-length:\s*(\d+)$/im.exec(headers.join('\n'))?.[1]);
    assert.equal(length, body.length, `${path}: Content-Length must equal the body size in bytes`);
    assert.match(headers.join('\n'), /^connection: close$/im, 'say Connection: close, because you close the socket');
  }
});

test('one bad client cannot crash the server', async () => {
  const raw = (await rawGet('/%')).toString('utf8');
  assert.match(raw, /^HTTP\/1\.1 400 /, 'a path that will not decode gets 400');
  for (const odd of ['hello', 'GET // HTTP/1.1']) {
    await rawSend(`${odd}\r\n\r\n`).catch(() => {}); // any answer will do
    assert.ok(await accepting(), `the server died on the request line "${odd}"\n${stderr}`);
  }
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => {
      const s = net.connect(PORT, 'localhost', () => {
        if (i % 2) s.write('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'); // every other client sends nothing first
        // Hang up abruptly, at once or up to 3 ms later, as a crashed browser tab or a flaky network does.
        setTimeout(() => { s.resetAndDestroy(); resolve(); }, i % 4);
      });
      s.on('error', resolve);
    });
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(await accepting(), `the server died: handle the socket error event\n${stderr}`);
  assert.equal((await fetch(`http://localhost:${PORT}/`)).status, 200);
});
