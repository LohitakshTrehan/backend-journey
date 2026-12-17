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

Every answer carries a TTL in seconds. The browser, the operating system and the resolver all cache the answer that long. That's why a DNS change "takes time to propagate": old answers live on in caches until their TTL runs out.

## TCP: a reliable stream over an unreliable network

The network drops, duplicates and reorders packets. TCP numbers every byte, resends what's lost, and hands your program an ordered stream. Three behaviors matter in practice:

- **The handshake** costs one round trip before any data moves.
- **Slow start.** A new connection may send only about 10 packets (roughly 14 KB) before waiting for acknowledgments. Each round trip, that limit roughly doubles. A warm, reused connection skips the ramp-up, which is one more reason reuse is fast.
- **Head-of-line blocking.** One lost packet stalls every byte behind it on that connection until the resend arrives.

## TLS: privacy and proof of identity

The server sends a certificate: a document that binds a domain name to a public key, signed by a certificate authority (CA). Before trusting it, the client checks three things:

1. The signatures chain up to a CA in its built-in trusted list.
2. The certificate hasn't expired.
3. The name on it matches the host it asked for. The client names that host in its very first message, the Server Name Indication (SNI), so one IP address can serve many sites, each with its own certificate.

The certificate's public key comes with a private key that only the server holds: anything the private key signs, anyone can check with the public key, but nobody else can sign. The server signs the handshake with that private key. That proves it holds the key, because anyone can copy a certificate but not its key. In TLS 1.3 the two sides agree on keys first, so even the certificate travels encrypted, and the whole handshake takes one round trip. A returning client can sometimes send data in the very first flight. Most certificate errors you'll meet are one of those three checks failing. Others mean the two sides couldn't speak TLS at all: speak TLS to a plain-HTTP port and Node reports `ERR_SSL_WRONG_VERSION_NUMBER`.

## HTTP/1.1, HTTP/2 and HTTP/3

|  | HTTP/1.1 | HTTP/2 | HTTP/3 |
| --- | --- | --- | --- |
| Runs on | TCP and TLS | TCP and TLS | QUIC over UDP, with TLS built in |
| Requests in flight per connection | One, so browsers open about 6 connections per host | Many, interleaved as streams | Many, as independent streams |
| Headers | Plain text, repeated on every request | Compressed | Compressed |
| A lost packet stalls | That one connection | Every stream on the connection | Only the stream that lost it |
| Setup on a new connection | 2 round trips (TCP, then TLS) | 2 round trips | 1 round trip |

UDP, the internet's other transport, sends single packets with no connection, no ordering and no resends. QUIC builds reliable streams on top of it, one per request, so a lost packet stalls only its own stream, and it merges the TLS handshake into its own, which saves a round trip. Domain sharding, sprite sheets and giant bundles were all workarounds for HTTP/1.1's one-request-at-a-time connections. HTTP/2 made most of them unnecessary. Sharding even hurts there, because it splits one warm connection into several cold ones.

## Timeouts

A request can fail fast or fail slow. Failing fast is a refused connection or a DNS error, and you know within milliseconds. Failing slow is a server that accepts the connection and never answers: without a timeout, you wait forever while holding memory and a connection. From now on, every network call you write gets a timeout. In the browser, `fetch` has none by default, and Node's gives up only after about 5 minutes without response headers. Pass `signal: AbortSignal.timeout(ms)` instead. A timeout also can't tell you what happened. The request may be lost or still queued, the server may have crashed or paused, or it may have done the work while its reply was lost (Ref: DDIA: chapter 8 page 278-279). So after a timeout you don't know whether a write happened, which is why Chapter 3 asks which requests are safe to retry. Choosing the length is a trade: too short, and a server that is only slow is treated as dead, and retries pile onto it just when it's struggling; too long, and users wait (Ref: DDIA: chapter 8 page 281-282).

## Read alongside

**Core, this week:**

- **DDIA** chapter 8, section "Unreliable Networks", page 277-287, especially "Timeouts and Unbounded Delays", page 281-284. It explains why a timeout can't tell you whether the other side is dead or just slow.
- **AlgoMaster** Computer Networks, the Transport lessons: [The TCP Three-Way Handshake](https://algomaster.io/learn/computer-networks/tcp-three-way-handshake), [Congestion Control: Slow Start, AIMD, Reno, Cubic, BBR](https://algomaster.io/learn/computer-networks/congestion-control) and [Head-of-Line Blocking](https://algomaster.io/learn/computer-networks/head-of-line-blocking).
- **AlgoMaster** Computer Networks, DNS and HTTP: [DNS Record Types](https://algomaster.io/learn/computer-networks/dns-record-types), [DNS Caching and TTLs](https://algomaster.io/learn/computer-networks/dns-caching-and-ttls), [HTTP/1.1 vs HTTP/2 vs HTTP/3](https://algomaster.io/learn/computer-networks/http-1-vs-2-vs-3) and [TLS Handshake Step-by-Step](https://algomaster.io/learn/computer-networks/tls-handshake).
- **Free:** High Performance Browser Networking, [Building Blocks of TCP](https://hpbn.co/building-blocks-of-tcp/) and [Transport Layer Security](https://hpbn.co/transport-layer-security-tls/).

**Go deeper:**

- **AlgoMaster** Computer Networks: [Certificate Validation and Common Failures](https://algomaster.io/learn/computer-networks/certificate-validation), [Connection Pooling and Keep-Alive](https://algomaster.io/learn/computer-networks/connection-pooling), [HTTP/3 and QUIC](https://algomaster.io/learn/computer-networks/http-3-and-quic), [Debugging DNS with dig and nslookup](https://algomaster.io/learn/computer-networks/debugging-dns) and [curl and wget Like a Pro](https://algomaster.io/learn/computer-networks/curl-and-wget).
- **AlgoMaster** newsletter: [How DNS Actually Works](https://blog.algomaster.io/p/how-dns-actually-works).
- **AlgoMaster** Operating Systems: [Network Sockets: Buffers, Backlog, and Accept Queues](https://algomaster.io/learn/operating-systems/network-sockets-and-the-kernel), what the kernel does with a connection before your code accepts it, and [Investigating Network and Sockets](https://algomaster.io/learn/operating-systems/investigating-network-and-sockets). System Design Interviews: [Networking Concepts](https://algomaster.io/learn/system-design-interviews/networking), this chapter as interviews test it.
- **Free:** [The Illustrated TLS 1.3 Connection](https://tls13.xargs.org/), every byte of a real handshake, annotated.
- **Free:** [Mess With DNS](https://messwithdns.net/), a sandbox where you create real DNS records and watch queries arrive, and Julia Evans's [What happens when you update your DNS?](https://jvns.ca/blog/how-updating-dns-works/).
- **Free:** High Performance Browser Networking, [HTTP/2](https://hpbn.co/http2/), and Daniel Stenberg's [HTTP/3 explained](https://http3-explained.haxx.se/).
- **Jordan has no life** (YouTube): [TCP vs. UDP in 12 minutes](https://www.youtube.com/watch?v=hPSsPCNxta4).

## Lab

### Part A: DNS and connection reuse (30 minutes)

Look up three kinds of record. The number before `IN` in each answer line is the TTL.

```bash
dig www.wikipedia.org
dig +short www.google.com AAAA
dig www.github.com CNAME
```

Run the first command twice, a few seconds apart. The TTL shrinks, because your resolver is counting down its cached copy.

Now fetch two pages from the same host in one curl call:

```bash
curl -s -o /dev/null -o /dev/null -w "new connections: %{num_connects}  connect %{time_connect}s\n" https://www.wikipedia.org/ https://www.wikipedia.org/wiki/HTTP
```

The second line shows `new connections: 0` and a connect time of zero, because curl reused the first connection.

Last, open DevTools on any large site. Right-click the Network tab's column headers and turn on **Protocol** and **Connection ID**. Note which origins use `h2` or `h3`, and how many requests share each connection.

### Part B: a client that times every stage

You'll write `timedGet(url)`, a small curl. It does the DNS lookup, TCP connect, TLS handshake and HTTP request by hand, and times each one. Both files below are already in your repo at `labs/ch02-timed-get/`, so read them here and work there. Run `node --test` in that folder: all four tests fail until you implement it. The tests start their own HTTP and HTTPS servers, using a certificate made with `openssl`, which macOS already has.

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
  // 4. Send "GET <path> HTTP/1.1", a Host header and "Connection: close", then a blank line.
  //    Use host for the Host header: it keeps the port when it isn't the default.
  // 5. Note when the first 'data' chunk arrives, collect every chunk, and wait for 'end'.
  // 6. Parse the status code from the first line and the body after the blank line.
  // 7. If nothing has finished within timeoutMs, throw an Error whose code is 'ETIMEDOUT',
  //    and destroy the socket if there is one. The deadline covers DNS too, before any socket exists.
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
```

When the tests pass, point it at real sites:

```bash
node -e "import('./timed-get.mjs').then(async (m) => console.log((await m.timedGet('https://www.wikipedia.org/')).timings))"
```

Real servers often send the body in pieces with `Transfer-Encoding: chunked`, so your body may contain chunk sizes. That's fine here, because you're measuring time, not parsing pages.

<details><summary>Hint 1: one timeout for everything</summary>

Start one `setTimeout` before the DNS lookup, inside a promise that rejects with your `ETIMEDOUT` error when the timer fires. Race each stage against it, as in `await Promise.race([lookup(hostname), deadline])`. During DNS there's no socket yet, so destroying the socket alone can't stop a slow lookup. When the timer fires, also destroy the socket if there is one, and clear the timer in a `finally` block.

</details>

<details><summary>Hint 2: TLS wraps the TCP socket</summary>

`tls.connect({ socket, servername: hostname, ca })` returns a new socket that encrypts over the old one. From then on, read from and write to the TLS socket only.

</details>

## Break it

Each error code tells you a different thing about where the request died. Learn to read them, because you'll see all four in production logs.

1. **Nobody listening.** Call `timedGet('http://localhost:1/')`. You get `ECONNREFUSED` immediately: the machine answered, but no program is on that port.
2. **No such name.** Call `timedGet('http://no-such-host.invalid/')`. You get `ENOTFOUND`: DNS has no record, so no connection was even attempted.
3. **The wrong certificate.** In the HTTPS test, change `localhost` in the URL to `127.0.0.1` and run the tests. You get `ERR_TLS_CERT_ALTNAME_INVALID`, because the name doesn't match the certificate. Node also prints a `DEP0123` warning: RFC 6066 doesn't allow an IP address as the TLS server name. Change it back, then remove `{ ca: cert }`. Now you get `DEPTH_ZERO_SELF_SIGNED_CERT`, because no trusted CA signed it.
4. **No timeout.** Delete your timeout and run the tests. The last test fails after 5 seconds with `test timed out after 5000ms`: the test's own limit stopped it, and without that limit it would hang forever. That's what a stuck dependency does to a server with no timeouts, except the server is also holding a connection and memory for every stuck request. Put the timeout back.

## Check

**1. You change a DNS record whose TTL is 3600. Thirty minutes later, some users still reach the old server. Why, and what would you do differently next time?**

<details><summary>Answer</summary>

Resolvers and browsers cached the old answer for up to an hour. Next time, lower the TTL to about 60 seconds a day before the change, make the change, then raise it again.

</details>

**2. Beyond skipping the handshakes, why is a warm connection faster than a new one?**

<details><summary>Answer</summary>

Slow start. A new connection sends only about 14 KB before waiting for acknowledgments, and grows that limit each round trip. A warm connection has already grown it, so it sends more per round trip.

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

Refused means the machine is reachable but nothing accepts connections on that port: the process is down, or a firewall rejects you. Timed out means no answer at all. The host may be unreachable, a firewall may silently drop packets, or the server accepted and then got stuck. Timeouts are harder to debug and more dangerous, because they're slow.

</details>

## Hard problems

**1. Chunked bodies.** Make `timedGet` decode `Transfer-Encoding: chunked` correctly, even when a chunk-size line or a chunk is split across TCP reads. Done when it returns the exact body from two test servers: a Node `http` server that calls `res.write` several times with delays between calls, and a raw `net` server that splits a chunk-size line across two writes.

**2. Redirects and reuse.** Add a `maxRedirects` option (default 5) that follows `Location`, handles relative URLs and detects loops. Then add a mode that sends several requests over one kept-alive connection to the same host. Measure 10 requests to one site with and without reuse, and explain the difference stage by stage. Done when tests show a relative redirect followed and a loop stopped with an error. Your measurement must show connection setup on only the first of the 10 requests.

**3. Happy Eyeballs.** Many hosts have both IPv6 and IPv4 addresses, and one path is sometimes broken. Implement the core of RFC 8305: look up both families, try IPv6 first, and if it hasn't connected within 250 ms, start IPv4 in parallel. Keep whichever connects first and close the other. Handle both kinds of failure: a fast refusal and a silent timeout. Done when tests with an injected DNS lookup show both failures falling back to IPv4. A refused IPv6 address falls back at once, and a silent one after about 250 ms.

**4. The bandwidth-delay product.** A 1 Gbit/s path has a 100 ms round trip. How much data must be in flight to keep it full? Starting from a 14 KB window that doubles every round trip, how many round trips until a new connection reaches that? How long does a 2 MB download take on a new connection versus a warm one?

<details><summary>Answer</summary>

Bandwidth × round trip = 125 MB/s × 0.1 s = 12.5 MB. Getting from 14 KB to 12.5 MB takes log2(12.5 MB / 14 KB) ≈ 10 doublings, about a second of round trips. A 2 MB download on a new connection sends 14, 28, 56 KB and so on, and needs about 8 round trips (around 800 ms) plus the handshakes. A fully warm connection sends it in about one round trip plus 16 ms of transfer time. That gap is why connection reuse matters so much more than raw bandwidth.

</details>

**5. Interview-grade questions.** Answer AlgoMaster's [Transport Layer](https://algomaster.io/learn/computer-networks/transport-layer-interview-questions), [DNS](https://algomaster.io/learn/computer-networks/dns-interview-questions) and [HTTP and HTTPS](https://algomaster.io/learn/computer-networks/http-https-interview-questions) question sets in writing, before reading any answers. Done when every answer is checked against AlgoMaster's, and each one you got wrong is rewritten in your own words.

## Write-up

In `notes/ch02.md`, record `timedGet` timings for three sites: one near you, one on another continent, and your own product. For each, name the stage that took longest and explain why.

## At work

1. Open your product with DevTools, with the Protocol and Connection ID columns turned on.
2. List every origin the page connects to, its protocol, and how many connections it opens.
3. Run `dig` on your product's API domain and note the record type and TTL.
4. Look for one improvement: an origin on the critical path that costs a new connection (`preconnect` may help), or one still on HTTP/1.1.
5. Log it in general terms, as in Chapter 1, and share the finding with your team.
