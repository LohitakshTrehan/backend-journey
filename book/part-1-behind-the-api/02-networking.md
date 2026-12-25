# 2 · Networking for people who know the Network tab

Every slow request you've debugged in DevTools comes down to four protocols: DNS, TCP, TLS and HTTP. This chapter goes one level below the Network tab on each, and you write a client that speaks all four by hand and times them.

## Addresses, ports and DNS

An IP address names a machine, such as `142.250.72.14` (IPv4) or `2607:f8b0::200e` (IPv6). A port names a program on that machine: 443 for HTTPS, 5432 for Postgres, 3000 for your dev server.

DNS maps names to addresses through records:

| Record | Holds | Example use |
| --- | --- | --- |
| A | An IPv4 address | `api.example.com` → `203.0.113.7` |
| AAAA | An IPv6 address | The same name, over IPv6 |
| CNAME | Another name to look up instead | `www` → a CDN's hostname |
| TXT | Free text | Proving you own a domain |

When no cache has the answer, your resolver works through the name from right to left. A root server tells it which servers handle `.com`. One of those tells it which servers handle `example.com`. One of those holds the domain's records, and gives the address. It's called an authoritative server, because its answers come from the records themselves, not from a cache. Each step can cost a round trip, so the answer is worth caching.

Follow the numbers. The resolver comes back after each reply and asks the next server itself, so a name that nobody has cached costs four round trips.

![The resolver asks each server itself, and all but the last only point to the next](../images/ch02-dns-lookup.png)

Every answer carries a TTL in seconds. The browser, the operating system and the resolver all cache the answer that long. That's why a DNS change "takes time to propagate": old answers live on in caches until their TTL runs out.

## TCP: a reliable stream over an unreliable network

Data crosses the network in packets, pieces of up to about 1,500 bytes that each travel on their own. The network can drop, duplicate and reorder them. TCP numbers every byte. The receiver acknowledges what arrived, the sender resends what goes unacknowledged, and your program gets an ordered stream. Three behaviors matter in practice:

- **The handshake** costs one round trip before any data moves.
- **Head-of-line blocking.** One lost packet stalls every byte behind it on that connection until the resend arrives. The later packets may be there already, but TCP hands over bytes only in order, so they wait.
- **Slow start.** The sender doesn't know how much the path can carry, so it starts low and finds out. A new connection may send only about 10 packets (roughly 14 KB) before waiting for acknowledgments. That limit is the congestion window, and it roughly doubles each round trip until packets start to get lost. So a 40 KB response takes two round trips on a new connection: 14 KB, then the rest. A warm connection, one already open and used, skips the ramp-up, which is one more reason reuse is fast. After a quiet spell, though, many servers start the ramp-up again, as Linux does by default.

Try slow start yourself. The handshakes come first, and aren't counted here. Drag **Response** to 50 KB, and a third round trip appears. Then pick **Warm connection**, whose earlier responses have already raised the limit, and one round trip is enough.

![Slow start: the limit doubles each round trip, so a new connection can need more of them](../images/ch02-slow-start.png)

*[Click here to play with this interaction](../assets/ch02-slow-start/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e33dd85e-4e7b).*

## TLS: privacy and proof of identity

The server sends a certificate: a document that binds a domain name to a public key, one half of a key pair explained below. It's signed by a certificate authority (CA), an organization that checks who controls a name before it signs. Before trusting it, the client checks three things:

1. The signatures chain up to a CA in its built-in trusted list. That CA, a root, rarely signs a site's certificate itself: it signs an intermediate CA's, which signs the site's. The client checks each link.
2. The certificate hasn't expired.
3. The name on it matches the host it asked for. The client names that host in its very first message, the Server Name Indication (SNI), so one IP address can serve many sites, each with its own certificate.

The certificate's public key comes with a private key that only the server holds: anything the private key signs, anyone can check with the public key, but nobody else can sign. The server signs the handshake with that private key. That proves it holds the key, because anyone can copy a certificate but not its key.

In TLS 1.3 the two sides agree on keys first, so even the certificate travels encrypted, and the whole handshake takes one round trip. They can do that in the open, with a method called Diffie-Hellman. Each side sends a fresh public value and keeps the secret it was made from. Each then combines its own secret with the other's value, and both get the same key. Someone who saw both values can't work it out.

The picture does it with numbers small enough to check: paste any of its formulas into your browser's console. Drag either secret, and the two sides still end with the same key, which the wire never shows. **Next** goes on to the certificate. Real TLS uses numbers hundreds of bits long, and usually points on a curve in place of these powers.

![Both sides end with the same key, and the wire never carries it](../images/ch02-key-exchange.png)

*[Click here to play with this interaction](../assets/ch02-key-exchange/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e33dd85e-4e7b).*

A returning client can sometimes send data with its very first message, the 0-RTT of Chapter 1's Check. An attacker who records that message can send it again, so it's only for requests that are safe to repeat.

Most certificate errors you'll meet are one of those three checks failing. Others mean the two sides couldn't speak TLS at all: speak TLS to a plain-HTTP port and Node reports `ERR_SSL_WRONG_VERSION_NUMBER`.

## HTTP/1.1, HTTP/2 and HTTP/3

|  | HTTP/1.1 | HTTP/2 | HTTP/3 |
| --- | --- | --- | --- |
| Runs on | TCP and TLS | TCP and TLS | QUIC over UDP, with TLS built in |
| Requests in flight per connection | One, so browsers open about 6 connections per host | Many, interleaved as streams | Many, as independent streams |
| Headers | Plain text, repeated on every request | Compressed | Compressed |
| A lost packet stalls | That one connection | Every stream on the connection | Only the stream that lost it |
| Setup on a new connection | 2 round trips (TCP, then TLS) | 2 round trips | 1 round trip |

A stream is one request and its response, kept apart from the others on the same connection. UDP, the internet's other transport, sends single packets with no connection, no ordering and no resends. QUIC builds reliable streams on top of it, one per request, so a lost packet stalls only its own stream, and it merges the TLS handshake into its own, which saves a round trip.

The table's last row counts round trips, and here they are. ClientHello and ServerHello are TLS's first two messages, and Finished is its last. Press **Next** to follow a new connection message by message. Then pick **New, HTTP/3** and **Already open**, and watch the handshakes disappear.

![Each handshake costs a round trip before the request can leave](../images/ch02-handshakes.png)

*[Click here to play with this interaction](../assets/ch02-handshakes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e33dd85e-4e7b).*

Here is one lost packet, over HTTP/2 and over HTTP/3. Press **Play**, or choose which packet to lose, and compare what has arrived with what the browser has been handed.

![HTTP/2 holds everything behind a lost packet; HTTP/3 holds only that file](../images/ch02-lost-packet.png)

*[Click here to play with this interaction](../assets/ch02-lost-packet/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#e33dd85e-4e7b).*

Domain sharding (spreading files over several hostnames to get more connections), sprite sheets and giant bundles were all workarounds for HTTP/1.1's one-request-at-a-time connections. HTTP/2 made most of them unnecessary. Sharding even hurts there, because it splits one warm connection into several cold ones.

## Timeouts

A request can fail fast or fail slow. Failing fast is a refused connection (the machine answered, but no program listens on that port) or a DNS error, and you know within milliseconds. Failing slow is a server that accepts the connection and never answers: without a timeout, you wait forever while holding memory and a connection. From now on, every network call you write gets a timeout. In the browser, `fetch` has none by default, and Node's gives up only after 10 seconds without a connection, or about 5 minutes without response headers. Pass `signal: AbortSignal.timeout(ms)` instead. A timeout also can't tell you what happened. The request may be lost or still queued, the server may have crashed or paused, or it may have done the work while its reply was lost (Ref: DDIA: chapter 8 page 278-279). So after a timeout you don't know whether a write happened, which is why Chapter 3 asks which requests are safe to retry.

Choosing the length is a trade: too short, and a server that is only slow is treated as dead, and retries pile onto it just when it's struggling; too long, and users wait (Ref: DDIA: chapter 8 page 281-282). A common start is a little above the time within which 99.9% of calls finish on a normal day. If that's 400 ms, a 500 ms timeout gives up on fewer than one healthy call in a thousand. For calls over the internet, leave extra room for slow networks.

## Read alongside

**Core, this week:**

- **DDIA** chapter 8, section "Unreliable Networks", page 277-287, especially "Timeouts and Unbounded Delays", page 281-284. It explains why a timeout can't tell you whether the other side is dead or just slow.
- **AlgoMaster** Computer Networks, the Transport lessons: [The TCP Three-Way Handshake](https://algomaster.io/learn/computer-networks/tcp-three-way-handshake), [Congestion Control: Slow Start, AIMD, Reno, Cubic, BBR](https://algomaster.io/learn/computer-networks/congestion-control) and [Head-of-Line Blocking](https://algomaster.io/learn/computer-networks/head-of-line-blocking).
- **AlgoMaster** Computer Networks, DNS and HTTP: [DNS Record Types](https://algomaster.io/learn/computer-networks/dns-record-types), [DNS Caching and TTLs](https://algomaster.io/learn/computer-networks/dns-caching-and-ttls), [HTTP/1.1 vs HTTP/2 vs HTTP/3](https://algomaster.io/learn/computer-networks/http-1-vs-2-vs-3) and [TLS Handshake Step-by-Step](https://algomaster.io/learn/computer-networks/tls-handshake).
- **Free:** High Performance Browser Networking, [Building Blocks of TCP](https://hpbn.co/building-blocks-of-tcp/).

**Go deeper:**

- **AlgoMaster** Computer Networks: [Certificate Validation and Common Failures](https://algomaster.io/learn/computer-networks/certificate-validation), [Connection Pooling and Keep-Alive](https://algomaster.io/learn/computer-networks/connection-pooling), [HTTP/3 and QUIC](https://algomaster.io/learn/computer-networks/http-3-and-quic), [Debugging DNS with dig and nslookup](https://algomaster.io/learn/computer-networks/debugging-dns) and [curl and wget Like a Pro](https://algomaster.io/learn/computer-networks/curl-and-wget).
- **AlgoMaster** newsletter: [How DNS Actually Works](https://blog.algomaster.io/p/how-dns-actually-works).
- **AlgoMaster** Operating Systems: [Network Sockets: Buffers, Backlog, and Accept Queues](https://algomaster.io/learn/operating-systems/network-sockets-and-the-kernel), what the kernel, the core of the operating system, does with a connection before your code accepts it, and [Investigating Network and Sockets](https://algomaster.io/learn/operating-systems/investigating-network-and-sockets). System Design Interviews: [Networking Concepts](https://algomaster.io/learn/system-design-interviews/networking), this chapter as interviews test it.
- **Free:** [The Illustrated TLS 1.3 Connection](https://tls13.xargs.org/), every byte of a real handshake, annotated.
- **Free:** [Mess With DNS](https://messwithdns.net/), a sandbox where you create real DNS records and watch queries arrive, and Julia Evans's [What happens when you update your DNS?](https://jvns.ca/blog/how-updating-dns-works/).
- **Free:** High Performance Browser Networking, [Transport Layer Security](https://hpbn.co/transport-layer-security-tls/) and [HTTP/2](https://hpbn.co/http2/), and Daniel Stenberg's [HTTP/3 explained](https://http3-explained.haxx.se/).
- **Jordan has no life** (YouTube): [TCP vs. UDP in 12 minutes](https://www.youtube.com/watch?v=hPSsPCNxta4).

## Lab

### Part A: DNS and connection reuse (30 minutes)

`dig`, which macOS includes, asks a resolver one question and prints the reply. Look up three kinds of record. Under `ANSWER SECTION`, each line holds a name, its TTL, `IN` (for internet), the record's type and its value. `+short` prints only the values. Expect two lines from the first command: a CNAME that points to `dyna.wikimedia.org`, and that name's A record.

```bash
dig www.wikipedia.org
dig +short www.google.com AAAA
dig www.github.com CNAME
```

The last command shows a CNAME too: `www.github.com` is another name for `github.com`. Run the first command twice, a few seconds apart. The TTL shrinks, because your resolver is counting down its cached copy. If it jumps up instead, another of the resolver's servers answered, so run it a few more times.

Now fetch two pages from the same host in one curl call:

```bash
curl -s -o /dev/null -o /dev/null -w "new connections: %{num_connects}  connect %{time_connect}s\n" https://www.wikipedia.org/ https://www.wikipedia.org/wiki/HTTP
```

The second line shows `new connections: 0` and a connect time of zero, because curl reused the first connection.

Last, open DevTools on any large site. Right-click the Network tab's column headers and turn on **Protocol** and **Connection ID**. Note which origins use `h2` or `h3`, and how many requests share each connection.

### Part B: a client that times every stage

You'll write `timedGet(url)`, a small curl. It does the DNS lookup, TCP connect, TLS handshake and HTTP request by hand, and times each one. Both files below are already in your repo at `labs/ch02-timed-get/`, so read them here and work there. From the repo root, run `cd labs/ch02-timed-get`, then `node --test`: all four tests fail until you implement it. The tests start their own HTTP and HTTPS servers, using a certificate made with `openssl`, a command-line tool for keys and certificates that macOS already has. No CA signed that certificate, so the tests pass it as `ca`, which replaces Node's built-in list of trusted CAs. `servername` is the SNI name from the lesson.

In the timings, `serverMs` runs from sending the request to the first byte of the reply, and `downloadMs` from there to the last byte. Node's `once(emitter, name)` returns a promise for an event's next firing, and rejects if the emitter emits `error` first.

`timed-get.mjs`, the starter:

```js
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
```

`timed-get.test.mjs`, the tests:

```js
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
```

When the tests pass, point it at real sites:

```bash
node -e "import('./timed-get.mjs').then(async (m) => { const r = await m.timedGet('https://www.wikipedia.org/'); console.log(r.status, r.timings); })"
```

Real servers often send the body in pieces with `Transfer-Encoding: chunked`. A line before each piece gives its size in hexadecimal, so the server can start before it knows the total. Your body may contain those lines. That's fine here, because you're measuring time, not parsing pages.

<details><summary>Hint 1: one timeout for everything</summary>

Start one `setTimeout` before the DNS lookup, inside a promise that rejects with your `ETIMEDOUT` error when the timer fires. Race each stage against it, as in `await Promise.race([lookup(hostname), deadline])`. During DNS there's no socket yet, so destroying the socket alone can't stop a slow lookup. When the timer fires, also destroy the socket if there is one, and clear the timer in a `finally` block.

</details>

<details><summary>Hint 2: TLS wraps the TCP socket</summary>

`tls.connect({ socket, servername: hostname, ca })` returns a new socket that encrypts over the old one. From then on, read from and write to the TLS socket only.

</details>

## Break it

Each error code tells you a different thing about where the request died. Learn to read them, because you'll see all four in production logs. For the first two, run the lab's `node -e` command with the new URL. Node prints the whole error, with the name you want on its `code:` line.

1. **Nobody listening.** Call `timedGet('http://localhost:1/')`. You get `ECONNREFUSED` immediately: the machine answered, but no program is on that port.
2. **No such name.** Call `timedGet('http://no-such-host.invalid/')`. You get `ENOTFOUND`: DNS has no record, so no connection was even attempted.
3. **The wrong certificate.** In the HTTPS test, change `localhost` in the first URL to `127.0.0.1` and run the tests. You get `ERR_TLS_CERT_ALTNAME_INVALID`, because the name doesn't match the certificate. Node also prints a `DEP0123` deprecation warning: RFC 6066, the internet standard that defines SNI, doesn't allow an IP address there. Change it back, then remove the first `{ ca: cert }`. Now you get `DEPTH_ZERO_SELF_SIGNED_CERT`, because the certificate signed itself and isn't in the trusted list. Depth zero is the server's own certificate, the start of the chain. Put `{ ca: cert }` back.
4. **No timeout.** Delete your timeout and run the tests. The last test fails after 5 seconds with `test timed out after 5000ms`: the test's own limit stopped it, and without that limit it would hang forever. That's what a stuck dependency, here a service or database that your server calls, does to a server with no timeouts, except the server is also holding a connection and memory for every stuck request. Put the timeout back.

## Check

**1. You change a DNS record whose TTL is 3600. Thirty minutes later, some users still reach the old server. Why, and what would you do differently next time?**

<details><summary>Answer</summary>

Resolvers and browsers cached the old answer for up to an hour. Next time, lower the TTL to about 60 seconds a day before the change, so every copy cached with the old TTL has expired by then. Make the change, then raise the TTL again.

</details>

**2. Beyond skipping the handshakes, why is a warm connection faster than a new one?**

<details><summary>Answer</summary>

Slow start. A new connection sends only about 14 KB before waiting for acknowledgments, and grows that limit each round trip. A warm connection has already grown it, so it sends more per round trip. That holds while it's busy: after a quiet spell, Linux by default starts the ramp-up again, though the handshakes are still saved.

</details>

**3. On a lossy mobile network, why can HTTP/2 do worse than HTTP/1.1, and what fixes it?**

<details><summary>Answer</summary>

HTTP/2 puts every request on one TCP connection, so one lost packet stalls all of them. HTTP/1.1 spreads requests over about six connections, so a loss stalls only one. HTTP/3 fixes this by running independent streams over QUIC.

</details>

**4. What three things does a client check before trusting a certificate?**

<details><summary>Answer</summary>

It checks three things. The signatures chain up to a trusted CA, the certificate hasn't expired, and the name on it matches the host requested.

</details>

**5. What do `ECONNREFUSED` and `ETIMEDOUT` each tell you about the server?**

<details><summary>Answer</summary>

Refused means the machine is reachable but nothing accepts connections on that port: the process is down, or a firewall, a filter that decides which traffic may pass, rejects you. Timed out means no answer at all. The host may be unreachable, a firewall may silently drop packets, or the server accepted and then got stuck. Timeouts are harder to debug and more dangerous, because they're slow.

</details>

## Hard problems

**1. Chunked bodies.** Make `timedGet` decode `Transfer-Encoding: chunked` correctly, even when a chunk-size line or a chunk is split across TCP reads. Done when it returns the exact body from two test servers: a Node `http` server that calls `res.write` several times with delays between calls, and a raw `net` server that splits a chunk-size line across two writes.

**2. Redirects and reuse.** Add a `maxRedirects` option (default 5) that follows `Location`, handles relative URLs and detects loops. Then add a mode that sends several requests over one kept-alive connection to the same host. Measure 10 requests to one site with and without reuse, and explain the difference stage by stage. Done when tests show a relative redirect followed and a loop stopped with an error. Your measurement must show connection setup on only the first of the 10 requests.

**3. Happy Eyeballs.** Many hosts have both IPv6 and IPv4 addresses, and one path is sometimes broken. Implement the core of RFC 8305: look up both families, try IPv6 first, and if it hasn't connected within 250 ms, start IPv4 in parallel. Keep whichever connects first and close the other. Handle both kinds of failure: a fast refusal and a silent timeout. Done when tests with an injected DNS lookup show both failures falling back to IPv4. A refused IPv6 address falls back at once, and a silent one after about 250 ms.

**4. The bandwidth-delay product.** A 1 Gbit/s path has a 100 ms round trip. How much data must be in flight (sent but not yet acknowledged) to keep it full? Starting from a 14 KB congestion window that doubles every round trip, how many round trips until a new connection reaches that? How long does a 2 MB download take on a new connection versus a warm one?

<details><summary>Answer</summary>

Bandwidth × round trip = 125 MB/s × 0.1 s = 12.5 MB. Getting from 14 KB to 12.5 MB takes log2(12.5 MB / 14 KB) ≈ 10 doublings, about a second of round trips. A 2 MB download on a new connection sends 14, 28, 56 KB and so on, and needs about 8 round trips (around 800 ms) plus the handshakes. A fully warm connection sends it in about one round trip plus 16 ms of transfer time. That gap is why connection reuse matters so much more than raw bandwidth.

</details>

**5. Interview-grade questions.** Answer AlgoMaster's [Transport Layer](https://algomaster.io/learn/computer-networks/transport-layer-interview-questions), [DNS](https://algomaster.io/learn/computer-networks/dns-interview-questions) and [HTTP and HTTPS](https://algomaster.io/learn/computer-networks/http-https-interview-questions) question sets in writing, before reading any answers. Done when every answer is checked against AlgoMaster's, and each one you got wrong is rewritten in your own words.

## Write-up

In `notes/ch02.md`, record `timedGet` timings for three sites: one near you, one on another continent, and your own product, without naming it. Large sites answer from a server near you, so pick a small one for the far site, such as a university's. For each, name the stage that took longest and explain why.

## At work

1. Open your product with DevTools, with the Protocol and Connection ID columns turned on.
2. List every origin the page connects to, its protocol, and how many connections it opens.
3. Run `dig` on your product's API domain and note the record type and TTL.
4. Look for one improvement: an origin on the critical path that costs a new connection (`preconnect` may help), or one still on HTTP/1.1.
5. Log it in general terms, as in Chapter 1, and share the finding with your team.
