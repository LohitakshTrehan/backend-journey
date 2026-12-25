# 1 · Following one request, from click to database

One `fetch()` call passes through nine stages before data comes back, and this chapter names each one. In the lab you measure them, then build the server end yourself on a raw TCP socket: one end of a network connection, where your program reads and writes plain bytes.

## The journey

![A new connection costs two round trips before the request is sent](../images/ch01-request-journey.png)

Read the top row left to right, then the bottom row right to left. The shaded stages run once per connection, and everything else runs on every request. A round trip is one message to the other side and its reply back, and it's the unit this chapter counts in.

## Step by step

Stages 2 to 4 happen once per connection, not once per request. A reused connection skips straight to stage 5, which is why keep-alive (leaving a connection open for the next request) and HTTP/2 (many requests at once on one connection) matter so much.

1. **The browser checks its caches.** Before any network work, the browser checks its HTTP cache and any service worker. You know this stage already: a fresh `Cache-Control: max-age` hit never leaves the machine.
2. **DNS turns the name into an IP address.** The Domain Name System (DNS) is the internet's directory of names: `api.example.com` becomes an address like `142.250.72.14`. The operating system asks a resolver, a server that looks names up for you, usually run by your internet provider or your company. The resolver may ask other servers in turn. Every answer carries a TTL (time to live), the number of seconds it may be reused, so most lookups come from a cache, like a memoized function whose results expire.
3. **TCP opens a connection.** TCP (Transmission Control Protocol) gives two machines a reliable, ordered stream of bytes. Opening it takes a handshake of three messages. The client sends SYN (synchronize), the server answers SYN-ACK (its own SYN plus an acknowledgment), and the client sends ACK. The client can send data right behind its ACK, so the handshake costs one round trip before any data moves.
4. **TLS secures the connection.** TLS (Transport Layer Security) is the "s" in https. It replaced SSL, whose name many tools still show. The server proves who it is with a certificate, a signed document that names its domain, and both sides agree on encryption keys. Chapter 2 explains how. TLS 1.3 costs one more round trip, and the older TLS 1.2 usually costs two.
5. **The request is sent.** In HTTP/1.1 a request is plain text: a request line (`GET /api/notes HTTP/1.1`), headers, a blank line, then an optional body. HTTP/2 and HTTP/3 carry the same information in small binary pieces called frames. Frames of different requests can be mixed, so one connection carries many requests at once.
6. **The edge receives it.** Large services don't expose their app servers, the machines that run their code, to the internet. At the edge of their network stands a reverse proxy: a server that takes each request on their behalf, passes it to one of them, and passes the answer back. One that spreads requests over many servers is a load balancer, and most edges do both jobs. The edge ends the TLS connection, so it can read the request. It forwards the request only to a healthy server, one that is answering its regular checks (Chapter 5). At Google, that edge is the Google Front End (GFE).
7. **The application server runs a handler.** A router matches the method and path to a handler function, much like a frontend router matches a URL to a component. Middleware, code that runs around every handler, goes first: authentication, logging, and rate limits, which cap how many requests one client may send. Then the handler runs the business logic.
8. **The handler calls other services and the database.** Few handlers work alone. They call other services, separate programs that each do one job, over RPC (remote procedure call), which makes a call to another machine look like calling a function. They also read or write a database. This usually takes most of the server's time, and it's what Parts II and III are about.
9. **The response travels back.** The handler returns a status code, headers and a body. In HTTP/1.1 they travel as text, like the request: a status line (`HTTP/1.1 200 OK`), headers, a blank line, then the body. Headers such as `Cache-Control` and `ETag` decide whether stage 1 can skip the whole trip next time.

## Where the time goes

Network round trips dominate: one California–Europe round trip costs as much as over a million memory reads. Distance alone explains most of that. Light in fiber covers about 200 km each millisecond, so 9,000 km there and back takes at least 90 ms, however fast the server is. The figures below are approximate, in the spirit of the well-known "latency numbers every programmer should know" list. A nanosecond (ns) is a billionth of a second, and a microsecond (µs) a millionth. The last column rescales them to human time.

| Operation | Approximate time | If 1 ns were 1 second |
| --- | --- | --- |
| Read from main memory | 100 ns | about 2 minutes |
| Random read from an SSD | 20–150 µs | 6 hours to 2 days |
| Round trip inside one data center | 0.5 ms | about 6 days |
| One frame at 60 fps | 16 ms | about 6 months |
| Round trip from a user to a nearby data center | 10–50 ms | 4 months to 1.5 years |
| Round trip from California to Europe | 150 ms | about 5 years |

So designs that remove or shorten round trips usually win: reused connections, CDNs (content delivery networks, which answer from a server near the user), caches, and batching many requests into one. You already do this in the frontend with bundling, `preconnect` and avoiding request waterfalls. The backend version is avoiding chains of sequential calls, like one database query per item in a list (the "N+1 query" problem). A handler that loads 50 notes with one query, then each note's author with one more, makes 51 queries. At 0.5 ms a round trip, that's about 25 ms of waiting. Two queries, the notes and then all their authors at once, wait 1 ms.

One request's time also says little on its own, because the same request takes a different time on every run. So teams sort a minute's response times and quote percentiles: the p50, or median, is the time within which half the requests finish, and the p99 the time within which 99% do (Ref: DDIA: chapter 1 page 13-16). Say 980 of 1,000 requests take 50 ms, and 20 take 2 seconds. The average is 89 ms, which no request took. The p50 is 50 ms, and the p99, 2 seconds, shows the problem.

Here are those 1,000 requests, sorted. Drag the slider down to 10, then up to 11, and watch which number jumps.

![A percentile picks a real request; the average can be a time no request took](../images/ch01-percentiles.png)

*[Click here to play with this interaction](../assets/ch01-percentiles/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#72fd0619-646a).*

Those slowest few percent are called the tail. An average hides it, yet a page that makes many calls often waits on at least one slow one, which Hard problem 4 works out. Core Web Vitals judge your pages at the 75th percentile in the same way.

## Words to know

| Term | Meaning | Frontend cousin |
| --- | --- | --- |
| Round trip time (RTT) | Time for a message to reach the other side and a reply to come back | The gap you see when you ping a host |
| Latency | Time one request takes from start to finish | A request's duration in the Network tab |
| Throughput | How many requests a system handles per second | Frames per second, for servers |
| Port | A number that picks which program on a machine gets a connection | The `:3000` in `localhost:3000` |
| Load balancer | Spreads incoming requests across many identical servers | None; it's new |
| Handler | The function that runs for one method and path | A route's component |
| Middleware | Code that runs around every handler, such as auth or logging | A `fetch` wrapper or interceptor |
| Stateless server | Keeps nothing between requests, so any server can take any request | A pure function with no local state |
| RPC | Calling a function on another machine, with a typed contract | `fetch()` with a generated client |

DDIA splits one of these in two: *response time* is the whole time the client sees, and *latency* is only the time a request waits before it's handled (Ref: DDIA: chapter 1 page 14). Most teams, and this book, say latency for the whole time.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, section "Describing Performance", page 13-17: why averages hide slow requests, and how percentiles such as p99 work.
- **AlgoMaster** Computer Networks: [What Happens When You Type a URL](https://algomaster.io/learn/computer-networks/what-happens-when-you-type-a-url), the same journey in more detail.
- **AlgoMaster** Computer Networks: [20 Must-Know Networking Concepts](https://algomaster.io/learn/computer-networks/20-must-know-networking-concepts), a video overview of the vocabulary.
- **Free:** [High Performance Browser Networking, chapter 1](https://hpbn.co/primer-on-latency-and-bandwidth/), on where latency comes from physically.

**Go deeper:**

- **AlgoMaster** Computer Networks: [Where Latency Comes From](https://algomaster.io/learn/computer-networks/where-latency-comes-from) and [Latency vs Throughput vs Bandwidth](https://algomaster.io/learn/computer-networks/latency-vs-throughput-vs-bandwidth).
- **AlgoMaster** System Design: [Proxy vs Reverse Proxy](https://algomaster.io/learn/system-design/proxy-vs-reverse-proxy), the edge from stage 6.
- **AlgoMaster** newsletter: [Client-Server Architecture Explained](https://blog.algomaster.io/p/client-server-architecture-explained).
- **AlgoMaster** Operating Systems: [What Happens When You Run a Program](https://algomaster.io/learn/operating-systems/what-happens-when-you-run-a-program), the process waiting at the end of the journey. System Design: [What are Load Balancers?](https://algomaster.io/learn/system-design/load-balancers). Newsletter: [Load Balancer vs Reverse Proxy vs API Gateway](https://blog.algomaster.io/p/load-balancer-vs-reverse-proxy-vs-api-gateway).
- **Free:** [what-happens-when](https://github.com/alex/what-happens-when), an exhaustive walk from keypress to pixels.
- **Free:** [Latency numbers by year](https://colin-scott.github.io/personal_website/research/interactive_latency.html), an interactive version of this chapter's table.
- **Free:** [The Tail at Scale](https://research.google/pubs/the-tail-at-scale/), Jeff Dean and Luiz Barroso's paper on why slow outliers dominate large systems. It's needed for Hard problem 4.

## Lab

Before you start, do Start here's Lab setup and Working through the repo, if you haven't: install Node 22, clone the repo, and make the branch `ch01`.

Part A takes about 20 minutes and measures stages 2 to 9 on a real site. Part B takes one or two sessions: you build stage 7 yourself, with nothing but a TCP socket.

### Part A: time a real request

Run this three times, because the first run may wait for DNS and later ones find the answer in a cache. `-s` hides curl's progress meter, `-o /dev/null` throws the page away, and `-w` prints the timers you name:

```bash
curl -s -o /dev/null -w "dns        %{time_namelookup}s\nconnect    %{time_connect}s\ntls        %{time_appconnect}s\nfirst byte %{time_starttransfer}s\ntotal      %{time_total}s\n" https://www.wikipedia.org
```

Each number counts from the start of the request, so none is smaller than the one above it. The total is usually well under a second. Subtract to get each stage:

- **TCP handshake** = connect − dns
- **TLS handshake** = tls − connect
- **Server time plus one round trip** = first byte − tls, because the request has to travel there and the first byte back

Then run `ping -c 3 www.wikipedia.org`. It sends three tiny messages that ask the other machine to echo them, and prints each round trip as `time=`. The TCP handshake should take about one ping round trip, because that's what a handshake costs. If ping is blocked, try another site.

Next, run `curl -sv https://www.wikipedia.org -o /dev/null`. Lines starting with `*` are curl's notes on the connection and TLS, `>` lines are what you sent, and `<` lines are what came back. curl speaks HTTP/2 here and prints it as text. Add `--http1.1` to see the plain-text request of stage 5.

Last, open Chrome DevTools on any site, click the page's own request, the first one in the Network tab, and open **Timing**. Match "DNS Lookup", "Initial connection", "SSL" and "Waiting for server response" to the stages above. "Initial connection" covers TCP and TLS together, and "SSL" is the TLS part of it, so the TCP handshake is the difference.

Find the TCP handshake, in blue, on both rulers. In curl it's a subtraction, and in DevTools it's the part of "Initial connection" that "SSL" doesn't cover.

![One request, two rulers: curl counts from the start, DevTools measures each part](../images/ch01-timers.png)

DevTools shows those two only on a request that opened a new connection. If they're missing, open the site in a new Incognito window and look again. Save all your numbers in `notes/ch01.md`.

### Part B: an HTTP server on a raw TCP socket

Frameworks hide the fact that HTTP/1.1 is just text sent over TCP. Build a server using only `node:net`, without the `http` module. `net.createServer` calls your function once for each new connection, and gives it that connection's socket. The socket emits `data` when bytes arrive, as a `Buffer`, Node's type for raw bytes. Its `write()` sends bytes back, and its `end()` says you've sent everything.

This is all that travels. Every line before the body ends with two characters you normally never see, and the first line that holds nothing else is where the headers stop.

![HTTP/1.1 is plain text, and a blank line ends the headers](../images/ch01-bytes.png)

| Request | Status | Content-Type | Body |
| --- | --- | --- | --- |
| `GET /` | 200 OK | `text/plain` | `hello from a raw socket` |
| `GET /time` | 200 OK | `application/json` | `{"now":"<current time, ISO format>"}` |
| Anything else | 404 Not Found | `text/plain` | `no route for <path>`, with the path decoded by `decodeURIComponent` |

Send plain text as `text/plain; charset=utf-8`. Without the charset, Chrome shows `/café` as `/cafÃ©`.

Every response also needs `Content-Length` (the body's size in bytes) and `Connection: close`, which tells the client that this connection won't be reused. A path that won't decode, such as `/%`, gets 400 Bad Request with the body `bad path`. And handle each socket's `error` event. A client can reset the connection, cutting it off without a proper close, at any moment. When nothing listens for an `error` event, Node throws it, and that ends the process. So attach the handler as soon as you have the socket, because a client can reset before it sends a byte.

Don't trust the first line either. A client can send just `hello`, and a browser that opens `https://localhost:3000` sends a TLS handshake, with no path in it. Any answer will do, but the server must survive.

This server cuts corners that `node:http` doesn't. It takes the first `data` event as the whole request. That holds for small requests on your own machine, but TCP may split a request anywhere, which Hard problem 1 handles. It also ignores request bodies, and waits forever for a client that connects and says nothing.

Both files are already in your repo at `labs/ch01-raw-http/`. The code below is the same, so you can read it here. From the repo root, run `cd labs/ch01-raw-http`, then `node --test`: all five tests fail at first, most with `fetch failed`, because the starter closes each connection without answering. Your job is to make them pass.

`server.mjs`, the starter:

```js
import net from 'node:net';

const PORT = Number(process.env.PORT ?? 3000);

const server = net.createServer((socket) => {
  // 5. TODO: a client can reset the connection at any moment. Handle the socket's 'error'
  //    event, or that one client's error crashes the whole server.
  socket.once('data', (chunk) => {
    const request = chunk.toString('utf8');
    console.log(request); // 1. Look at what the client actually sent.

    // 2. TODO: read the method and path from the first line, e.g. "GET /time HTTP/1.1".
    // 3. TODO: choose a status, a content type and a body for "/", "/time" and anything else.
    //    A path that won't decode, such as "/%", gets 400 instead of crashing the server.
    // 4. TODO: write the response: a status line, headers, a blank line, then the body.
    //    Every line ends with "\r\n". Content-Length is the body's size in bytes.
    socket.end();
  });
});

server.listen(PORT, () => console.log(`listening on http://localhost:${PORT}`));
```

`server.test.mjs`, the tests:

```js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

const PORT = 3001;
let server, stderr = ''; // what the server prints to stderr, such as the error that killed it

// True once something accepts connections on the port. It says nothing about the responses.
const accepting = () => new Promise((resolve) => {
  const s = net.connect(PORT, 'localhost', () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});

before(async () => {
  if (await accepting()) throw new Error(`port ${PORT} is taken, so the tests would reach another server: stop it first`);
  server = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', (d) => { stderr += d; });
  for (let i = 0; i < 30; i++) {
    if (await accepting()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start on port ${PORT}\n${stderr}`);
});
after(() => server?.kill());

const rawGet = (path) => rawSend(`GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`);

function rawSend(request) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(PORT, 'localhost', () => socket.write(request));
    const chunks = [];
    socket.on('data', (c) => chunks.push(c));
    socket.on('end', () => resolve(Buffer.concat(chunks)));
    socket.on('error', reject);
    socket.setTimeout(2000, () => reject(new Error('no response within 2s: did you end the socket?')));
  });
}

test('GET / answers 200 with a plain-text greeting', async () => {
  const res = await fetch(`http://localhost:${PORT}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/plain/);
  assert.equal(await res.text(), 'hello from a raw socket');
});

test('GET /time answers 200 with JSON holding the current time', async () => {
  const res = await fetch(`http://localhost:${PORT}/time`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  const body = await res.json();
  assert.equal(body.now, new Date(body.now).toISOString(), 'now should be an ISO 8601 string, as toISOString() writes it');
  assert.ok(Math.abs(Date.parse(body.now) - Date.now()) < 5000, 'now should be close to the current time');
  await new Promise((r) => setTimeout(r, 20));
  const later = await (await fetch(`http://localhost:${PORT}/time`)).json();
  assert.ok(later.now > body.now, 'read the clock on every request');
});

test('an unknown path answers 404 and names the path', async () => {
  const res = await fetch(`http://localhost:${PORT}/nope`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type') ?? '', /^text\/plain/);
  assert.equal(await res.text(), 'no route for /nope');
  for (const [method, path, decoded] of [['GET', '/times', '/times'], ['GET', '/a%2Fb', '/a/b'], ['POST', '/', '/'], ['DELETE', '/time', '/time']]) {
    const other = await fetch(`http://localhost:${PORT}${path}`, { method });
    assert.equal(other.status, 404, `${method} ${path} is not in the table, so it gets 404`);
    assert.equal(await other.text(), `no route for ${decoded}`);
  }
});

test('the raw response has a status line, and Content-Length counts bytes', async () => {
  for (const [path, status, expected] of [
    ['/', '200 OK', /^hello from a raw socket$/],
    ['/time', '200 OK', /^{"now":"[^"]+"}$/],
    ['/caf%C3%A9', '404 Not Found', /^no route for \/café$/], // decode the path before echoing it
    ['/%', '400 Bad Request', /^bad path$/],
  ]) {
    const raw = await rawGet(path);
    const split = raw.indexOf('\r\n\r\n');
    assert.ok(split > 0, 'headers must end with a blank line (\\r\\n\\r\\n)');
    const [statusLine, ...headers] = raw.subarray(0, split).toString('utf8').split('\r\n');
    const body = raw.subarray(split + 4);
    assert.equal(statusLine, `HTTP/1.1 ${status}`, `the status line for ${path}`);
    assert.match(body.toString('utf8'), expected);
    const length = Number(/^content-length:\s*(\d+)$/im.exec(headers.join('\n'))?.[1]);
    assert.equal(length, body.length, `${path}: Content-Length must equal the body size in bytes`);
    assert.match(headers.join('\n'), /^connection: close$/im, 'say Connection: close, because you close the socket');
  }
});

test('one bad client cannot crash the server', async () => {
  const raw = (await rawGet('/%')).toString('utf8');
  assert.match(raw, /^HTTP\/1\.1 400 /, 'a path that will not decode gets 400');
  for (const odd of ['hello', 'GET // HTTP/1.1']) {
    await rawSend(`${odd}\r\n\r\n`).catch(() => {}); // any answer will do
    assert.ok(await accepting(), `the server died on the request line "${odd}"\n${stderr}`);
  }
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => {
      const s = net.connect(PORT, 'localhost', () => {
        if (i % 2) s.write('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'); // every other client sends nothing first
        // Hang up abruptly, at once or up to 3 ms later, as a crashed browser tab or a flaky network does.
        setTimeout(() => { s.resetAndDestroy(); resolve(); }, i % 4);
      });
      s.on('error', resolve);
    });
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(await accepting(), `the server died: handle the socket error event\n${stderr}`);
  assert.equal((await fetch(`http://localhost:${PORT}/`)).status, 200);
});
```

When all five pass, run `node server.mjs`, open `http://localhost:3000/time` in a browser and read the raw request your server printed. Then run `curl http://localhost:3000/time` and read that request too. Note which headers the browser sent that curl didn't. Press Ctrl-C to stop the server.

If your server stops with `EADDRINUSE`, another program already has port 3000, such as a frontend dev server. Stop that one, or give yours another port with `PORT=3005 node server.mjs`.

<details><summary>Hint 1: reading the request</summary>

The first line of the request holds three parts separated by spaces: the method, the path and the version. Split the request on `\r\n`, take the first line, then split it on spaces.

</details>

<details><summary>Hint 2: the Content-Length test still fails</summary>

`body.length` counts UTF-16 code units, not bytes. The character é is one code unit but two bytes in UTF-8. Node's `Buffer` has a function that counts bytes.

</details>

## Break it

Copy your working server with `cp server.mjs broken.mjs`. Make each change in the copy, run it with `node broken.mjs`, and request it with `curl -s -S http://localhost:3000/`. Write down what curl prints and why. Delete the copy when you're done.

1. **Lie about the length.** Add 10 to `Content-Length`. curl prints `curl: (18) transfer closed with 10 bytes remaining to read`, or `curl: (18) end of response with 10 bytes missing` from curl 8.9 on. The client trusts the header to know when the body ends, so a wrong length means a truncated or hanging response.
2. **Be slow.** Wrap the response, its `socket.end` included, in `setTimeout(..., 2000)`, then rerun the Part A timing command against `http://localhost:3000/`. The "first byte" line grows by 2 seconds, and "total" with it, while "dns" and "connect" stay the same. That's server time, the same thing DevTools calls "Waiting for server response". On `http://`, "tls" prints 0, because there's no handshake.
3. **Crash.** Throw an error inside the handler for one path, then request it. curl prints `curl: (52) Empty reply from server`. Request any path again and you get `curl: (7) Failed to connect`, because the whole process died. One bad request took the server down for everyone. Real servers catch errors per request and run under a supervisor that restarts them, which is what Chapter 3 and Chapter 13 add.

## Check

Answer each question in your own words before opening its answer.

**1. Which of the nine stages happen once per connection, and which happen on every request?**

<details><summary>Answer</summary>

DNS, TCP and TLS (stages 2 to 4) happen once per connection, and DNS is often cached across connections too. Stages 1 and 5 to 9 happen on every request. Reusing a connection skips the round trips of stages 3 and 4.

</details>

**2. curl reports dns 0.020s, connect 0.090s, tls 0.200s and first byte 0.450s. How long did the TCP handshake, the TLS handshake and the server part take?**

<details><summary>Answer</summary>

TCP took 0.070s (0.090 − 0.020) and TLS took 0.110s (0.200 − 0.090). The server part plus one round trip took 0.250s (0.450 − 0.200). The TCP handshake suggests a round trip of about 70 ms, so the server itself spent about 180 ms.

</details>

**3. A server is 100 ms away, round trip. With a full TLS 1.3 handshake, what's the time to first byte on a new connection, ignoring DNS and server time? And on a reused connection?**

<details><summary>Answer</summary>

A new connection needs 300 ms: one round trip each for TCP, TLS and the request itself. A reused connection needs 100 ms, only the request's own round trip. A returning client can save one more round trip with TLS 1.3's 0-RTT (zero round trip) resumption. It encrypts the request with a key from the earlier connection, and sends it along with its first TLS message.

</details>

**4. Why must Content-Length count bytes rather than characters, and what happens when it's wrong?**

<details><summary>Answer</summary>

TCP carries bytes, and the client reads exactly Content-Length bytes to find where the body ends. A character such as é takes two bytes in UTF-8. Too small a length cuts the body off. Too large a length leaves the client waiting for bytes that never come, or failing when the connection closes.

</details>

**5. When your server crashed, what would a user of a frontend calling it see? What prevents this in production?**

<details><summary>Answer</summary>

`fetch()` rejects with a network error ("Failed to fetch") instead of returning an HTTP status, so error handling written for a 500 never runs. Every later request fails too, until the process restarts. Production prevents this in three ways: per-request error handling that returns a 500, a supervisor that restarts crashed processes, and several instances (identical running copies) behind a load balancer.

</details>

## Hard problems

Harder than the lab, and where the depth comes from. Do at least one this week, and come back for the rest. Number 4 is the shortest.

**1. Keep-alive, the framing problem.** Make your raw server keep connections open and serve many requests on one socket. It must handle one request split across several `data` events, and two requests arriving in a single `data` event. Done when curl fetching two URLs in one command reports 0 new connections for the second (add `%{num_connects}` to `-w`), and a test that writes two requests in one `socket.write` gets two correct responses in order. Marking where one message ends and the next begins is called framing. Every protocol built on TCP has to do it, because TCP delivers a stream of bytes, not messages.

**2. Request bodies.** Add `POST /echo`, which returns the body it received. Use `Content-Length` to find the end of the body, even when it arrives in many chunks. Answer 411 Length Required when the header is missing, 400 when it's invalid, and 413 for bodies over 1 MB, without reading the rest. Done when a 5 MB upload with `curl --data-binary @file` gets 413 before it finishes, and a request without `Content-Length` gets 411. A body sent in many small writes must come back intact.

**3. Estimate, then measure.** A page makes 30 API calls to one origin over HTTP/1.1, with 6 connections, and none is warm, meaning already open. The round trip is 120 ms, each call spends 40 ms in the server, and TLS 1.3 is in use. Estimate the time until all 30 finish. Then estimate it for HTTP/2 on one connection. Finally, check the HTTP/1.1 case without TLS, which saves one round trip per connection. Localhost has almost no round trip, so build one: a small TCP proxy, a program that sits between client and server and passes bytes both ways. It holds every chunk for 60 ms in each direction, and holds a new connection's first chunk for one extra round trip, standing in for the TCP handshake. Put it in front of your keep-alive server from problem 1, delay each response by 40 ms, and send the 30 calls over at most 6 connections. Done when your measurement is within 10% of your estimate without TLS, and you can explain the difference.

<details><summary>Answer</summary>

HTTP/1.1 needs 240 ms of setup (TCP and TLS, one round trip each), then 5 rounds of 6 calls at 160 ms each: about 1,040 ms. HTTP/2 needs the same 240 ms of setup, then one round of 160 ms with all 30 calls in flight: about 400 ms. Both ignore bandwidth and TCP slow start (Chapter 2). Without TLS, the HTTP/1.1 case drops to 120 + 5 × 160 = 920 ms, which is what your proxy should show.

</details>

**4. The tail at scale.** A request fans out: the server that receives it calls 100 others in parallel and waits for all of them. Each server answers in 10 ms 99% of the time and in 1 second 1% of the time. What fraction of user requests take at least 1 second? Then read *The Tail at Scale* and explain two techniques Google uses to fix this.

<details><summary>Answer</summary>

A request stays fast only if all 100 servers are fast: 0.99^100 ≈ 0.37. So about 63% of requests take at least 1 second, although each server is slow only 1% of the time. The paper describes hedged requests (send a second copy after a short delay and use whichever answers first) and tied requests (send to two servers that cancel each other once one starts).

</details>

## Write-up

Add one page to `notes/ch01.md` covering three things:

- What happens between `fetch('/api/notes')` and the response, explained to a frontend engineer who has never thought about it, using your own measured numbers
- One thing that surprised you
- One question you still have. Post it as a comment on this tab and send it to Claude.

## At work

This is the first entry in your L6 work log, and it takes about two hours.

1. Pick one API request your product's UI makes, from the Network tab.
2. Find what receives it in the backend: the service, then the handler function. Your team's request tracing (a record of every service one request passed through, which Chapter 11 builds) and code search tools will get you there.
3. List every service and datastore (a database, a cache or file storage) that handler calls, in order.
4. Ask a backend teammate to check your list over 30 minutes. That conversation also starts the relationship you'll lean on from Chapter 3 onward.
5. Log it in `notes/work-log.md` in general terms, as if the repo were public: the kind of work and your reviewer's role, such as "traced one UI request to its datastores; checked by a backend teammate". Keep the request, the handler and the hops in your own notes at work.
