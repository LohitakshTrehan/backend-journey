import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';

// Fetch a URL by hand, timing each stage from Chapter 1.
// Returns { status, body, timings: { dnsMs, tcpMs, tlsMs, serverMs, downloadMs, totalMs } }.
export async function timedGet(url, { ca, timeoutMs = 5000 } = {}) {
  const { protocol, hostname, port, pathname, search } = new URL(url);
  const isHttps = protocol === 'https:';
  const start = performance.now();

  // 1. DNS: turn hostname into an IP address with dns.lookup.
  // 2. TCP: net.connect to that address and the port (default 80 or 443); wait for 'connect'.
  // 3. TLS (https only): tls.connect({ socket, servername: hostname, ca }); wait for 'secureConnect'.
  // 4. Send "GET <path> HTTP/1.1", a Host header and "Connection: close", then a blank line.
  // 5. Note when the first 'data' chunk arrives, collect every chunk, and wait for 'end'.
  // 6. Parse the status code from the first line and the body after the blank line.
  // 7. If nothing has finished within timeoutMs, destroy the socket and throw an Error
  //    whose code is 'ETIMEDOUT'.
  throw new Error('not implemented');
}
