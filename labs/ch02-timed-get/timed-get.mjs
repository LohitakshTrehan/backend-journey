import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';

// Fetch a URL by hand, timing each stage from Chapter 1.
// Returns { status, body, timings: { dnsMs, tcpMs, tlsMs, serverMs, downloadMs, totalMs } }.
// Tests can pass their own lookup, which works like dns.lookup.
export async function timedGet(url, { ca, timeoutMs = 5000, lookup = dns.lookup } = {}) {
  const { protocol, hostname, host, port, pathname, search } = new URL(url);
  const isHttps = protocol === 'https:';
  const start = performance.now();

  // 1. DNS: turn hostname into an IP address with lookup(hostname).
  // 2. TCP: net.connect to that address and the port (default 80 or 443); wait for 'connect'.
  // 3. TLS (https only): tls.connect({ socket, servername: hostname, ca }); wait for 'secureConnect'.
  // 4. Send "GET <path and query> HTTP/1.1", a Host header, a User-Agent header with any name
  //    (some sites, Wikipedia among them, refuse a request without one) and "Connection: close",
  //    then a blank line. Use host for the Host header: it keeps the port when it isn't the default.
  // 5. Note when the first 'data' chunk arrives, collect every chunk, and wait for 'end'. If no
  //    data came at all, throw. Join the chunks as bytes before you decode them: a chunk can end
  //    in the middle of a character.
  // 6. Parse the status code from the first line and the body after the blank line.
  // 7. If the whole request hasn't finished within timeoutMs, throw an Error whose code is
  //    'ETIMEDOUT', and destroy the socket if there is one. It's one deadline, not one per stage
  //    or per chunk, and it covers DNS too, before any socket exists.
  throw new Error('not implemented');
}
