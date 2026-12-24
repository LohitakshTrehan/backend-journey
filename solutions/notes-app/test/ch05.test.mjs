import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { loadConfig } from '../config.mjs';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { fakeAuth } from './helpers.mjs';

test('loadConfig applies defaults and parses numbers', () => {
  const config = loadConfig({ DATABASE_URL: 'postgres://u:p@db/notes' });
  assert.equal(config.port, 8080);
  assert.equal(config.databaseUrl, 'postgres://u:p@db/notes');
  assert.equal(config.shutdownTimeoutMs, 10000);
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT: '3000' }).port, 3000);
  assert.ok(Object.isFrozen(config));
  // Neon and many hosts write postgresql://, and numbers must be whole numbers, not just start with one.
  assert.equal(loadConfig({ DATABASE_URL: 'postgresql://db/notes', SHUTDOWN_TIMEOUT_MS: '500' }).shutdownTimeoutMs, 500);
  for (const PORT of ['1', '65535']) assert.equal(loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT }).port, Number(PORT));
  for (const PORT of ['80abc', '0', '65536', '-1', '3000.5']) {
    assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT }), /PORT/, `PORT=${PORT} must be refused`);
  }
  for (const SHUTDOWN_TIMEOUT_MS of ['10s', '-1', '0']) {
    assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://db/notes', SHUTDOWN_TIMEOUT_MS }), /SHUTDOWN_TIMEOUT_MS/, `SHUTDOWN_TIMEOUT_MS=${SHUTDOWN_TIMEOUT_MS} must be refused`);
  }
});

test('loadConfig lists every problem at once', () => {
  assert.throws(() => loadConfig({ PORT: 'eighty', SHUTDOWN_TIMEOUT_MS: 'soon' }),
    (err) => ['DATABASE_URL', 'PORT', 'SHUTDOWN_TIMEOUT_MS'].every((name) => err.message.includes(name)));
});

test('loadConfig never puts a secret in its error message', () => {
  assert.throws(
    () => loadConfig({ DATABASE_URL: 'mysql://admin:hunter2@db/notes' }),
    (err) => /DATABASE_URL/.test(err.message) && !err.message.includes('hunter2'),
  );
});

test('the app serves the UI from public/', async (t) => {
  const server = createApp({ store: createMemoryStore(), auth: fakeAuth(), log: () => {} }).listen(0);
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://localhost:${server.address().port}`;
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal((await fetch(`${url}/package.json`)).status, 404, 'serve public/ and nothing else');
});

// Starts fixtures/slow-server.mjs and resolves with its port, its output so far, and a promise of its exit code.
async function startFixture(t, env = {}) {
  const child = spawn('node', ['fixtures/slow-server.mjs'], { env: { ...process.env, ...env } });
  t.after(() => child.kill('SIGKILL'));
  let out = '', err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  let exitedAt;
  const exited = once(child, 'exit').then(([code]) => { exitedAt = Date.now(); return code; });
  while (!/listening on port (\d+)/.test(out)) {
    if (exitedAt) throw new Error(`the fixture exited before it was listening:\n${err}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  return { child, port: Number(/listening on port (\d+)/.exec(out)[1]), output: () => out, exited, exitedAt: () => exitedAt };
}

// GET over a keep-alive connection, the way browsers and most HTTP clients send requests.
function keepAliveGet(t, url) {
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  return new Promise((resolve, reject) => {
    http.get(url, { agent }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body, at: Date.now() }));
    }).on('error', reject);
  });
}

test('SIGTERM refuses new connections, lets an in-flight request finish, then exits 0', { timeout: 10000 }, async (t) => {
  const { child, port, output, exited, exitedAt } = await startFixture(t);
  const spare = net.connect(port, 'localhost').on('error', () => {}); // open, with no request sent: browsers keep spares
  t.after(() => spare.destroy());
  const inFlight = keepAliveGet(t, `http://localhost:${port}/slow`);
  await new Promise((r) => setTimeout(r, 100));
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 50));
  await assert.rejects(fetch(`http://localhost:${port}/`), 'a new connection after SIGTERM must be refused');
  child.kill('SIGTERM'); // a second signal must change nothing: people press Ctrl-C twice
  child.kill('SIGINT');
  const res = await inFlight;
  assert.equal(res.status, 200);
  assert.equal(res.body, 'finished');
  assert.equal(await exited, 0);
  assert.ok(exitedAt() - res.at < 1000, 'exit soon after the last response, even when the client keeps its connection open');
  assert.match(output(), /slow request finished[\s\S]*cleanup ran[\s\S]*shutdown complete/, 'finish requests, then clean up');
  assert.equal(output().match(/cleanup started/g)?.length, 1, 'clean up once, however many signals come');
});

test('a request that never finishes cannot block shutdown forever', { timeout: 10000 }, async (t) => {
  const { child, port, output, exited } = await startFixture(t, { SHUTDOWN_TIMEOUT_MS: '300' });
  fetch(`http://localhost:${port}/hang`).catch(() => {});
  await new Promise((r) => setTimeout(r, 100));
  const started = Date.now();
  child.kill('SIGTERM');
  assert.equal(await exited, 1);
  assert.ok(Date.now() - started < 2000);
  assert.match(output(), /shutdown timed out/);
  // Nor can a cleanup that never finishes. Ctrl-C sends SIGINT, which must work the same way.
  const stuck = await startFixture(t, { SHUTDOWN_TIMEOUT_MS: '300', CLEANUP_MS: '60000' });
  stuck.child.kill('SIGINT');
  assert.equal(await stuck.exited, 1);
  assert.match(stuck.output(), /shutdown timed out/);
});
