import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { timedGet } from './timed-get.mjs';

let httpServer, httpsServer, silentServer, cert;
const silentSockets = new Set();
const handler = (req, res) => {
  res.setHeader('Content-Type', 'text/plain');
  res.end(`you asked for ${req.url}`);
};

before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ch02-'));
  execSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -keyout ${dir}/key.pem -out ${dir}/cert.pem ` +
      `-days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost`,
    { stdio: 'ignore' },
  );
  cert = readFileSync(`${dir}/cert.pem`);
  httpServer = http.createServer(handler).listen(0);
  httpsServer = https.createServer({ key: readFileSync(`${dir}/key.pem`), cert }, handler).listen(0);
  silentServer = net.createServer((s) => silentSockets.add(s)).listen(0); // accepts connections, never answers
});
after(() => {
  silentSockets.forEach((s) => s.destroy()); // so a run with a missing timeout still ends
  [httpServer, httpsServer, silentServer].forEach((s) => s.close());
});

const port = (s) => s.address().port;

test('plain HTTP: status, body, and no TLS time', async () => {
  const r = await timedGet(`http://localhost:${port(httpServer)}/hello`);
  assert.equal(r.status, 200);
  assert.equal(r.body, 'you asked for /hello');
  assert.equal(r.timings.tlsMs, 0);
});

test('HTTPS: the TLS handshake takes measurable time', async () => {
  const r = await timedGet(`https://localhost:${port(httpsServer)}/secure`, { ca: cert });
  assert.equal(r.status, 200);
  assert.equal(r.body, 'you asked for /secure');
  assert.ok(r.timings.tlsMs > 0, 'tlsMs should be above zero for https');
});

test('timings are non-negative and add up to the total', async () => {
  const r = await timedGet(`https://localhost:${port(httpsServer)}/`, { ca: cert });
  const { dnsMs, tcpMs, tlsMs, serverMs, downloadMs, totalMs } = r.timings;
  for (const v of [dnsMs, tcpMs, tlsMs, serverMs, downloadMs, totalMs]) assert.ok(v >= 0);
  const sum = dnsMs + tcpMs + tlsMs + serverMs + downloadMs;
  assert.ok(Math.abs(sum - totalMs) < 5, `phases add to ${sum}, total is ${totalMs}`);
});

test('a silent server or a stuck DNS lookup fails with ETIMEDOUT instead of hanging', { timeout: 5000 }, async () => {
  let asked = false;
  const stuckLookup = () => { asked = true; return new Promise(() => {}); }; // a DNS lookup that never returns
  for (const options of [{ timeoutMs: 300 }, { timeoutMs: 300, lookup: stuckLookup }]) {
    const started = Date.now();
    await assert.rejects(
      timedGet(`http://localhost:${port(silentServer)}/`, options),
      (err) => err.code === 'ETIMEDOUT',
    );
    assert.ok(Date.now() - started < 2000, 'give up soon after timeoutMs');
  }
  assert.ok(asked, 'look up the name with the lookup option, so tests can replace it');
});
