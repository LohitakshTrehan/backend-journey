import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';
import { isPrivateAddress, checkUrl } from '../security.mjs';
import { fakeAuth, TEST_USER } from './helpers.mjs';

const ORIGIN = 'http://localhost:3000';
const EVIL = 'https://evil.example';
const PUBLIC_IP = '93.184.215.14';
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

// Plays the public web: until the test ends, a connection to PUBLIC_IP reaches `handler` instead.
async function publicWeb(t, handler) {
  const web = http.createServer(handler).listen(0, '127.0.0.1');
  await once(web, 'listening');
  const { connect } = net.Socket.prototype;
  net.Socket.prototype.connect = function (...args) {
    const to = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (to?.host === PUBLIC_IP) Object.assign(to, { host: '127.0.0.1', port: web.address().port });
    return connect.apply(this, args);
  };
  t.after(() => { net.Socket.prototype.connect = connect; web.close(); web.closeAllConnections(); });
}

test('every response carries the security headers, and no X-Powered-By', async () => {
  const answers = {
    '/health': await fetch(`${base}/health`),
    'a page': await fetch(`${base}/`),
    'a 404': await fetch(`${base}/nope`),
    'a refused request': await post('/notes', { title: 'forged' }, { Origin: EVIL }),
    'a body that is not JSON': await fetch(`${base}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' }),
  };
  for (const [what, res] of Object.entries(answers)) {
    const csp = (res.headers.get('content-security-policy') ?? '').split(';').map((directive) => directive.trim());
    for (const directive of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"]) {
      assert.ok(csp.includes(directive), `${what}: the policy needs ${directive}`);
    }
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', what);
    assert.match(res.headers.get('referrer-policy') ?? '', /^(strict-origin|strict-origin-when-cross-origin|same-origin|no-referrer)$/, what);
    assert.match(res.headers.get('strict-transport-security') ?? '', /max-age=[1-9]\d{6}/, what);
    assert.equal(res.headers.get('x-powered-by'), null, what);
  }
});

test('a state-changing request from another site is refused', async () => {
  const res = await post('/notes', { title: 'forged' }, { Origin: EVIL });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'forbidden_origin');
  assert.equal((await post('/notes', { title: 'x' }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  // null is what a sandboxed page sends. The rest only look like the allowed origin.
  for (const origin of ['null', `${ORIGIN}.evil.example`, `${ORIGIN}1`, 'http://localhost:4000', 'http://evil.localhost:3000', 'https://localhost:3000']) {
    assert.equal((await post('/notes', { title: 'x' }, { Origin: origin })).status, 403, origin);
  }
  assert.equal((await post('/notes', { title: 'x' }, { Origin: 'http://evil.localhost:3000', 'Sec-Fetch-Site': 'same-site' })).status, 403, 'a sibling subdomain is same-site, and still not yours');
  for (const method of ['PUT', 'PATCH', 'DELETE']) assert.equal((await fetch(`${base}/notes/1`, { method, headers: { Origin: EVIL } })).status, 403, method);
  assert.equal((await post('/auth/login', {}, { Origin: EVIL })).status, 403, 'sign-in is guarded too');
  const early = await fetch(`${base}/notes`, { method: 'POST', headers: { Origin: EVIL, 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(early.status, 403, 'refused before anything parses the body');
  const bare = createApp({ store: createMemoryStore(), auth: fakeAuth(), log: () => {} }).listen(0);
  await once(bare, 'listening');
  const unset = await fetch(`http://localhost:${bare.address().port}/notes`, { method: 'POST', headers: { Origin: EVIL } });
  bare.close();
  assert.equal(unset.status, 403, 'with no allowedOrigins, no site is allowed');
  const { notes } = await (await fetch(`${base}/notes`)).json();
  assert.deepEqual(notes, [], 'a refused request must change nothing'); // the first test to make notes comes next
});

test('your own site, and tools that send no Origin, still work', async () => {
  assert.equal((await post('/notes', { title: 'from the UI' }, { Origin: ORIGIN })).status, 201);
  assert.equal((await post('/notes', { title: 'from curl' })).status, 201);
  assert.equal((await post('/notes', { title: 'x' }, { 'Content-Type': 'application/json; charset=utf-8' })).status, 201);
  assert.equal((await fetch(`${base}/notes`, { headers: { Origin: EVIL } })).status, 200, 'reads are not blocked');
  for (const method of ['POST', 'DELETE']) assert.equal((await fetch(`${base}/nope`, { method, headers: { Origin: ORIGIN } })).status, 404, `${method} with no body needs no Content-Type`);
});

test('a form-encoded body is refused: only JSON changes data', async () => {
  const send = (headers, body) => fetch(`${base}/notes`, { method: 'POST', headers, body, duplex: 'half' });
  const form = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const res = await send(form, 'title=forged');
  assert.equal(res.status, 415);
  assert.equal((await res.json()).error.code, 'unsupported_media_type');
  assert.equal((await send(form, new Blob(['title=forged']).stream())).status, 415, 'a body sent in chunks, with no Content-Length');
  assert.equal((await send({ 'Content-Type': 'text/plain; a=application/json' }, '{"title":"forged"}')).status, 415, 'any site may send text/plain');
  assert.equal((await send({}, Buffer.from('{"title":"forged"}'))).status, 415, 'no Content-Type');
});

test('isPrivateAddress knows the address ranges an attacker aims for', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'not-an-ip',
    '127.8.8.8', '10.255.255.255', '172.31.255.255', '192.168.255.255', '169.254.0.1', '100.127.255.255', '0.1.2.3', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255', 'fc00::1', 'febf::1', 'ff02::1', '::ffff:10.0.0.5', '64:ff9b::a9fe:a9fe', '64:ff9b:1::a00:5', '2002:7f00:1::', '::7f00:1', '2001:0:4136:e378:8000:63bf:3fff:fdd2']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '142.250.72.14', '2607:f8b0:4005:80b::200e',
    '9.255.255.255', '11.0.0.1', '100.63.255.255', '100.128.0.1', '126.255.255.255', '128.0.0.1', '169.253.0.1', '172.15.255.255', '172.32.0.1', '192.167.1.1', '223.255.255.254', '2001:4860:4860::8888']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('checkUrl resolves names first, and refuses any private answer', async (t) => {
  const lookup = async (host) => ({
    'public.example': [{ address: '93.184.215.14' }],
    'sneaky.example': [{ address: '10.0.0.5' }],
    'mixed.example': [{ address: '93.184.215.14' }, { address: '127.0.0.1' }],
    'empty.example': [],
  })[host] ?? Promise.reject(Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' }));
  assert.equal((await checkUrl('https://public.example/page', { lookup })).address, '93.184.215.14');
  assert.equal((await checkUrl('http://[2607:f8b0:4005:80b::200e]/', { lookup })).address, '2607:f8b0:4005:80b::200e', 'an address needs no lookup');
  const blocked = (url, options) => assert.rejects(checkUrl(url, options), (err) => err.code === 'blocked_url' && err.status === 400, String(url));
  for (const url of ['http://sneaky.example/', 'http://mixed.example/', 'http://empty.example/', 'http://nowhere.example/', 'file:///etc/passwd', 'gopher://public.example/', 'http://user:pw@public.example/', 'http://user@public.example/', 'http://[fd00::1]/', 'not a url', undefined]) {
    await blocked(url, { lookup });
  }
  // The real lookup must ask for every address, IPv6 too: fetch may connect to any of them.
  const both = [{ address: '93.184.215.14', family: 4 }, { address: '::1', family: 6 }];
  t.mock.method(dns, 'lookup', async (host, { all, family } = {}) => (all ? both.filter((a) => !family || a.family === family) : both[0]));
  await blocked('http://dual.example/');
});

test('importing from an internal address is refused without ever connecting', { timeout: 20_000 }, async (t) => {
  const port = internal.address().port;
  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, `http://2130706433:${port}/`, 'http://169.254.169.254/computeMetadata/v1/', 'file:///etc/passwd']) {
    const res = await post('/notes/import', { url });
    assert.equal(res.status, 400, url);
    assert.equal((await res.json()).error.code, 'blocked_url', url);
  }
  assert.equal(internalHits, 0, 'the internal service must never be contacted');

  await publicWeb(t, (req, res) => {
    if (req.url === '/moved') return res.writeHead(302, { Location: `http://127.0.0.1:${port}/` }).end();
    if (req.url === '/gone') return res.writeHead(404).end('<title>Gone</title>');
    if (req.url === '/dead') return req.socket.destroy();
    if (req.url === '/hangs') return res.write('<title>');
    if (req.url === '/late') return res.end(`${'x'.repeat(2_000_000)}<title>too late</title>`);
    if (req.url === '/untitled') return res.end('<title> </title>');
    if (req.url === '/hostile') return res.end('<title'.repeat(30_000));
    res.end(`<html><title>A public page${'!'.repeat(300)}</title></html>`);
  });
  const load = (path) => post('/notes/import', { url: `http://${PUBLIC_IP}${path}`, ownerId: 'someone-else' });
  const saved = await load('/');
  assert.equal(saved.status, 201, 'a public page is imported');
  const note = await saved.json();
  assert.match(note.title, /^A public page!+$/);
  assert.ok(note.title.length <= 200, 'a title Postgres accepts');
  assert.equal(note.ownerId, TEST_USER.id);
  assert.equal(note.body, `http://${PUBLIC_IP}/`);
  assert.notEqual((await load('/moved')).status, 201, 'a redirect to an internal address is not followed');
  assert.equal(internalHits, 0, 'a redirect must not reach the internal service');
  assert.equal((await load('/gone')).status, 422);
  assert.equal((await (await load('/late')).json()).title, PUBLIC_IP, 'a title 2 MB into the page is past the limit');
  assert.equal((await (await load('/untitled')).json()).title, PUBLIC_IP);
  const started = performance.now();
  assert.equal((await load('/hostile')).status, 201);
  assert.ok(performance.now() - started < 1500, 'finding the title must not stall the server');
  assert.equal((await load('/dead')).status, 422, 'a site that hangs up is not our 500');
  const { timeout } = AbortSignal;
  t.mock.method(AbortSignal, 'timeout', (ms) => timeout.call(AbortSignal, Math.min(ms, 100))); // don't wait 5 seconds
  assert.equal((await load('/hangs')).status, 422, 'a page that never ends is given up');
});
