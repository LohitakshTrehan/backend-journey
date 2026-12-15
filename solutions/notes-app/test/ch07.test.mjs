import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { isPrivateAddress, checkUrl } from '../security.mjs';
import { fakeAuth } from './helpers.mjs';

const ORIGIN = 'http://localhost:3000';
let server, base, internal, internalHits = 0;

before(async () => {
  server = createApp({ store: createMemoryStore(), auth: fakeAuth(), log: () => {}, allowedOrigins: [ORIGIN] }).listen(0);
  // Plays an internal-only service (like a cloud metadata server) that an attacker wants to reach.
  internal = http.createServer((req, res) => { internalHits++; res.end('<title>secret admin panel</title>'); }).listen(0);
  await Promise.all([once(server, 'listening'), once(internal, 'listening')]);
  base = `http://localhost:${server.address().port}`;
});
after(() => { server.close(); internal.close(); });

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('every response carries the security headers, and no X-Powered-By', async () => {
  const res = await fetch(`${base}/health`);
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('referrer-policy'));
  assert.match(res.headers.get('strict-transport-security') ?? '', /max-age=\d+/);
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('a state-changing request from another site is refused', async () => {
  const res = await post('/notes', { title: 'forged' }, { Origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'forbidden_origin');
  assert.equal((await post('/notes', { title: 'x' }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
});

test('your own site, and tools that send no Origin, still work', async () => {
  assert.equal((await post('/notes', { title: 'from the UI' }, { Origin: ORIGIN })).status, 201);
  assert.equal((await post('/notes', { title: 'from curl' })).status, 201);
  assert.equal((await fetch(`${base}/notes`, { headers: { Origin: 'https://evil.example' } })).status, 200, 'reads are not blocked');
});

test('a form-encoded body is refused: only JSON changes data', async () => {
  const res = await fetch(`${base}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'title=forged' });
  assert.equal(res.status, 415);
});

test('isPrivateAddress knows the address ranges an attacker aims for', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'not-an-ip']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '142.250.72.14', '2607:f8b0:4005:80b::200e']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('checkUrl resolves names first, and refuses any private answer', async () => {
  const lookup = async (host) => ({
    'public.example': [{ address: '93.184.215.14' }],
    'sneaky.example': [{ address: '10.0.0.5' }],
    'mixed.example': [{ address: '93.184.215.14' }, { address: '127.0.0.1' }],
  })[host] ?? [];
  assert.equal((await checkUrl('https://public.example/page', { lookup })).address, '93.184.215.14');
  for (const url of ['http://sneaky.example/', 'http://mixed.example/', 'http://nowhere.example/', 'file:///etc/passwd', 'gopher://public.example/', 'http://user:pw@public.example/']) {
    await assert.rejects(checkUrl(url, { lookup }), (err) => err.code === 'blocked_url', url);
  }
});

test('importing from an internal address is refused without ever connecting', async () => {
  const port = internal.address().port;
  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, `http://2130706433:${port}/`, 'http://169.254.169.254/computeMetadata/v1/', 'file:///etc/passwd']) {
    const res = await post('/notes/import', { url });
    assert.equal(res.status, 400, url);
    assert.equal((await res.json()).error.code, 'blocked_url', url);
  }
  assert.equal(internalHits, 0, 'the internal service must never be contacted');
});
