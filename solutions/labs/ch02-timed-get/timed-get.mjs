import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
export async function timedGet(url, { ca, timeoutMs = 5000, lookup = dns.lookup } = {}) {
  const { protocol, hostname, host, port, pathname, search } = new URL(url);
  const isHttps = protocol === 'https:';
  const start = performance.now();
  let socket, timer;
  // One deadline for every stage. During DNS there's no socket to destroy, so each await races it.
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = Object.assign(new Error(`timed out after ${timeoutMs} ms`), { code: 'ETIMEDOUT' });
      socket?.destroy(err);
      reject(err);
    }, timeoutMs);
  });
  const step = (promise) => Promise.race([promise, deadline]);
  try {
    const { address } = await step(lookup(hostname));
    const tDns = performance.now();
    socket = net.connect({ host: address, port: Number(port) || (isHttps ? 443 : 80) });
    await step(once(socket, 'connect'));
    const tTcp = performance.now();
    if (isHttps) { socket = tls.connect({ socket, servername: hostname, ca }); await step(once(socket, 'secureConnect')); }
    const tTls = performance.now();
    socket.write(`GET ${pathname}${search} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: timed-get\r\nConnection: close\r\n\r\n`);
    const chunks = []; let tFirst;
    socket.on('data', (c) => { tFirst ??= performance.now(); chunks.push(c); });
    await step(once(socket, 'end'));
    const tEnd = performance.now();
    if (!tFirst) throw Object.assign(new Error('the server closed the connection without answering'), { code: 'ECONNRESET' });
    const raw = Buffer.concat(chunks).toString('utf8');
    const split = raw.indexOf('\r\n\r\n');
    return { status: Number(raw.split(' ')[1]), body: raw.slice(split + 4),
      timings: { dnsMs: tDns - start, tcpMs: tTcp - tDns, tlsMs: isHttps ? tTls - tTcp : 0, serverMs: tFirst - tTls, downloadMs: tEnd - tFirst, totalMs: tEnd - start } };
  } finally { clearTimeout(timer); socket?.destroy(); }
}
