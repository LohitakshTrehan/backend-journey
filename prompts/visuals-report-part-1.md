# Part I (Chapters 1 to 5): where a picture would help

Read completely on 2026-12-25: the part page and Chapters 1 to 5 in `book/part-1-behind-the-api/`, both existing pictures, and the lab files in `labs/ch01-raw-http/`, `labs/ch02-timed-get/`, `notes-app/`, `starters/ch04/` and `starters/ch05/`.

How to read this report:

- File names are short: `01` is `book/part-1-behind-the-api/01-following-one-request.md`, and so on. "L18" is line 18 of that file.
- Ranks: 3 = I would have stalled without it, 2 = clearly faster with it, 1 = nice to have.
- Sizes: S = a static shape, M = a stepper with a few states, L = a simulation with real logic.
- I ran the arithmetic below (slow start, percentiles, Diffie-Hellman, plan averages) in Node. I checked the handshake orders against RFC 9293 (Figure 6), RFC 8446 (Figure 1) and RFC 9000 (section 7), and the timer names against curl's man page and Chrome's DevTools docs.
- I did **not** run Postgres, because that writes outside this report. Two Chapter 4 visuals need values measured first, and they say so.

Overall: Chapters 1 and 3 read easily. Chapters 2, 4 and 5 carry the part's hard ideas and have no picture today. Five candidates earn a 3: two in Chapter 2, two in Chapter 4, one in Chapter 5.

---

## Chapter 1 · Following one request

**Existing picture** (`ch01-request-journey.png`, "A new connection costs two round trips before the request is sent"). Nine boxes in two rows. The stages, numbers and "1 round trip" labels match the text (L11 to L23). Nothing overlaps, and no text is cut off. Two weaknesses, both small:

- **The answer seems to come out of the database.** The only arrow into "9 · Response" comes from "8 · Services, DB". The text says "The handler returns a status code, headers and a body" (L23), so the response leaves stage 7 and travels back through the edge.
- **No arrow returns to the browser,** although the chapter is about a round trip.
- A fix in place: make 7 to 8 a two-way arrow, as Chapter 3's picture does for Handler and Store, and draw 9 as a return line from stage 7 to the browser. Keep the widget id and text ids.

This chapter reads easily. Nothing here earns a 3.

### 1.1 One bar, three sets of names: the stages, curl's timers, DevTools' labels. Rank 2, static, S

- **Where:** heading "Part A: time a real request". Passage: "Each number counts from the start of the request, so none is smaller than" (L91), and "Last, open Chrome DevTools on any site, click the page's own request" (L101).
- **Why words struggle:** three tools name the same stretch of time differently. curl prints running totals, DevTools prints separate lengths, and one DevTools bar contains another.
- **What a reader gets wrong:** reading curl's `tls` as the length of the TLS handshake, or adding DevTools' "Initial connection" and "SSL" together, which counts TLS twice.
- **What it shows:** one horizontal bar cut into DNS, TCP, TLS, "server time plus one round trip", and download.
  - Above it, curl's five timers as ruler marks, all measured from the same zero: `dns`, `connect`, `tls`, `first byte`, `total`. Each is a line from zero to its mark, so "counts from the start" is visible.
  - Below it, DevTools' labels as brackets: "DNS Lookup" over DNS, "Initial connection" over TCP **and** TLS, "SSL" inside it over TLS only, "Waiting for server response" over the server part.
  - No milliseconds. Label it "not to scale".
- **Facts:** 01 L88 (timer names), L93 to L95 (subtractions), L101 (DevTools labels and what each covers). curl man page, `-w`: `time_namelookup`, `time_connect`, `time_appconnect`, `time_starttransfer` and `time_total` each count "from the start". Chrome's network reference: "Initial connection. The browser is establishing a connection, including TCP handshakes or retries and negotiating an SSL."
- **Goes:** right after the sentence that ends "so the TCP handshake is the difference." (L101; split the paragraph there). Sentence beside it: "Find the TCP handshake in both rows: in curl it's a subtraction, in DevTools it's the part of "Initial connection" that "SSL" doesn't cover."
- **Makes redundant:** ""Initial connection" covers TCP and TLS together, and "SSL" is the TLS part of it" could shrink. Keep the three subtraction bullets.
- **Spoilers:** Check question 2 gives 0.020, 0.090, 0.200 and 0.450 seconds and asks for the subtractions. Use no numbers, and that answer stays hidden.

### 1.2 Average against p50 and p99, with a knob. Rank 2, interactive, M

- **Where:** heading "Where the time goes". Passage: "One request's time also says little on its own, because the same request takes" (L40).
- **Why words struggle:** it's a trade-off with a knob: how many slow requests it takes to move each number. The text gives one setting of it.
- **What a reader gets wrong:** thinking p99 is a kind of average that rises smoothly. It jumps.
- **What it shows:** 1,000 requests sorted fastest to slowest along the x axis, with time up the y axis: a flat line at 50 ms, then a step up to 2 s. Three markers: the average as a dashed horizontal line that no request touches, p50 and p99 as vertical lines at requests 500 and 990.
  - **Control:** one slider, "slow requests out of 1,000", 0 to 50, default 20.
  - **First frame:** the chapter's own example: average 89 ms, p50 50 ms, p99 2 s.
  - **What to discover:** at 10 slow requests the average is 69.5 ms and p99 is 50 ms. At 11 the average is 71.45 ms and p99 is 2 s.
- **Logic:** `average = ((1000 - k) * 50 + k * 2000) / 1000`; a percentile is the value at rank `ceil(p * 1000)` of the sorted list. Values I computed: k=0 gives 50, 50, 50; k=1 gives 51.95, 50, 50; k=10 gives 69.5, 50, 50; k=11 gives 71.45, 50, 2000; k=20 gives 89, 50, 2000; k=50 gives 147.5, 50, 2000.
- **Facts:** 01 L40 (980 at 50 ms, 20 at 2 s, average 89 ms, p50 50 ms, p99 2 s).
- **Goes:** right after the sentence that ends "The p50 is 50 ms, and the p99, 2 seconds, shows the problem." (L40; split the paragraph). Sentence beside it: "Drag the slider down to 10, then up to 11, and watch which number moves."
- **Makes redundant:** nothing. The example's numbers are the first frame.
- **Spoilers:** Hard problem 4 (The tail at scale) asks what share of requests is slow when one request calls 100 servers. Leave fan-out out completely.

### 1.3 A request and a response as the bytes they are. Rank 2, static, S

- **Where:** heading "Part B: an HTTP server on a raw TCP socket". Passage: "Frameworks hide the fact that HTTP/1.1 is just text sent over TCP." (L105).
- **Why words struggle:** it's a layout. This reader has only seen headers as DevTools draws them, in a parsed table, and must now write the raw form, invisible characters included.
- **What a reader gets wrong:** forgetting that the blank line is itself `\r\n`, so the headers end with `\r\n\r\n`, or putting a line end after the body.
- **What it shows:** two monospaced blocks with every `\r\n` drawn as a visible mark.
  - Left, the request exactly as the test sends it: `GET /time HTTP/1.1`, `Host: localhost`, blank line. Label its three parts: method, path, version.
  - Right, a response for something the lab doesn't ask for, for example a 200 with `Content-Type: text/plain`, `Content-Length: 2` and body `ok`. Label: status line, headers, blank line, body. A bracket over the body's two bytes says "Content-Length counts these".
- **Facts:** 01 L19 and L23 (parts of a request and a response), L141 (each line ends `\r\n`), L178 (the test's exact request), L231 (headers end with `\r\n\r\n`). RFC 9112, section 2.1.
- **Goes:** right after the sentence that ends "and its `end()` says you've sent everything." (L105). Sentence beside it: "Every line ends with two characters you normally never see, and the blank line is where the headers stop."
- **Makes redundant:** nothing.
- **Spoilers:** the response must not be one from the lab's table. Keep the body ASCII: Hint 2 and Check question 4 are about `é` taking two bytes.

### 1.4 The latency table as a chart. Rank 1, chart, S

- **Where:** "Where the time goes". Passage: "Network round trips dominate: one California–Europe round trip costs as much as over a million" (L27).
- **What it would show:** the six rows of L31 to L36 on a log scale. Honest verdict: the "If 1 ns were 1 second" column already does this better, because a log scale hides the very gap the paragraph is about. I would not build it.

---

## Chapter 2 · Networking for people who know the Network tab

**Existing picture:** none. This is the part's densest chapter per page, and nearly all of it is messages over time. It needs the most.

### 2.1 One lost packet, three protocols. Rank 3, interactive, M

- **Where:** heading "HTTP/1.1, HTTP/2 and HTTP/3". Passage: "A stream is one request and its response, kept apart from the others" (L54). It also unpacks the table row "A lost packet stalls" (L51) and the "Head-of-line blocking" bullet (L28).
- **Why words struggle:** the idea is spread over three places two sections apart, and has three moving parts: arrival order, which connection, which stream.
- **What a reader has to rebuild:** the difference between "arrived" and "handed to the program". Packets that arrived still wait. They also must see that HTTP/2's streams don't help, because TCP under them knows nothing about streams.
- **What it shows:** three requests, A, B and C, whose responses are three packets each: A1 to C3. Every packet carries its letter, so nothing depends on color.
  - **HTTP/1.1 lane:** three connections, one response on each.
  - **HTTP/2 lane:** one connection: A1 B1 C1 A2 B2 C2 A3 B3 C3.
  - **HTTP/3 lane:** the same order in one QUIC connection, drawn as three independent streams.
  - Each packet is in one of four states, told by shape and label: delivered, lost, arrived but waiting, resent.
  - **Controls:** tap any packet to lose it (the same one in all three lanes), a Step button (send, loss, later packets arrive, the resend arrives, everything is delivered), and Reset.
  - **First frame:** B1 is lost and the later packets have arrived. HTTP/1.1: B2 and B3 wait. HTTP/2: C1, A2, B2, C2, A3, B3 and C3 wait. HTTP/3: B2 and B3 wait. A count beside each lane says 2, 7 and 2.
- **Logic:** one function returns which later packets wait: same connection (HTTP/1.1), all later packets (HTTP/2), or same stream (HTTP/3). Check: losing C3 makes 0, 0 and 0 wait; losing A1 makes 2, 8 and 2 wait; losing A2 makes 1, 5 and 1 wait.
- **Keep it honest:** label it "simplified: one piece of one response in each packet". HTTP/1.1 and HTTP/3 look equally good here, so mark each HTTP/1.1 connection with its own setup, and keep "about 6 connections" (L49) in view.
- **Facts:** 02 L28, L48 to L52, L54. RFC 9114, section 1.1 (HTTP/2 over TCP: a lost or reordered packet makes all active transactions stall). RFC 9000, section 2.2 (order kept within a stream only).
- **Goes:** right after the sentence that ends "and it merges the TLS handshake into its own, which saves a round trip." (L54; split the paragraph, so the sentence on domain sharding starts a new one). Sentence beside it: "Tap a packet to lose it, and count what waits in each row."
- **Makes redundant:** nothing essential. L28's last sentence and L51 stay as the text version.
- **Spoilers:** Check question 3 asks why HTTP/2 can do **worse** than HTTP/1.1 on a lossy mobile network, and what fixes it. Table row L51 already states what stalls, so the picture gives nothing new, as long as no label or caption compares the lanes as better or worse, or mentions mobile or lossy networks. Hard problem 3 of Chapter 1 (30 calls, 6 connections) is about time: show no milliseconds.

### 2.2 The connection ladder: TCP, TLS 1.3, request. Rank 3, interactive, M

- **Where:** "HTTP/1.1, HTTP/2 and HTTP/3", the table's last row, "Setup on a new connection" (L52), which adds up three claims: "**The handshake** costs one round trip before any data moves." (L26), "and the whole handshake takes one round trip" (L40), and QUIC's merged handshake (L54).
- **Why words struggle:** it's a process between two sides over time, and the reader must count crossings.
- **What a reader gets wrong:** counting messages instead of round trips (TCP's handshake has three messages and costs one), or thinking that the client's last message costs a trip of its own. It travels with the next thing the client sends.
- **What it shows:** two vertical lines, client and server, with time running down. Slanted arrows carry each message, and a bracket at the side counts round trips.
  - **New connection, TLS 1.3 (first frame, fully drawn):**
    1. SYN, to the server.
    2. SYN-ACK, back. Round trip 1 done.
    3. ACK, with TLS's first message right behind it: the client's public value and the site's name (SNI).
    4. The server's reply: its public value, then, encrypted, its certificate, its signature and "finished". Round trip 2 done.
    5. The client's "finished", with the HTTP request right behind it.
    6. The first byte of the response. Round trip 3 done.
  - **HTTP/3:** one combined handshake (round trip 1), then the request and first byte (round trip 2).
  - **Reused connection:** only the request and first byte (round trip 1).
  - **Controls:** three buttons for those cases, a Step button that highlights one arrow and says in one line what it carries, and a round trip slider (10 to 200 ms, default 150, Chapter 1's California to Europe figure) that shows "first byte after N x RTT".
  - Leave server time and DNS out of the sum, and say so: a DNS lookup goes to a different machine, so its round trip isn't this one.
- **Logic:** trips before the first byte: 3, 2 and 1. At 150 ms: 450, 300 and 150 ms.
- **Facts:** 02 L26, L36, L40, L52, L54. 01 L17 ("The client can send data right behind its ACK") and L18. RFC 9293 section 3.5, Figure 6. RFC 8446 section 2, Figure 1: ClientHello with key_share, then ServerHello with key_share, {EncryptedExtensions}, {Certificate}, {CertificateVerify}, {Finished}, then the client's {Finished} and application data. RFC 9000 section 7.
- **Goes:** right after the table whose last row starts "| Setup on a new connection |" (L52), before "A stream is one request". Sentence beside it: "The last row counts these trips: step through a new connection, then switch to HTTP/3 and to a reused one, and see which arrows disappear."
- **Makes redundant:** "and it merges the TLS handshake into its own, which saves a round trip" could shrink, but it's short.
- **Overlap:** Chapter 1's picture says "1 round trip" on its TCP and TLS boxes but doesn't show why. This is the why.
- **Spoilers:** Chapter 1's Check question 3 (100 ms away: 300 ms new, 100 ms reused) comes earlier, so the reader has answered it. Don't use 100 ms as the default. The question's 0-RTT part stays out.

### 2.3 Agreeing on a key in the open, then proving who you are. Rank 2, interactive, M

- **Where:** heading "TLS: privacy and proof of identity". Passage: "In TLS 1.3 the two sides agree on keys first, so even the certificate" (L40), with the paragraph before it, "The certificate's public key comes with a private key that only the server" (L38).
- **Why words struggle:** four keys and two jobs in two paragraphs. "Both get the same key" from values an eavesdropper also saw sounds impossible in words.
- **What a reader gets wrong:** believing the certificate's public key encrypts the traffic, which is how many explain "https". In TLS 1.3 that key pair only signs.
- **What it shows:** three columns: client, the wire ("what anyone on the path can see"), server.
  1. Each side picks a secret. The wire shows nothing.
  2. Each sends a public value made from it. The wire shows both.
  3. Each combines its own secret with the other's value. Both columns show the same number. The wire still shows only the two public values.
  4. Everything after this is locked with that key. The server sends its certificate and a signature. The wire shows locked boxes.
  5. The client checks the signature with the certificate's public key: "only the holder of the private key could have signed".
  - **Controls:** Step, and two small sliders for the two secrets, so the reader sees that both sides agree whatever they pick.
  - **First frame:** step 3 with toy numbers, which carries the surprise alone.
- **Logic:** textbook Diffie-Hellman: prime 23, base 5, `value = 5^secret mod 23`, `key = other^secret mod 23`. Secrets 6 and 15 give 8 and 19, and both sides get 2. Label it "toy numbers: with real ones, nobody can work back from a public value to its secret". Test all pairs of secrets from 1 to 22.
- **Facts:** 02 L38 and L40. RFC 8446 sections 2, 4.2.8 (key share) and 4.4.3 (Certificate Verify "is used to provide explicit proof that an endpoint possesses the private key corresponding to its certificate").
- **Goes:** right after the sentence that ends "Someone who saw both values can't work it out." (L40; split the paragraph, so the 0-RTT sentences start a new one). Sentence beside it: "Move either secret: the two sides always end with the same key, and the middle column never shows it."
- **Makes redundant:** nothing. The words become the picture's labels.
- **Spoilers:** none. Check question 4 is about the certificate's three checks: leave those to the text.

### 2.4 Slow start, burst by burst. Rank 2, interactive, M

- **Where:** heading "TCP: a reliable stream over an unreliable network". Passage: "The sender doesn't know how much the path can carry, so it starts low" (L27, after "**Slow start.**").
- **Why words struggle:** a doubling process with a knob (the response's size), and a count that moves in steps.
- **What a reader gets wrong:** forgetting that the bursts add up: after two round trips it's 14 + 28 = 42 KB, not 28.
- **What it shows:** one row per round trip. The bar in row 1 is 14 KB, row 2 is 28, row 3 is 56. The response fills them in order. Beside it, a "warm connection" lane sends it in one row.
  - **Control:** a slider for response size, 5 to 200 KB, default 40.
  - **First frame:** the chapter's 40 KB: a full 14 KB row and 26 KB of the second. "2 round trips; warm: 1".
- **Logic:** window 14, doubling; count rows until the sum reaches the size. Computed: 14 gives 1, 15 gives 2, 40 gives 2, 42 gives 2, 43 gives 3, 98 gives 3, 99 gives 4, 200 gives 4.
- **Facts:** 02 L27. RFC 6928 (an initial window of up to 10 segments, 14,600 bytes). The warm lane assumes a window that has already grown past the response: say so in the label, since the chapter adds that a quiet spell can undo it.
- **Goes:** right after the sentence that ends "So a 40 KB response takes two round trips on a new connection: 14 KB, then the rest." (L27). It's inside a list item, so either embed it after the list with the lead-in "Slow start, drawn:", or split the item. Sentence beside it: "Drag the size past 42 KB and see the third round trip appear."
- **Makes redundant:** nothing.
- **Spoilers:** Hard problem 4 asks about 12.5 MB in flight and a 2 MB download (about 8 round trips). Cap the slider at 200 KB, and show no bandwidth or milliseconds. Check question 2's answer is already in this bullet.

### 2.5 Who asks whom: a DNS lookup. Rank 2, interactive, S to M

- **Where:** heading "Addresses, ports and DNS". Passage: "When no cache has the answer, your resolver works through the name from right to" (L18).
- **Why words struggle:** five machines and a chain of referrals, where three replies are "ask someone else" and only the last is an answer.
- **What a reader gets wrong:** thinking that the root passes the question on to `.com`. The resolver comes back and asks each server itself.
- **What it shows:** your machine and your resolver on the left; root, `.com`'s servers and `example.com`'s own (authoritative) server stacked on the right.
  1. Your machine asks the resolver for `api.example.com`.
  2. Resolver to root; reply: which servers handle `.com`.
  3. Resolver to `.com`; reply: which servers handle `example.com`.
  4. Resolver to the authoritative server; reply: the A record, `203.0.113.7`, with its TTL.
  5. The resolver answers, and the resolver and your machine both cache it for the TTL.
  - **Controls:** Step, and a choice "what's cached: nothing, the resolver has it, your machine has it", which removes arrows.
  - **First frame:** all arrows numbered, nothing cached.
- **Facts:** 02 L13 (the example record), L18 and L20. RFC 1034 section 5.3.3 (the resolver's algorithm) and section 4.3.1.
- **Goes:** right after the sentence that ends "Each step can cost a round trip, so the answer is worth caching." (L18). Sentence beside it: "The resolver does all the walking: each server only points to the next."
- **Makes redundant:** nothing.
- **Spoilers:** Check question 1 (a record changed 30 minutes ago with a TTL of 3600) is about old copies in caches. Don't show a changed record or a countdown.

### 2.6 The certificate chain. Rank 1, static, S

- **Where:** "TLS: privacy and proof of identity". Passage: "The signatures chain up to a CA in its built-in trusted list." (L34).
- **What it would show:** three cards linked by "signed": the site's certificate (name, expiry, public key), the intermediate CA's, the root in your computer's trusted list. It would help the Break it's "Depth zero is the server's own certificate, the start of the chain" (L289).
- **Verdict:** the numbered list does most of this. Build it only if the TLS section still feels heavy after 2.3. Don't number the three checks on it: Check question 4 asks for them.

**Build order for the chapter:** 2.1 and 2.2 first. 2.3 and 2.4 next, 2.5 if there is room, 2.6 probably not.

---

## Chapter 3 · Your first API server

**Existing picture** (`ch03-request-pipeline.png`, "Every request passes through the same pipeline, and errors have one exit"). Six boxes from request to response, with the error handler, 404 handler and store below. It matches the starter's order (03 L149 to L175). Small issues:

- **"memory, then SQL"** in the Store box almost touches both sides of its box. Shorten it to "memory for now".
- **The "Error handler" box says "answers 400 or 500".** The 400 there is only for malformed JSON. An invalid title is also a 400, but the handler answers that itself (TODO 3, L164). After Break it 3 the error handler answers 413 too. "bad JSON 400, a bug 500" would remove the doubt.
- The log line is written when the response finishes (L156), but the box says only "starts a timer". Fine as it is.

This is the easiest chapter of the part for this reader: middleware, routes and status codes are close to things they know, and the picture carries the shape. Two candidates, neither a 3.

### 3.1 The reply never came: is it safe to send it again? Rank 2, interactive, M

- **Where:** heading "Resources, methods and status codes". Passage: "Retries matter because a network call isn't a function call. It can time out" (L50). Chapter 2 sets it up: "A timeout also can't tell you what happened." (02 L58).
- **Why words struggle:** two different histories on the server look identical from the client, and the result depends on the method as well.
- **What a reader gets wrong:** assuming that a timeout means "it didn't happen", so a retry is always harmless. Or hearing "idempotent" as "returns the same response": the second DELETE gets a 404 and is still idempotent.
- **What it shows:** a client line, a server line, and the server's list of notes on the right.
  - **Choices:** the request (`POST /notes` or `DELETE /notes/:id`), and what the network lost (the request, or the reply).
  - **Steps:** send; the network loses one message; the client times out; the client sends it again; the final list.
  - The client's side is drawn the same in both cases until the retry, with the label "the client sees only this".
  - Ends: POST with the request lost: one note. POST with the reply lost: two notes. DELETE with the request lost: the note is gone, 204. DELETE with the reply lost: the note is gone, and the retry gets 404.
  - **First frame:** POST with the reply lost, at the timeout: the server has one note and the client doesn't know.
- **Facts:** 03 L45 and L48 (the table), L50. 02 L58 (what a timeout can hide). Status codes from `store-memory.mjs` and the starter's TODO 3 and 6 (03 L164 and L167). RFC 9110 section 9.2.2.
- **Goes:** right after the sentence that ends "so a retry may run it twice (Ref: DDIA: chapter 4 page 134)." (L50; split the paragraph before "Chapter 10 makes `POST` safe"). Sentence beside it: "Switch what got lost: the client's side doesn't change, but the server's list does."
- **Makes redundant:** nothing.
- **Spoilers:** Check question 3 asks why POST isn't safe to retry when DELETE is. The table two paragraphs earlier already says "a retry creates a duplicate" and "a second call gets 404, but nothing changes", so nothing new leaks; keep the caption to "what the server did". Don't show idempotency keys: Hard problem 3 builds them, and Chapter 10's picture draws them.

### 3.2 Which functions does this request meet? Rank 2, interactive, M

- **Where:** heading "Errors: clear for clients, detailed for you". Passage: "That's middleware with four parameters, `(err, req, res, next)`, registered last. Normal requests skip" (L62). It also covers "A middleware has two ways out. It can answer, as the 503 does" (L36).
- **Why words struggle:** there are two routes through one line of functions, normal and error, and which one applies changes partway.
- **What a reader gets wrong:** the chapter compares middleware to "a chain of `fetch` interceptors" (L21). Interceptors see the response on its way back. Express middleware doesn't: once something answers, nothing after it runs, and nothing before it runs again. That's why logging has to listen for the response's `finish` event.
- **What it shows:** the app's functions in one vertical list: logging, JSON parser, `/health`, the notes routes, 404 handler, error handler.
  - **Pick a request:** `GET /health`; `POST /notes` with broken JSON; `GET /nope`; `GET /notes` when the store throws.
  - **Step** moves a marker down the list. Each function shows what it does with this request: "calls next()", "no match, skipped", "answers 200", "throws", "skipped: there's an error", "skipped: no error".
  - Ends: 200 from the route; 400 `invalid_json` from the error handler; 404 `not_found` from the 404 handler; 500 `internal` from the error handler.
  - **First frame:** the broken JSON case, finished: the JSON parser throws, everything between is grayed and marked "skipped", and the error handler answers 400.
- **Facts:** 03 L36, L62 and L149 to L175; expected answers from the tests at L219, L257, L310 and L320.
- **Goes:** right after the sentence that ends "When anything before it throws, Express skips the rest of the line and calls it with the error." (L62). Sentence beside it: "Try the broken JSON: see how many functions never run."
- **Alternative:** make the existing picture interactive in place, with the same request buttons, instead of adding a second. That avoids two pictures of one pipeline, and I'd prefer it if the owner likes the pilot's style.
- **Spoilers:** Break it 1 moves the 404 handler and Break it 2 deletes the error handler: offer no reordering and no "remove" control. Break it 3 is the 5 MB body: leave it out. The order is no secret: the starter's TODO list gives it.

### 3.3 Who writes which status code. Rank 1, static, S

- **Where:** "Status codes say whose fault a failure is." (L52). Three boxes: the client (4xx: change the request), the proxy (502, 504), your code (500, 503). Ten codes in one paragraph is a lot, but this reader knows most of them. I would not build it.

---

## Chapter 4 · SQL and relational databases

**Existing picture:** none. The chapter has two real stalls, both in "Indexes".

### 4.1 Reading a query plan, and why it says `rows=0`. Rank 3, interactive, M

- **Where:** heading "Indexes". Passage: "Read it from the inside out: the step marked `->` feeds the one above it." (L78), about the plan at L67 to L76.
- **Why words struggle:** one paragraph explains eight fields of a dense printout above it. The eye jumps back and forth for each. The last fact, that one found row prints as zero, needs three processes in mind.
- **What a reader gets wrong:** reading `rows=0` as "found nothing", reading `cost` as milliseconds, or reading the plan top down.
- **What it shows:** the plan on top, exactly as printed, and a drawing below that lights up with it.
  - **Drawing:** three processes under one Gather. Each process reads about a third of 200,000 rows. One finds the row.
  - **Steps:**
    1. The inner line, `Parallel Seq Scan`: three processes read the table (`loops=3`).
    2. First brackets: the planner's guess, before running. Cost in its own units, and `rows=1`.
    3. Second brackets: what happened. Milliseconds to the first and last row.
    4. `Rows Removed by Filter: 66666`: 199,999 rows thrown away, divided by 3.
    5. `rows=0`: the three found 0, 1 and 0 rows. The average is 0.33, printed as 0.
    6. The outer line, `Gather`: collects from all three, runs once (`loops=1`), and has the row (`rows=1`).
  - **Controls:** Step, or tap a field of the plan to jump to its explanation.
  - **First frame:** step 5, with 0, 1, 0 under the three processes and an arrow to the printed `rows=0`.
- **Logic:** 199,999 / 3 = 66,666.33, printed as 66666; 1 / 3 = 0.33, printed as 0. I checked both.
- **Keep it honest:** Postgres hands out the table to the processes piece by piece, not in fixed thirds, and the plan prints only averages. Label the shares "about a third each, on average", and don't say which process found the row.
- **Facts:** 04 L67 to L78. PostgreSQL 16 docs, "Using EXPLAIN": "the loops value reports the total number of executions of the node, and the actual time and rows values shown are averages per-execution."
- **Goes:** right after the plan's code block that ends "Execution Time: 18.640 ms" (L75), before "Read it from the inside out". Sentence beside it: "Step through it: the row was found, and the plan still prints `rows=0`."
- **Makes redundant:** much of L78 could be cut to its rule of thumb ("When the expected and the actual rows are far apart...") and the warning about `DELETE`. Keep a text version of every field's meaning, since `book/` shows only a still.
- **Spoilers:** none. Step 5 of the lab asks the reader to compare this plan with the `Index Scan` one: show only the first. Check question 3 is about what to do next: don't say "add an index" in it.

### 4.2 Four pages instead of 8,000: a lookup in the lab's own index. Rank 3, interactive, M

- **Where:** heading "Indexes". Passage: "Without an index, finding rows means reading every row, a sequential scan. An index" (L61).
- **Why words struggle:** a spatial structure (levels of pages), a process (one page per level), and a scale (4 against 8,000), all in one paragraph.
- **What a reader gets wrong:** picturing a binary tree with one key per node, because the text says "like binary search". Then "three levels" for 200,000 titles looks wrong. The point is how wide each page is. They may also forget the fourth read, from the index to the table.
- **What it shows:** the index above, the table below.
  - **Index:** one root page, a row of inner pages, a row of leaf pages, each drawn as a wide strip of many sorted keys, with "..." for the pages not drawn. The range that holds `note 123456` is outlined at each level.
  - **Table:** a grid of 8,000 small cells, one per page, so the scale is real. (Draw the grid as one repeating pattern and highlight a single cell on top. 8,000 separate shapes would be slow.)
  - **Steps:** root (1 page read), inner page (2), leaf (3), the table's page (4). A counter shows "pages read: 4 of 8,000".
  - **Control:** Step, and a switch "with the index / without". Without it, the whole grid fills and the counter reads 8,000.
  - **First frame:** the finished lookup: three outlined pages, one lit cell, "4 pages read", and "without the index: 8,000" beside it.
- **Facts:** 04 L61: 200,000 notes, 8,000 pages of 8 KB, three levels, four pages, 17.5 ms and 0.08 ms. The search is the lab's own (L509). DDIA chapter 3, page 79-83, as cited there.
- **Measure first:** the key ranges and page counts per level aren't in the book. Load Step 5's 200,000 rows on Postgres 16, `CREATE EXTENSION pageinspect`, then read `bt_metap('notes_title_idx')` for the root and level and `bt_page_items` for the root, the inner page and the leaf on the path. Confirm the four reads with `EXPLAIN (ANALYZE, BUFFERS)`. Quote what the picture uses in the text too, with its date. Titles sort as text, so `note 123456` sits after `note 12345`, not between numbers. Real pages will show that correctly, invented ones may not.
- **Goes:** right after the sentence that ends "With it, Postgres 16 reads four pages, three of the index and one of the table, instead of all 8,000." (L61; split the paragraph). Sentence beside it: "Step down the tree: each level is one page read, then switch the index off and see what those four pages saved."
- **Makes redundant:** nothing. The times stay in the text.
- **Spoilers:** none. Check question 3's answer (add an index, what it costs, `CONCURRENTLY`) isn't shown.

### 4.3 Where a join's rows come from. Rank 2, interactive, M

- **Where:** heading "Relationships and joins". Passage: "A `JOIN` combines rows from two tables wherever a condition matches. A `LEFT JOIN` keeps" (L32).
- **Why words struggle:** the first join in the book crosses three tables, and the text shows only the result (L43 to L47). The reader has to rebuild the three input tables in their head.
- **What a reader gets wrong:** expecting one row per note. "There's one row per note-tag pair" (L49) is the fact that surprises.
- **What it shows:** three small tables with rows: `notes` (Plan launch, Buy milk), `note_tags` (two links), `tags` (work, urgent). Lines link matching ids. Below, the result.
  - **Switch:** LEFT JOIN or JOIN. With JOIN, the Buy milk row leaves the result.
  - **Step:** match `notes` to `note_tags` (Plan launch appears twice, Buy milk once with nothing), then match `tags` (the names arrive, Buy milk gets NULL).
  - **Fold button**, only in the JOIN position: `GROUP BY n.id` with `array_agg(t.name)` folds the two Plan launch rows into one, with `{work,urgent}`.
  - **First frame:** LEFT JOIN, finished, all lines drawn, three result rows.
- **Facts:** 04 L30 to L49. Use short stand-in ids and say so, because note ids are UUIDs and tag ids are numbers (L134 to L152). `array_agg` without an order gives no promise about the order, so add "in any order".
- **Goes:** right after the result table that ends "| Buy milk | NULL |" (L47). Sentence beside it: "Follow the two lines from Plan launch: that's why it appears twice. Then switch to JOIN and watch Buy milk go."
- **Makes redundant:** "A plain `JOIN` would drop the last row." Keep the table: it's what `book/` readers search for.
- **Spoilers:** three to avoid. Hint 1 reveals that a note without tags folds to `{NULL}` and how to fix it, so the fold button must not show Buy milk (that's why it works only with JOIN). The Write-up asks the learner to sketch the three tables and their keys, so show only the columns the query uses, with no key labels. Check question 1 (why a join table) isn't touched.

### 4.4 The connection pool, and the client nobody gave back. Rank 2, interactive, M

- **Where:** heading "Transactions". Passage: "Opening a Postgres connection costs a TCP handshake, a sign-in and a new server" (L57).
- **Why words struggle:** it's the chapter's longest paragraph, about 250 words. It holds a process (borrow, use, give back), two ways to borrow, a failure rule and a limit.
- **What a reader gets wrong:** thinking a leaked client only wastes a little memory. After the tenth, every request waits, with no error. This reader has no frontend cousin for that.
- **What it shows:** ten slots, each a connection with its own Postgres process, and a queue in front.
  - **Buttons:** "Run `pool.query`" (takes a slot, gives it back at the next step), "Run a transaction" (takes a slot, keeps it for BEGIN, statements and COMMIT, gives it back), "Forget to release" (takes a slot for good), "Fail and release with the error" (the slot closes and becomes empty; the next borrower opens a new connection), and Step and Reset.
  - Counters: idle, lent out, waiting.
  - **First frame:** ten lent out and one query waiting: "10 of 10 lent out: this query waits".
- **Logic:** a list of up to 10 connections and a queue, first in first out; a released slot goes to the first waiter.
- **Facts:** 04 L57 (one process per connection, 10 by default, `pool.query`, `pool.connect`, `client.release`, `client.release(err)`, the next query waits). node-postgres's docs for `max` and `release(err)`.
- **Goes:** right after the sentence that ends "After ten connections that nobody returned, every request hangs." (L57). Sentence beside it: "Press "Forget to release" ten times, then run one more query."
- **Makes redundant:** nothing, but the paragraph would read better split at "If anything fails".
- **Spoilers:** Check question 2 asks why a transaction's statements need one client. Don't show BEGIN on one connection and an INSERT on another. Hint 2's trap (a `pool.query` inside a transaction with a pool of one) stays out too.

### 4.5 Type a tag, see the SQL it makes. Rank 2, interactive, M

- **Where:** heading "Parameters, never string building". Passage: "Never build SQL by joining strings with input. With a tag of" (L82).
- **Why words struggle:** nested quotes in running text. `WHERE name = 'x' OR '1'='1'` has to be parsed by eye, twice.
- **What a reader gets wrong:** which quote closes which.
- **What it shows:** two rows for the same input. Top, "joined into the string": the finished SQL, with the parts the database reads as code and as data marked by an underline and a label, not by color alone. Bottom, "sent as a parameter": the SQL text `WHERE name = $1` in one envelope, the value in another.
  - **Control:** a text field, or buttons if text fields don't work in a widget: `work`, `o'clock`, `x' OR '1'='1`.
  - Outcome line: "matches the tag work", "broken SQL: the string ended after o", "true for every row".
  - **First frame:** `x' OR '1'='1`.
- **Logic:** a small scanner for single-quoted SQL strings, where `''` is an escaped quote. Test it with an empty string, `''`, a trailing quote and no quotes.
- **Facts:** 04 L82. `o'clock` is a tag in the chapter's own test (L302).
- **Goes:** right after the sentence that ends "The quote in the input ended the string early, and the rest ran as SQL." (L82). Sentence beside it: "Try an innocent `o'clock` too: joined strings break on it, a parameter doesn't care."
- **Spoilers:** Check question 4 asks how parameters prevent this. The lesson's next sentences already say it; keep the caption to "what the database reads". Break it 2 runs the attack for real: don't show its result (every tagged note).
- **Beware:** Chapter 7 returns to injection and also needs a picture. Share the look, and don't build it twice.

Considered and dropped: the five statements of "create a note with two tags" with a crash after the third (L53). Words do that well, and Break it 1 lets the reader see it.

---

## Chapter 5 · Shipping it

**Existing picture:** none.

### 5.1 Renaming a column while two versions run. Rank 3, interactive, L

- **Where:** heading "Migrations at deploy time". Passage: "To rename one with no downtime, use **expand and contract**." (L32), the list at L34 to L38, and "Start the copy only when every instance writes to both columns. Otherwise, a" (L40).
- **Why words struggle:** four things change at once: the table's columns, the rows in them, which code version runs, and what each version reads and writes. The five steps are one line each, and the reason for each is an overlap the list doesn't show.
- **What a reader gets wrong:** thinking the steps only order the migrations. The danger is always the pair of versions that overlap. They also have to work out alone why an early copy loses data.
- **What it shows:** on the left, two running instances with their version and what each reads and writes. On the right, a table with two columns, "title" (old) and "new column", and three or four notes.

  | Step | Code that can be running | Reads | Writes | Table |
  | --- | --- | --- | --- | --- |
  | 0 | version 1 | old | old | old column only |
  | 1. Add the new column | version 1 | old | old | new column, empty in every row |
  | 2. Write to both | 1 and 2 overlap, then 2 | old | 1: old only; 2: both | notes saved by 1 have only the old value |
  | 3. Copy | version 2 | old | both | every row has both |
  | 4. Read the new column | 2 and 3 overlap, then 3 | 2: old; 3: new | both | both |
  | 5a. Stop writing the old column | 3 and 4 overlap, then 4 | new | 3: both; 4: new | rows saved by 4 have only the new value |
  | 5b. Drop it | version 4 | new | new | new column only |

  - **Controls:** Step and Back; "Save a note from the old instance" and "Save a note from the new instance", available during an overlap; and a switch, "start the copy too early". With the switch on, the copy runs while version 1 still serves, a note saved by version 1 after it has an empty new column, and at step 4 that note's title is blank in the app.
  - A status line answers one question in every state: "can both running versions work with this table?"
  - **First frame:** step 2 during the overlap: one instance on version 1, one on version 2, one note with only the old value, one with both.
- **Logic:** a state of columns, rows and live versions, and pure functions for save, read, copy and step. Test: with the switch off, no order of saves leaves a note without a title at any step. With it on, a save by version 1 after the copy does. Let the copy overwrite every new value with the old one, not only fill empty rows: during the overlap, version 1 can edit a note that version 2 already wrote to both, and the new column then holds a stale title. Keep that out of the labels, because it's a trap in Hard problem 2.
- **Facts:** 05 L32 to L40, and L46 to L54 for what happens in which order in one deploy.
- **Goes:** right after the sentence that ends "and from step 4 on its title is gone from the app." (L40). Sentence beside it: "Step through it and watch the versions that overlap. Then switch on the early copy, save a note from the old instance, and go on to step 4."
- **Makes redundant:** nothing. The list is the text version.
- **Spoilers:** Hard problem 2 does this rename for real, on `notes.title`, and asks the learner to record each migration and code change. So show no SQL, no code, not its new name `heading`, and nothing about the column's `NOT NULL` rule, which is a trap they should find. Check question 4's answer is the lesson's own list.
- **Settle first:** the first item under "Errors noticed". The list calls step 5 one deploy, and the picture needs 5a and 5b.

### 5.2 What happens between SIGTERM and exit. Rank 2, interactive, M

- **Where:** heading "Graceful shutdown". Passage: "Say `SIGTERM` arrives 200 ms into a request that takes 500 ms." (L22), with the four steps at L17 to L20.
- **Why words struggle:** several clocks run at once: the request, the platform's grace period, the server's own timeout, and connections that stay open after their response.
- **What a reader gets wrong:** thinking `SIGTERM` itself ends the process, or that "stop accepting connections" cuts the open ones.
- **What it shows:** a timeline with a lane for each: the platform, a request in flight, an idle keep-alive connection, a new connection, the database pool, the process.
  - **Three cases:**
    1. **No handler:** `SIGTERM` at 200 ms, the process ends, and the user gets a network error.
    2. **Graceful:** at 200 ms the server stops accepting, and a new connection is refused; the idle connection is closed; at 500 ms the request gets its answer; then the pool closes, and the process exits with code 0.
    3. **Graceful, but a request never finishes:** the server's own timeout ends it 8 seconds after `SIGTERM`, with code 1, before the platform's `SIGKILL` at 10 seconds.
  - **Controls:** the three cases and a time slider, or Step. The axis has a marked break between 500 ms and 8 s.
  - **First frame:** case 2, finished.
- **Facts:** 05 L15 (10 seconds on Cloud Run), L17 to L22, L113 to L121 (the steps, the timeout, exit 1), L404 and L411 (8,000 ms, so it fires before the kill). Cloud Run's container contract: `SIGTERM`, then "a 10 second period before the actual shutdown occurs", then `SIGKILL`.
- **Goes:** right after the sentence that ends "and the process exits well within its 10 seconds." (L22). Sentence beside it: "Compare the first two cases: the same signal, at the same moment, and only one user notices."
- **Makes redundant:** L22's worked example could lose a sentence.
- **Spoilers:** Step 2 of the lab builds this. The starter's comment already lists every step, so show no function names (`closeIdleConnections`, `unref`) and leave out the connection that never sent a request, which the hint explains. Hard problem 1 makes `/ready` answer 503 first: leave it out. Check question 3's answer is in the lesson's own list.

### 5.3 What your deploy command sets in motion. Rank 2, static, M

- **Where:** heading "Step 5: deploy". Passage: "This uses two hosted services, because both have free tiers: Google's Cloud Run runs" (L371), and items 1 to 4 below it.
- **Why words struggle:** about ten new names in one page (Neon, PgBouncer, pooled and direct strings, Secret Manager, service account, Cloud Build, Artifact Registry, Cloud Run, revision, Procfile), and nothing shows how they connect.
- **What a reader gets wrong:** using the pooled string for migrations or the direct one for the app, or not knowing which service failed when the deploy does.
- **What it shows:** your laptop on the left, Google Cloud in one frame, Neon in another, the browser on the right. The arrows carry the lab's item numbers:
  - Item 2: laptop, by the **direct** string, to Postgres at Neon: `npm run migrate`.
  - Item 3: laptop to Secret Manager: the **pooled** string, stored as `notes-db-url`.
  - Item 4: laptop to Cloud Build (your folder), to Artifact Registry (the image), to Cloud Run (at most two instances).
  - Secret Manager to the instance: `DATABASE_URL`, set at start.
  - Instance, by the **pooled** string, to PgBouncer, to Postgres.
  - Item 5: browser to Cloud Run's URL.
  - Apart from the rest: GitHub Actions with its own throwaway Postgres (Step 4), marked "runs the tests; doesn't deploy yet".
- **Facts:** 05 L373 (pooled and direct), L374 to L378, L387 to L398 (services and roles), L399 to L407 (`--source`, `--max 2`, `--set-secrets`), L56 ("a push starts only steps 1 and 2").
- **Goes:** right after the sentence that ends "Any platform that runs Node and offers Postgres works, such as Render, Fly.io or Railway." (L371). Sentence beside it: "Keep this map open while you type the commands: each numbered arrow is one of the items below."
- **Makes redundant:** nothing.
- **Spoilers:** Hard problem 4 connects GitHub to the deploy without keys. Leave that arrow out.
- This is the seed "from a commit to a running server", drawn on the real services. The seven-step list at L48 to L54 reads well as a list.

### 5.4 Three ways to move traffic. Rank 2, interactive, M

- **Where:** heading "The deploy pipeline". Passage: "Step 6 above can happen in three ways. A **rolling** deploy replaces the instances" (L58).
- **Why words struggle:** three processes over time, one sentence each, that differ in two quantities: which instances run, and what share of traffic each version gets.
- **What a reader gets wrong:** mixing up canary and rolling. Both are partial at first. A canary stops at a small share to look at errors before it goes on.
- **What it shows:** a load balancer and two rows of instances, old and new, with a bar for each version's share of traffic.
  - **Pick** rolling, blue-green or canary, then Step.
  - Rolling with four instances: 0, 25, 50, 75, 100% new, counted from the instances.
  - Blue-green: a full second set at 0%, then 100% at once, with the old set kept.
  - Canary: 5%, "do errors rise?", then 100%.
  - **Switch:** "the new version is broken". It shows the share of requests that fail at the current step, which is the new version's share.
  - **First frame:** the three side by side at their second step.
- **Facts:** 05 L58, 5% included. Four instances is an example, not from the text: label it so.
- **Goes:** right after the sentence that ends "so a bad version hurts few users." (L58). Sentence beside it: "Break the new version, then compare how many requests fail at the first step of each."
- **Spoilers:** Hard problem 3 builds a canary with 10% and a rollback script. Use the text's 5% and show no automatic rollback or its 1% limit.

### 5.5 Two health checks, two actions. Rank 1, static, S

- **Where:** heading "Health checks". Passage: "Platforms poll health endpoints, and the two kinds of failure do different things." (L28).
- **What it would show:** two panels. A failed liveness check: the instance is restarted. A failed readiness check: the instance keeps running, and its traffic goes elsewhere until it passes.
- **Verdict:** the paragraph is clear, and Chapter 13 returns to it. Leave out the slow shared database, which is Check question 5 and Hard problem 1. Without it, the picture adds little.

---

## The part page: a small map

**Would it help? A little: rank 1, static, S.** The page is a table and three short paragraphs, and "follows one request from the browser to the database and back" is easier to hold as a line than as a sentence. If the other part pages get a map, this one should too. What it would show, from the chapters' own text:

- **Top row, the request's path:** browser; DNS, TCP and TLS; edge; app server; database. These are Chapter 1's nine stages, grouped.
- **Over it, which chapter covers what:** Chapter 1 spans the whole row ("this chapter names each one"). Chapter 2 covers DNS, TCP, TLS and HTTP. Chapter 3 the app server. Chapter 4 the database. Chapter 5 puts the lot online.
- **Bottom row, what you build:** Chapter 1's raw server and Chapter 2's `timedGet` stand alone in `labs/`. Chapters 3, 4 and 5 grow one app, `notes-app`, with 12, then 22, then 28 tests (03 L95, 04 L242, 05 L80).
- **Goes:** right after the sentence that ends "all deployed publicly.", before the table. Caption: "Chapters 1 and 2 stand alone; from Chapter 3 on, each chapter builds on the last."

---

## Errors noticed

1. **Chapter 5, L32 and L38: step 5 can't be one deploy.** The text says "The table first grows to hold both columns, then shrinks to the new one, with one deploy per step:" and step 5 is "Stop writing the old column, then drop it." In this chapter's own pipeline, migrations run before the new version takes traffic (L50 and L53). So a deploy that both stops writing the column and drops it would drop it while old instances still write to it, and they'd fail with the error the paragraph warns about. It needs two: deploy the code that stops writing, then, when no old instance is left, drop the column. Check question 4's answer repeats the wording ("Expand and contract, one deploy per step. [...] then stop writing the old one and drop it"). Worth fixing before 5.1 is built.
2. **Chapter 4, L61 and L75: two times for one query.** The text says "Finding a note by title took about 17.5 ms without the index", and the plan introduced as "the lab's title lookup without an index" ends "Execution Time: 18.640 ms". They look like two runs. Say so, or use one, since a picture beside them invites the comparison.
3. **Chapter 3, L9: unclear against L36.** L9 says "It leaves early only through the 404 handler, when no route matches, or through the error handler, when anything throws." L36 then says "A middleware has two ways out. It can answer, as the 503 does, and then nothing after it runs." L9 is true of this chapter's `app.mjs`, not in general. "In this app, it leaves early only..." would settle it.
4. **Chapter 3, L21: an analogy that misleads this reader.** "It's like a chain of `fetch` interceptors on the server". Interceptors also see the response on its way back; Express middleware doesn't. One sentence would prevent it, and candidate 3.2 shows it.
5. **Chapter 1's picture:** the response is drawn coming from "Services, DB", and nothing returns to the browser (see Chapter 1 above).

No error found in Chapter 2: the handshake orders, round trip counts, the 14 KB window and the 40 KB example all agree with the RFCs.

---

## Every candidate

| Chapter | Name | Kind | Rank | Size |
| --- | --- | --- | --- | --- |
| 5 | 5.1 Renaming a column while two versions run | interactive | 3 | L |
| 4 | 4.1 Reading a query plan, and why it says `rows=0` | interactive | 3 | M |
| 2 | 2.1 One lost packet, three protocols | interactive | 3 | M |
| 2 | 2.2 The connection ladder: TCP, TLS 1.3, request | interactive | 3 | M |
| 4 | 4.2 Four pages instead of 8,000 (measure first) | interactive | 3 | M |
| 5 | 5.2 Between SIGTERM and exit | interactive | 2 | M |
| 2 | 2.3 Agreeing on a key in the open | interactive | 2 | M |
| 4 | 4.3 Where a join's rows come from | interactive | 2 | M |
| 5 | 5.3 What your deploy command sets in motion | static | 2 | M |
| 4 | 4.4 The connection pool | interactive | 2 | M |
| 3 | 3.1 The reply never came: safe to send again? | interactive | 2 | M |
| 2 | 2.4 Slow start, burst by burst | interactive | 2 | M |
| 5 | 5.4 Three ways to move traffic | interactive | 2 | M |
| 1 | 1.2 Average against p50 and p99 | interactive | 2 | M |
| 4 | 4.5 Type a tag, see the SQL it makes | interactive | 2 | M |
| 1 | 1.1 One bar, three sets of names | static | 2 | S |
| 3 | 3.2 Which functions does this request meet? | interactive | 2 | M |
| 2 | 2.5 Who asks whom: a DNS lookup | interactive | 2 | S to M |
| 1 | 1.3 A request and a response as bytes | static | 2 | S |
| Part page | Map of the part | static | 1 | S |
| 2 | 2.6 The certificate chain | static | 1 | S |
| 5 | 5.5 Two health checks, two actions | static | 1 | S |
| 3 | 3.3 Who writes which status code | static | 1 | S |
| 1 | 1.4 The latency table as a chart | chart | 1 | S |

**Fixes to existing pictures:** Chapter 1 (the return path), Chapter 3 (the tight "memory, then SQL" label, and what the error handler answers).

**For the pilot:** Chapter 2 suits it best. It has no picture today, two rank 3 candidates that need no new measurement, and natural cases for a stepper (2.2), a tap-to-try widget (2.1) and a slider (2.4). Its 2.5 or 2.6 can serve as the static one.
