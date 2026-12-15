import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
export async function timedGet(url, { ca, timeoutMs = 5000 } = {}) {
  const { protocol, hostname, port, pathname, search } = new URL(url);
  const isHttps = protocol === 'https:';
  const start = performance.now();
  let socket;
  const timer = setTimeout(() => socket?.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })), timeoutMs);
  try {
    const { address } = await dns.lookup(hostname);
    const tDns = performance.now();
    socket = net.connect({ host: address, port: Number(port) || (isHttps ? 443 : 80) });
    await once(socket, 'connect');
    const tTcp = performance.now();
    if (isHttps) { socket = tls.connect({ socket, servername: hostname, ca }); await once(socket, 'secureConnect'); }
    const tTls = performance.now();
    socket.write(`GET ${pathname}${search} HTTP/1.1\r\nHost: ${hostname}\r\nConnection: close\r\n\r\n`);
    const chunks = []; let tFirst;
    socket.on('data', (c) => { tFirst ??= performance.now(); chunks.push(c); });
    await once(socket, 'end');
    const tEnd = performance.now();
    const raw = Buffer.concat(chunks).toString('utf8');
    const split = raw.indexOf('\r\n\r\n');
    return { status: Number(raw.split(' ')[1]), body: raw.slice(split + 4),
      timings: { dnsMs: tDns - start, tcpMs: tTcp - tDns, tlsMs: isHttps ? tTls - tTcp : 0, serverMs: tFirst - tTls, downloadMs: tEnd - tFirst, totalMs: tEnd - start } };
  } finally { clearTimeout(timer); socket?.destroy(); }
}
