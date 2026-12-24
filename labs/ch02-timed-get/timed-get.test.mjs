import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { timedGet } from './timed-get.mjs';

let httpServer, httpsServer, silentServer, cert;
const silentSockets = new Set();
const seen = {}; // what the last request sent: its Host and User-Agent headers, and the name in its TLS handshake
const handler = (req, res) => {
  seen.host = req.headers.host;
  seen.agent = req.headers['user-agent'];
  const body = Buffer.from(`you asked for ${req.url}\r\n\r\nin a café`);
  res.writeHead(req.url === '/nope' ? 404 : 200, { 'Content-Type': 'text/plain', 'Content-Length': body.length });
  // Think for 120 ms, then send the body in two pieces, 60 ms apart, that split the é.
  setTimeout(() => res.write(body.subarray(0, -1)), 120);
  setTimeout(() => res.end(body.subarray(-1)), 180);
};
// A lookup that takes 60 ms and finds every name on this machine.
const slowLookup = async () => { await sleep(60); return { address: '127.0.0.1', family: 4 }; };

before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ch02-'));
  execSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -keyout ${dir}/key.pem -out ${dir}/cert.pem ` +
      `-days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost`,
    { stdio: 'ignore' },
  );
  cert = readFileSync(`${dir}/cert.pem`);
  httpServer = http.createServer(handler).listen(0);
  const SNICallback = (name, done) => { seen.sni = name; setTimeout(done, 60, null, null); }; // a 60 ms handshake
  httpsServer = https.createServer({ key: readFileSync(`${dir}/key.pem`), cert, SNICallback }, handler).listen(0);
  // Accepts connections and never answers, except that /drip gets one byte every 50 ms, forever,
  // and /close gets its connection closed.
  silentServer = net.createServer((s) => {
    let drip;
    silentSockets.add(s);
    s.on('data', (d) => {
      if (String(d).startsWith('GET /drip ')) drip ??= setInterval(() => s.write('H'), 50);
      if (String(d).startsWith('GET /close ')) s.end();
    });
    s.on('error', () => {}).on('close', () => { clearInterval(drip); silentSockets.delete(s); });
  }).listen(0);
});
after(() => {
  silentSockets.forEach((s) => s.destroy()); // so a run with a missing timeout still ends
  [httpServer, httpsServer, silentServer].forEach((s) => s.close());
});

const port = (s) => s.address().port;

test('plain HTTP: status, body, and no TLS time', async () => {
  const at = port(httpServer);
  const r = await timedGet(`http://notes.test:${at}/hello?to=you`, { lookup: slowLookup }); // no DNS server knows notes.test
  assert.equal(r.status, 200);
  assert.equal(r.body, 'you asked for /hello?to=you\r\n\r\nin a café', 'the whole path and query, and the whole body');
  assert.equal(seen.host, `notes.test:${at}`, 'the Host header keeps a port that is not the default');
  assert.ok(seen.agent, 'send a User-Agent header: some sites refuse a request without one');
  assert.equal(r.timings.tlsMs, 0);
  assert.ok(!process.getActiveResourcesInfo().includes('Timeout'), 'clear the timer, or the program waits for it before it exits');
  assert.equal((await timedGet(`http://localhost:${at}/nope`)).status, 404);
  await assert.rejects(timedGet(`http://localhost:${port(silentServer)}/close`), 'a connection that closes with no answer is an error');
  const refused = await timedGet('http://notes.test/', { lookup: slowLookup, timeoutMs: 1000 }).catch((err) => err);
  if (refused.syscall === 'connect') assert.equal(refused.port, 80, 'http uses port 80 when the URL names none');
});

test('HTTPS: the TLS handshake takes measurable time', async () => {
  const at = port(httpsServer);
  const r = await timedGet(`https://localhost:${at}/secure`, { ca: cert });
  assert.equal(r.status, 200);
  assert.match(r.body, /^you asked for \/secure\r\n/);
  assert.equal(seen.sni, 'localhost', 'servername tells the server which site you want');
  assert.ok(r.timings.tlsMs > 0, 'tlsMs should be above zero for https');
  await assert.rejects(timedGet(`https://localhost:${at}/`), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
  await assert.rejects(timedGet(`https://notes.test:${at}/`, { ca: cert, lookup: slowLookup }), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  const refused = await timedGet('https://localhost/', { ca: cert, timeoutMs: 1000 }).catch((err) => err);
  if (refused.syscall === 'connect') assert.equal(refused.port, 443, 'https uses port 443 when the URL names none');
});

test('timings are non-negative and add up to the total', async () => {
  const r = await timedGet(`https://localhost:${port(httpsServer)}/`, { ca: cert, lookup: slowLookup });
  const { dnsMs, tcpMs, tlsMs, serverMs, downloadMs, totalMs } = r.timings;
  for (const v of [dnsMs, tcpMs, tlsMs, serverMs, downloadMs, totalMs]) assert.ok(v >= 0);
  // The lookup, the handshake and the server are slow on purpose, so each delay must show in its own stage.
  for (const [name, ms, least] of [['dnsMs', dnsMs, 50], ['tlsMs', tlsMs, 50], ['serverMs', serverMs, 110], ['downloadMs', downloadMs, 50]]) {
    assert.ok(ms >= least, `${name} is ${ms}, but that stage took at least ${least} ms`);
  }
  const sum = dnsMs + tcpMs + tlsMs + serverMs + downloadMs;
  assert.ok(Math.abs(sum - totalMs) < 5, `phases add to ${sum}, total is ${totalMs}`);
});

test('a silent server or a stuck DNS lookup fails with ETIMEDOUT instead of hanging', { timeout: 5000 }, async () => {
  let asked = false;
  const stuckLookup = () => { asked = true; return new Promise(() => {}); }; // a DNS lookup that never returns
  const lateLookup = async () => { await sleep(250); return { address: '127.0.0.1', family: 4 }; };
  const at = `localhost:${port(silentServer)}`;
  for (const [url, lookup] of [
    [`http://${at}/`], [`http://${at}/`, stuckLookup], [`https://${at}/`], [`http://${at}/drip`], [`http://${at}/`, lateLookup],
  ]) {
    const started = Date.now();
    await assert.rejects(timedGet(url, { timeoutMs: 300, lookup }), (err) => err.code === 'ETIMEDOUT');
    assert.ok(Date.now() - started < 500, 'one deadline for the whole request: give up soon after timeoutMs');
  }
  assert.ok(asked, 'look up the name with the lookup option, so tests can replace it');
  await sleep(50);
  assert.equal(silentSockets.size, 0, 'destroy the socket when you give up');
});
