# Part IV, first half: where a picture would help (Chapters 25 to 32, and the part's page)

Fresh reading review, 2026-12-25. Line numbers are those of `book/part-4-system-design/` that day. "Ref" is `refsol/solutions/`, for checking only. My check scripts are in `find/part-4a/` (`q.mjs`, `rl.mjs`, `tb.mjs`, `sc.mjs`, `qh.mjs`, `px.cjs`).

## Table

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 25.1 | "Why nobody runs at 100%" | Interactive | Random arrivals queue at 70% busy; evenly spaced ones don't | Ch 25 line 140; simulated, 200,000 requests | 3 | M |
| 25.2 | "Little's law: in flight" | Interactive | 2,000 bars a second; a vertical line crosses 50 of them | Ch 25 line 130 | 2 | S |
| 25.3 | "Top-down gives the load: 7,600" | Interactive | From users to servers and storage; double one input, see what moves | `estimates/notes-app.md`; Ref `estimate.mjs` | 2 | M |
| 26.1 | "The dual write problem" | Interactive | Kill it anywhere: lost, false or repeated events, by order of writes | Ch 26 lines 48 to 54; `relay.mjs` | 3 | M |
| 26.2 | "Events can also arrive out of order" | Interactive | Deliver 1, 2, 3 in any order, twice; history and tags stay right | `history/store.mjs`; Ref the same | 3 | M |
| 26.3 | "A Kafka consumer records an offset" | Static | One event fails: Redis carries on past it, Kafka's partition waits | `bus-redis.mjs`, `bus-kafka.mjs` | 2 | S |
| 26.4 | "The slot's guarantee is also its danger" | Interactive | What Postgres keeps for a stopped relay, an idle one, a heartbeat | Ch 26 lines 137 to 142; `relay-cdc.mjs` | 3 | M |
| 27.1 | "Six ways to count" | Interactive, in the existing picture | A second burst, sooner or later: how many four algorithms let through | Ref `rate-limit.mjs`; ch27 tests | 3 | M |
| 27.2 | "Token bucket. Give each client" | Interactive | Two stored numbers, and the refill worked out only when asked | `TOKEN_BUCKET` in Ref `rate-limit.mjs` | 3 | M |
| 27.3 | "Behind a proxy, `req.ip` lies" | Interactive | Who wrote each address in `X-Forwarded-For`, and which one Express takes | Ch 27 line 148; `proxy-addr`, run | 2 | S |
| 28.1 | "What a spike does to a server" | Interactive | Latency climbing all through a spike, with and without a limit | Ch 28 lines 21 and 66 | 3 | M |
| 28.2 | "At most `limit` requests run at once" | Interactive | 16 slots, a line at 12, two queues, and who gets a freed slot | Ref `concurrency-limit.mjs` | 3 | L |
| 28.3 | "The load balancer must agree" | Interactive | One refused list takes every copy out, so a save gets 502 | Ch 28 lines 78 to 85; the two nginx files | 2 | M |
| 28.4 | "Three ways to scale" | Static | When new copies start serving, against the spike's shape | Ch 28 lines 118, 124 and 130; `spike.js` | 2 | S |
| 29.1 | "Snowflake IDs" | Interactive, in the existing picture | Three fields becoming one number; a later time always wins | `snowflake.go`; decoded and run | 2 | M |
| 29.2 | "Losing the lease is the subtle part" | Interactive | A freeze of 0 to 14 s against an 8 s deadline and 10 s key | `lease.go`, `cmd/idgen/main.go` | 3 | M |
| 29.3 | "Clocks that step back" | Interactive | Step the clock back 1 to 30 ms: wait, or errors and then a wait | Ref `snowflake.go`, `Next` | 2 | M |
| 29.4 | "5. High-level design" | Static | The shortener's boxes: redirect path, write path, click events | Ch 29 lines 114 to 138 | 2 | S |
| 30.1 | "Three ways to build a timeline" | Interactive, in the existing picture | One small follower graph; where each design does the work | Ch 30 lines 25 to 47; Ref `fanout-write.mjs` | 3 | M |
| 30.2 | "Sixteen readers at a time" | Chart | A post's cost by followers, a read's by followees, both designs | Ch 30's two tables, lines 310 to 319 | 2 | S |
| 31.1 | "Delivering each message once" | Interactive | Server A dies at one of three points; Bo sees the message once | Ref `server.mjs`, `store.mjs`, `client.mjs` | 3 | M |
| 31.2 | "hands on a message only when its seq" | Interactive | Lose, repeat or deliver messages; the client drops, hands on, or syncs | Ref `client.mjs`, `receive`, `requestSync` | 3 | M |
| 31.3 | "Editing together" | Interactive | `cat` edited twice: raw positions, moved positions, ids | Ch 31 lines 126 and 127 | 2 | M |
| 32.1 | "Sending once" | Interactive | One delivery's row, key and inbox as its provider answers or fails | Ref `dispatcher.mjs`; `providers.mjs` | 3 | M |
| 32.2 | "Quiet hours depend on the user's local time" | Static | Eight hours after 23:00 on three nights, against 07:00 | `quietUntil`, run on the test's dates | 2 | S |
| 32.3 | "One message per event, user and channel" | Static | One event, two watches, two copies: two rows | `handleEvent`; `schema.sql` | 2 | S |
| Map | The part's page | Interactive | The notes app grows services around one stream of events | The labs' files | 2 | M |

## Existing pictures

| File | Verdict | Fix |
| --- | --- | --- |
| `ch25-knee.png` | Right against the text (5.34 to 19.8 ms, 1,180, 826), readable, well placed | None |
| `ch26-split.png` | Right (ports 8080 and 8081, tables, relay). No quiet line | Add one: "Blue: the row written in the note's own transaction" |
| `ch27-windows.png` | Right (9.8 and 10.8). Refusal is a dashed orange outline, outside the house palette | Upgrade in place, 27.1 |
| `ch28-scaling.png` | Right: I replayed it through Ref `scaler.mjs`, and every step matches within a 15 s tick. The load line is orange, which reads as trouble. The text never says where 20 copies come from | Load line in the secondary text color. Quiet line: "Each copy takes 100 requests a second, so 2,000 need 20" |
| `ch29-layout.png` | Right (I decoded the ID), widths true to the bits. Three hues for three fields. Sits after the comparison table, 17 lines below the Snowflake paragraph | Upgrade in place, 29.1, and move it to line 59 |
| `ch30-feed-paths.png` | Right, but the hybrid, one of the "three ways", is missing | Upgrade in place, 30.1 |
| `ch31-chat-path.png` | Incomplete: "every server hears it" has an arrow to server B only. Server A subscribes too (`server.mjs` line 194), and Ann's own screen shows the message through it (line 364). A reader would think A delivers directly, which is Break it 2 | Add an arrow from Redis back up to server A, and drop the second "3" for "3 every server hears it" on both. "next seq? hand it on" is cryptic: "hands on only the next seq" |
| `ch32-pipeline.png` | Dead letters are a separate box; in the lab they're a status in the same table (line 99) | Say so in the box: "status 'dead', in the same table" |

## Chapter 25

### 25.1 · A queue forms before the server is full (3, interactive, M)

- **Where:** "From a rate to machines", after the paragraph opening "**Why nobody runs at 100%.** A ceiling is where the queue grows without end" (line 140).
- **Why words struggle:** "70% busy" sounds like 30% spare. The text gives the formula, not the cause: random arrivals bunch up. The likely mistake is that queues start at 100%.
- **Title:** "Requests queue long before the server is full". **Quiet line:** "Each row is one request: grey while it waits, blue while the server works on it."
- **What it shows:** two waterfalls at the same busy share, about 20 rows each. Left, "Evenly spaced, equal work": no grey. Right, "At random times, of random sizes": bunches, with long grey parts. Slider **Busy** (50, 60, 70, 80, 90, 95%); **Draw again** picks a new stretch. Bold: "At 70% busy, a request waits 2.3 times as long as its own work, on average."
- **First state:** 70%.
- **Facts:** 1, 2.3, 9 and 19 times, line 140. Compute `queue(rho, n, seed)`: seeded exponential gaps and sizes, one server, first come first served. I ran 200,000 requests: 0.99, 2.32, 9.20 and 19.91. With equal-sized work the wait is half (1.17 at 70%), so sizes must vary, or the drawing contradicts the formula. The bold number is a long-run average: say so, since 20 rows will differ.
- **Beside it:** "Both sides are equally busy. Move **Busy** toward 95% and watch the grey."
- **Leave out:** `waitSeconds`, and Step 4's latencies (Hard problem 1).

### 25.2 · Little's law is a line through a waterfall (2, interactive, S)

- **Where:** same heading, after "**Little's law: in flight = arrival rate × time in the system.**" (line 130).
- **Why words struggle:** multiplying a rate by a time gives a count of requests, which feels like a units trick. The likely mistake is that more in flight means more traffic; slower answers do it too.
- **Title:** "Slower answers mean more requests in progress, at the same traffic". **Quiet line:** "One bar per request, 2,000 starting every second. The line is one moment."
- **What it shows:** a diagonal band of thin bars on a 100 ms axis, one starting every 0.5 ms, with a vertical line at 60 ms; the bars it crosses are blue. A bracket on the line marks 10 bars, "a pool of 10". Slider **Each takes**: 5 to 50 ms, in steps of 5. Bold: "2,000 a second × 25 ms = 50 in progress".
- **First state:** 25 ms.
- **Facts:** 2,000, 25 ms, 50 and the pool of 10, line 130. Compute `crossing = rate × time` and count the bars; they must agree at every step. Keep the line at 60 ms, so 50 ms bars have reached their steady count.
- **Beside it:** "Slide **Each takes** to 50 ms: nothing about the traffic changed."
- **Leave out:** Check question 2's 3,000 a second at 40 ms.

### 25.3 · The estimate, and what each input moves (2, interactive, M)

- **Where:** "Two ways to estimate", after the paragraph opening "Top-down gives the load: 7,600 requests a second at the peak" (line 124).
- **Why words struggle:** one paragraph holds ten numbers and two separate chains. The likely mistake is that more traffic always means more storage.
- **Title:** "Two chains from one guess: requests size the servers, writes size the storage". **Quiet line:** "Top-down from the left, bottom-up from the right. Blue is what the last change moved."
- **What it shows:** 10 million users, then a top row (20 reads and 2 writes each, ÷ 86,400, × 3 at the peak, 7,600 a second) and a bottom row (2 writes × 2 KB, × 5 years, × 3 copies, 219 TB). At the right, "one process: 1,000 a second, at 70%" meets the top row: 12 servers. Buttons double one input: **Users**, **Reads**, **Writes**, **Peak**, **Bytes per write**, **One process**; **As estimated** resets. Bold: "12 servers, 219 TB".
- **First state:** as estimated.
- **Facts:** `labs/ch25-estimation/estimates/notes-app.md`, table and arithmetic. Check against Ref `estimate.mjs` `model`, which I ran: users 23 and 438 TB; reads 22 and 219; writes 13 and 438; peak 23 and 219; bytes 12 and 438; one process 7 and 219.
- **Beside it:** "Double one input at a time, and see which of the two answers moves."
- **Leave out:** forgetting the peak or the copies (Break it 1 and 2), and any code of `model`.

## Chapter 26

### 26.1 · Kill it anywhere: two writes against one (3, interactive, M)

- **Where:** "The dual write problem", after the paragraph opening "Making both writes succeed or fail together is the atomic commit problem" (line 54).
- **Why words struggle:** three failures in a list, then an answer whose own crash points come 34 lines later. The likely mistake is that the outbox sends each event exactly once.
- **Title:** "Two writes can be cut apart; one transaction can't". **Quiet line:** "The process dies at the red line. Right: what's left once everything has restarted."
- **What it shows:** left, the steps, with a red line "dies here"; right, the note, the events sent, and what other services believe. Buttons: **Write, then publish** (commit, publish), **Publish, then write** (publish, commit), **Outbox and a relay** (update the note, insert the row, commit; the relay publishes, then marks). **Earlier** and **Later** move the red line. Bold, computed: "The note changed, and nobody will ever hear", "Everyone heard of a change that never happened", "Nothing happened, anywhere", "Sent late, once", or "Sent twice: consumers must ignore the second".
- **First state:** Write, then publish, dying between the two.
- **Facts:** lines 50 to 54 and 88; the relay's order in `starters/ch26/relay.mjs` lines 11 to 21. Pure function `outcome(way, diesAfter)`; a restarted relay publishes any unmarked row.
- **Beside it:** "Try every place to die, for each way. Only one of the three never loses or invents an event."
- **Leave out:** the two writers' race (point back to Chapter 8's picture), and marking before publishing (Hint 1, Break it 1).

### 26.2 · A late event joins the history and changes nothing else (3, interactive, M)

- **Where:** "At least once, so consumers must be idempotent", after the paragraph opening "Events can also arrive out of order." (line 100).
- **Why words struggle:** a 230-word paragraph holds redelivery, two stores, the id comparison and parallel consumers. The likely mistakes: a late event is thrown away, or it's the same case as a duplicate.
- **Title:** "However the events arrive, the history and the tags come out right". **Quiet line:** "Three events of one note. The history keeps every version; the tags follow the newest."
- **What it shows:** top, events 1 (created, `travel`), 2 (`travel`, `family`), 3 (`family`). Middle, a log of arrivals, each with its outcome: applied, duplicate or stale. Bottom, "History: 1, 2, 3", "Current tags", "Last event applied" and "Tag counts". Buttons **Deliver 1**, **Deliver 2**, **Deliver 3**, **Start again**.
- **First state:** delivered 1, 3, 2, with 2 marked stale. Bold: "Event 2 came late: it joined the history, and the tags stayed event 3's."
- **Facts:** outcomes from `starters/ch26/history/store.mjs` lines 11 to 31. Pure function `replay(deliveries)`, checked against Ref `history/store.mjs` for every order of 1, 2, 3 with one repeat. Edge cases: 3 before 1; a stale event repeated is a duplicate; a count of 0 disappears.
- **Beside it:** "Deliver them in any order, and any of them twice. **Start again** clears both stores."
- **Leave out:** SQL, the row lock, and Break it 2.

### 26.3 · One event fails: Redis goes on, Kafka's partition waits (2, static, S)

- **Where:** "Redis Streams or Kafka", after the paragraph opening "A Kafka consumer records an offset" (line 117).
- **Why words struggle:** two table cells ("acknowledged on its own", "commits the offset it has reached") decide the order, and what follows is spread over lines 100, 109 and 117. The likely mistake is that Kafka stops everything, or skips the event.
- **Title:** "Redis works around a failed event; Kafka stops its partition". **Quiet line:** "Events 1, 2 and 3 are note A's, 4 is note B's. Event 2 fails once, and works 10 s later."
- **What it shows:** two panels. Redis: one row, 1, 3 and 4 acked, 2 pending, an arrow back to it "10 s later". Kafka: partition A holds 1, 2, 3, its bookmark "next to read" at 2, and 3 waits, grey; partition B holds 4, done. Under each, note A's order: "1, 3, 2" and "1, 2, 3".
- **First state:** the only one.
- **Facts:** `bus-redis.mjs` lines 53 to 65 (a failure stays pending, the loop goes on, a retry after `retryMs`); `bus-kafka.mjs` lines 41 to 61 (`stuck`, pause, seek); both 10 s. Three partitions by default: draw two, and say "two of the three". Don't claim which partition a key gets.
- **Beside it:** "Follow event 3: in Redis it runs before event 2, and in Kafka it can't."
- **Leave out:** the `eachMessage` code, and Check question 3's cost of a hot key.

### 26.4 · What a replication slot keeps (3, interactive, M)

- **Where:** "Change data capture in Postgres", after the paragraph opening "A reader that runs can hold log too." (line 142).
- **Why words struggle:** four moving things at once: one log for every table, a reader sent only some of it, a bookmark that moves only on an acknowledgment, and an empty write as a heartbeat. The likely mistake is that an idle relay's slot holds nothing.
- **Title:** "A relay with nothing to send still makes Postgres keep its log". **Quiet line:** "One log for every table. Everything right of the bookmark is kept for the relay."
- **What it shows:** a strip of up to 14 pieces: blue "note" (an outbox insert), grey "other", outlined "heartbeat", faint once left of the bookmark. Buttons **Write a note**, **Other tables write**, **Heartbeat**, and **Stop the relay** or **Start it**. Bold: "Kept for the relay: 6 pieces. Events waiting: 0."
- **First state:** note, note, bookmark, six others.
- **Facts:** lines 137 to 142; `relay-cdc.mjs` lines 19, 44, 56 and 76 to 90. Rules: while it runs, a note or a heartbeat moves the bookmark to its own end; "other" never does; starting again acknowledges up to the last note or heartbeat. Disable **Heartbeat** while the relay is stopped: the relay writes it. Count pieces, not bytes: the book has none for other tables.
- **Beside it:** "Press **Other tables write** a few times: no event waits, and the log still piles up. Then send a **Heartbeat**."
- **Leave out:** Check question 5's weekend arithmetic.

## Chapter 27

### 27.1 · The same burst, four ways to count (3, interactive, M, in the existing picture)

- **Where:** "Six ways to count", at the existing picture (line 54); best moved after the token bucket's bullets (line 60).
- **Why words struggle:** each algorithm has its own example and times, so they never meet the same traffic. The likely mistake is that the log and the sliding counter behave the same.
- **Title:** "The same second burst: the fixed window forgets, the others remember". **Quiet line:** "10 a minute. Ten requests at 0:59, then ten more. Blue passed, red was refused."
- **What it shows:** four rows on a 0:00 to 2:05 axis: fixed window, sliding log, sliding-window counter, token bucket (holds 10, gains one every 6 s), each with both bursts, the second labeled "2 of 10 passed". Slider **Second burst at**: 1:00 to 2:01, by the second. Bold: "Of the second ten: 10, 0, 0 and 0 passed".
- **First state:** 1:01, as today: 10, 0, 0, 0.
- **Facts:** I ran ports of Ref `rate-limit.mjs`'s scripts and a plain log: 1:15 gives 10, 0, 2, 2; 1:30 gives 10, 0, 5, 5; 1:59 gives 10, 10, 9, 10; 2:01 gives 10 for all. Check against `ch27.test.mjs` line 119. The bucket's numbers are this picture's reading of "10 a minute", not the lab's API rule: label the row so.
- **Beside it:** "Move **Second burst at**: one row waits for exactly a minute, and two let requests back in bit by bit."
- **Leave out:** the sliding log's Redis commands (Hard problem 1), and Check question 5's bucket of 20 against 600 a minute.

### 27.2 · A bucket nobody refills (3, interactive, M)

- **Where:** same heading, after the paragraph opening "**Token bucket.** Give each client a bucket" (line 56).
- **Why words struggle:** "gains `refill` tokens a second" suggests a timer in Redis; half a sentence takes it back. The likely mistake is looking for the job that refills a million buckets.
- **Title:** "Nothing refills the bucket: the next request works out what it gained". **Quiet line:** "Holds 20 tokens, gains 10 a second. Redis stores two numbers, and only a request changes them."
- **What it shows:** a bucket of 20 cells (solid: stored; hatched: gained since). Beside it, "Stored: tokens 5, at 0.0 s", "Now: 1.0 s" and the sum. Buttons **Page load: 15 at once**, **One request**, **Wait 100 ms**, **Wait 1 s**, **Start again**. Bold: "If a request came now: 5 + 1.0 s × 10 = 15 tokens". After a request: "15 passed" or "10 passed, 5 refused".
- **First state:** one page load, then a 1 s wait.
- **Facts:** lines 56 to 60; pure function `take(state, now)` from `TOKEN_BUCKET` in Ref `rate-limit.mjs`, checked against `ch27.test.mjs` line 67 (its bucket is 5 and 2 a second). Edge cases: capped at 20 after 2 s; a refused request still saves the new sum and time; fractions kept (0.8 of a token refuses).
- **Beside it:** "**Wait 1 s** changes nothing in Redis. Send **One request** and watch both stored numbers move."
- **Leave out:** Lua, the key's expiry (Hint 2), and GCRA's one number.

### 27.3 · Who wrote each address (2, interactive, S)

- **Where:** "Who is the client?", after the paragraph opening "**Behind a proxy, `req.ip` lies**" (line 148).
- **Why words struggle:** three settings, and "last" and "first" address, without a header to look at. The likely mistake is `true`: it works for every honest client, so testing never shows the hole.
- **Title:** "Only the last address was written by your own proxy". **Quiet line:** "`X-Forwarded-For` as it reaches Express. nginx adds the address it saw at the end."
- **What it shows:** client `203.0.113.9`, nginx, Express. Between the last two, the header with each entry marked "the client wrote this" or "nginx wrote this". Buttons **An honest client** and **One that lies** (it sends `X-Forwarded-For: 198.51.100.7`), then **Not set**, **1**, **true**. The entry Express picks is blue. Bold: "`req.ip` is 198.51.100.7: whatever the client typed".
- **First state:** a client that lies, with **true**.
- **Facts:** line 148; `starters/ch13/deploy/nginx.conf`. I ran `proxy-addr`, the library Express uses: with the lie, not set gives nginx's own address, 1 gives `203.0.113.9`, `true` gives `198.51.100.7`; for an honest client, 1 and `true` both give `203.0.113.9`.
- **Beside it:** "With **An honest client**, **1** and **true** agree. Switch to **One that lies**."
- **Leave out:** the lockout in Break it 4, and the second proxy (Hard problem 4).

## Chapter 28

### 28.1 · A spike's wait keeps growing (3, interactive, M)

- **Where:** "What a spike does to a server", after the paragraph opening "Chapter 25's Little's law says that, in a stable system" (line 21).
- **Why words struggle:** five ideas in five sentences. The likely mistake is that a server 25% over its limit gets 25% slower and stays there.
- **Title:** "Past the limit, every second of the spike makes the next request slower". **Quiet line:** "One copy that finishes 400 requests a second, 40 ms each. The spike lasts 30 s."
- **What it shows:** x is time, 0 to 70 s, the spike from 10 to 40 s; y is how long a request arriving then takes, 0 to 16 s. Grey line: accept everything. Blue: at most 16 at once, the rest refused. Slider **The spike**: 200 to 600 a second, by 100. Bold: "At 500 a second, 3,000 wait after 30 s, and the next takes 7.5 s. With the limit: 40 ms, and 100 a second refused."
- **First state:** 500.
- **Facts:** 400 a second, 40 ms and 16 are line 66's example, not the lab's spike: say so. `waiting = (rate − 400) × seconds`, drained at 300 a second after the spike (100 still arrive), and `latency = 40 ms + waiting / 400`. Up to 400 both lines are flat, and the sentence must say why. After the spike, 500 takes 10 s to drain and 600 takes 20.
- **Beside it:** "Slide **The spike** from 400 to 500: a little over is all it takes."
- **Leave out:** the lab's 7.7 to 9.8 s: another setup.

### 28.2 · Sixteen slots, four kept back (3, interactive, L)

- **Where:** "Shed load, by priority", after the paragraph opening "At most `limit` requests run at once in each copy." (line 50).
- **Why words struggle:** a limit, a reserve, three queue sizes, a time limit and a hand-over rule, in prose. The likely mistake is that four particular slots are reserved. In fact normal and low requests may start only while fewer than 12 run, whoever is running.
- **Title:** "Lists are refused first, notes wait, and saves still get in". **Quiet line:** "16 at once in one copy. Past the line at 12, only saves and sign-ins may start."
- **What it shows:** 16 cells filled from the left, lettered, with a line after 12; two waiting rows (saves, notes); a count of refused. Buttons **A list**, **A note**, **A save**, **One finishes** (the oldest), **100 ms pass** (every waiter is refused).
- **First state:** 13 running (12 mixed, then a save), 2 notes waiting, 1 list refused. Bold: "13 of 16 running, 2 waiting, 1 refused".
- **Facts:** line 50; Ref `concurrency-limit.mjs`: `hasSlot`, `acquire`, `admitNext`, queue limits 100, 50 and 0. Port those three and compare on random button sequences. Edge cases: one finishing at 13 admits no note (12 still run); at 12 it admits the oldest note; a waiting save goes before a waiting note.
- **Beside it:** "Fill it with **A list**, then try **A note** and **A save**. **One finishes** shows who is next."
- **Leave out:** a waiter's three endings (Hint 1), and why low never waits (Hint 2).

### 28.3 · One refusal takes every copy out (2, interactive, M)

- **Where:** "The load balancer must agree", after the paragraph opening "Chapter 13's `nginx.conf` says" (line 80).
- **Why words struggle:** a 503 is a correct answer to the app and a broken server to nginx; the outage comes from a list of codes in one line of config. The likely mistake is that the app refused the writes.
- **Title:** "nginx took a polite refusal for a broken copy". **Quiet line:** "Three healthy copies, each full for lists, each with slots kept for saves."
- **What it shows:** nginx and three copies. Buttons: **503 listed** (Chapter 13's config), **503 not listed**, **Listed, `max_fails=0`**. **Next** steps: a list arrives; a save, a second later; ten seconds have passed. Listed: the list tries all three copies, each then marked "out for 10 s", red, and the save gets "502: no live upstreams". Not listed: the list gets its 503 at once, and the save 201. `max_fails=0`: the list costs all three copies a try, and the save gets 201.
- **First state:** 503 listed, at the save.
- **Facts:** lines 78 to 85; `starters/ch13/deploy/nginx.conf` line 19; `starters/ch28/deploy/nginx-spike.conf` lines 23 to 27; the measured 91%, line 78. Don't draw what the first list's client finally gets under **503 listed**: the book doesn't say.
- **Beside it:** "Step through **503 listed**, then the same three moments with **503 not listed**."
- **Leave out:** what each choice gives up (the bullets under it do that), and a copy that has really died.

### 28.4 · When the new copies arrive (2, static, S)

- **Where:** "Three ways to scale", after the seconds-of-warning bullets, whose last opens "Cons: it needs a signal, and seconds aren't enough" (line 132).
- **Why words struggle:** when capacity arrives, against when the load does, is spread over three bullets of measurements, each with its own zero. The likely mistake is reading "11 seconds" as the whole delay.
- **Title:** "Reacting took 26 of the spike's 40 seconds". **Quiet line:** "The lab's spike, and when each way's new copies answered their first request."
- **What it shows:** one time axis, −15 to 45 s from the start of the rise. Top, the load: up over 5 s, flat to 35 s, down to 40 s. Row "It reacts": 0 to 15 s, "hasn't noticed"; 15 to 26 s, "starting"; then serving, blue. Row "9 s of warning": the warning at −9 s, serving from 2 s. Row "Scheduled": serving all along, with an arrow off the left edge, "30 minutes ahead".
- **First state:** the only one.
- **Facts:** 15 s, then 11 s, and 9 s of the peak left, line 124; the warning, line 130; 30 minutes, line 118; the load's shape, `starters/ch28/load/spike.js` lines 23 to 29 with `HOLD=30s`. One run each: write "about". Draw no counts of copies.
- **Beside it:** "Compare where each blue bar begins with where the load reaches its top."
- **Leave out:** Hotstar's minute to boot (another system, another axis).

## Chapter 29

### 29.1 · Three fields, one number (2, interactive, M, in the existing picture)

- **Where:** "Six ways to make IDs". Move the picture from line 76 to just after the paragraph opening "**Snowflake IDs.** Twitter's design from 2010" (line 59).
- **Why words struggle:** frontend engineers rarely pack bits, and the lesson never says that the time sits in the top bits, which is why the IDs sort. The likely mistake is looking for the parts in the decimal digits.
- **Title and quiet line:** keep the title; add "The time is at the front, so a later millisecond always makes a bigger number."
- **What it shows:** the same bar, all grey but for the field that just changed, with the last three IDs under it, in order. Buttons **Next ID** (sequence + 1), **1 ms later** (sequence back to 0), **Worker 175** or **Worker 174**, **Start again**. Bold: the ID. Under it: "In a browser, `JSON.parse` gives ...".
- **First state:** today's: 30,323,551,959 ms, worker 174, sequence 1, ID 127186195276554241, read back as …240.
- **Facts:** `labs/ch29-ids/snowflake.go` constants. Computed: sequence 2 gives …554242, also read as …240; worker 175, sequence 0, gives …558336, printed as …558340; 1 ms later, worker 174, sequence 0, gives 127186195280748544. Never hold the ID in a plain number, the very bug it shows: use the constant 127186195 and a nine-digit remainder, or `BigInt()` if the doc allows it.
- **Beside it:** "Press **Next ID** and **1 ms later**, and watch which one moves the number more."
- **Leave out:** the shift expression, and overflowing the sequence (Break it 1).

### 29.2 · A freeze, a deadline and a key (3, interactive, M)

- **Where:** "Worker IDs", after the paragraph opening "Losing the lease is the subtle part." (line 89).
- **Why words struggle:** 250 words with two deadlines, three defenses and two clocks. The likely mistake is that another process can take the number after 8 seconds; it's 10, and the 2 between are the point.
- **Title:** "The process stops trusting its worker ID before Redis gives it away". **Quiet line:** "Renewed at 0 s, for 10 s. The process counts on 8 of them."
- **What it shows:** an axis from 0 to 15 s, marked at 8 and 10, and two rows. Redis: "worker 365 is ours" to 10 s, then "free for another process". The process: a grey "frozen" bar from 0 to the slider's time, then what it does on waking. Slider **Frozen for**: 0 to 14 s. Bold, by zone: up to 8, "Still valid: it renews and carries on"; 8 up to 10, "Refuses to make IDs until it has renewed"; from 10, "The key is gone: it logs the loss and exits".
- **First state:** 12 s, the lab's own freeze.
- **Facts:** TTL 10 s and a renewal every third of it, `cmd/idgen/main.go` lines 25 and 52; four fifths, `lease.go` line 89; `ValidAt` before every ID, line 99; the zones follow Ref `KeepAlive` and `Renew` (a key still there is extended). Assume the freeze starts right after a renewal.
- **Beside it:** "Stop **Frozen for** at 9 s, between the two marks."
- **Leave out:** the scripts, the token (Hint 1), and Go's two clock readings.

### 29.3 · Wait, or refuse and then wait (2, interactive, M)

- **Where:** "Clocks that step back", after the "**Refuse**" bullet (line 98), or after the list if a bullet can't hold it.
- **Why words struggle:** "until the clock is back within 10 ms of the last ID's time, and then waits out the rest" hides two phases in one clause. The likely mistake is that refusing brings IDs back sooner: either way, there are none until the clock has caught up.
- **Title:** "A small step back makes callers wait; a big one gives them errors first". **Quiet line:** "The line is the machine's clock. Dashed: the time in the last ID."
- **What it shows:** x is real time, 0 to 45 ms; the clock's reading climbs, drops at 10 ms by the slider's amount, and climbs again to the dashed line. A strip under it: "IDs", "errors" in red, "callers wait" in grey, "IDs". Slider **Steps back by**: 1 to 30 ms. Bold: "15 ms back: errors for 5 ms, then a wait of 10 ms", or "5 ms back: every caller waits 5 ms, no errors".
- **First state:** 15 ms.
- **Facts:** 10 ms, line 98 and `snowflake.go` line 103; exactly 10 is waited out (`ids_test.go`, `TestSmallStepBackIsWaitedOut`). Pure function from Ref `Next`: errors last `max(0, step − 10)`, the wait is `min(step, 10)`.
- **Beside it:** "Move **Steps back by** past 10 ms, and see what callers get instead of an ID."
- **Leave out:** keeping the old time (Hard problem 4), and the shape of the loop (Hint 1).

### 29.4 · The shortener's boxes and arrows (2, static, S)

- **Where:** "Designing a URL shortener", after the paragraph opening "**5. High-level design.** Clients reach redirect servers" (line 120).
- **Why words struggle:** Chapter 25 says step 5 is "the boxes and arrows", and this is the part's one design worked through all seven steps, without any. The reader never sees what a finished step 5 looks like.
- **Title:** "A redirect needs one lookup; counting the click happens outside it". **Quiet line:** "Blue: the path every click takes. About 4,000 redirects a second against 40 new links."
- **What it shows:** clients, load balancer, redirect servers. From the servers: to the cache and, "on a miss", the store, `links` by code (6 billion rows, 3 TB a copy); to the bus and then analytics, "a click event"; and one grey arrow for `POST /links` through the same servers to the store. Eight boxes, two numbers.
- **First state:** the only one.
- **Facts:** lines 114 to 120, 136 and 138. The numbers are averages: say so. Leave the CDN out of the blue path: line 138 calls it an extra for the hottest links, and it hides clicks.
- **Beside it:** "This is step 5 for the numbers of step 2: trace one click along the blue path."
- **Leave out:** how codes are made and 301 against 302 (Check question 5, Hard problem 1).

## Chapter 30

### 30.1 · One small graph, three designs (3, interactive, M, in the existing picture)

- **Where:** "Three ways to build a timeline", at the existing picture (line 49).
- **Why words struggle:** the hybrid is the only one of the three without a picture, and the one with two paths in a single read. The likely mistake is that the celebrity's posts are copied, only later.
- **Title:** Hybrid: "Ordinary posts are copied ahead; the star's are fetched when you read". On write: "Every post is copied to every follower". On read: "Nothing is copied; every read gathers". **Quiet line:** "Ada has two followers. The star has everyone."
- **What it shows:** the posts table, stored feeds for You, Ada, Cy and Di, and your page. Buttons **On read**, **On write**, **Hybrid**; **Ada posts**, **The star posts**, **You read**; **Start again**. Arrows of the last action in blue. Bold: "Copies written: 3. Places your read looked: 2".
- **First state:** Hybrid, after Ada's post 12, the star's 13 and your read: 12 in three feeds (Ada's own, yours, Cy's), 13 in none, and your page 13, 12 from two sources.
- **Facts:** lines 25 to 47; the author's own feed counts too (Ref `fanout-write.mjs`, `post`), so on write the star's post makes 5 copies, one in a feed that isn't drawn: say so. Pure `act(design, state, action)`; switching design replays the same actions.
- **Beside it:** "Let **The star** post under each design, then **You read**, and compare the two counts."
- **Leave out:** how a read finds the celebrities, and a celebrity's own page (Hard problem 1's answer).

### 30.2 · Each design has one cost that climbs (2, chart, S)

- **Where:** Lab, Step 5, after the paragraph opening "Sixteen readers at a time got about 1,650 reads a second" (line 321).
- **Why words struggle:** two tables of ranges, 20 cells, then four ratios. The shape is lost: each design is flat in one table and climbs in the other.
- **Title:** "Fan-out on write pays when you post, fan-out on read when you read". **Quiet line:** "Four runs on the 4-core sandbox; each bar spans their range. Log scale."
- **What it shows:** two panels with one y axis, 0.1 ms to 1 s, log. Left, "A post, by followers": 24, 6,136, 100,000. Right, "A read (median), by people followed": 21, 520. Two series: on write blue, on read grey, labeled at their ends, not in a legend.
- **First state:** the only one.
- **Facts:** lines 312 to 314 and 318 to 319. On write: 1.9 to 2.8, 37 to 39, 448 to 553 ms; reads 0.26 to 0.57, 0.21 to 0.43. On read: 0.8 to 1.2, 1.0 to 1.3, 0.8 to 1.2; reads 1.86 to 1.90, 5.1. Space the right panel's two points as categories: two points are no curve, so join them with a thin line at most.
- **Beside it:** "In each panel, one design is flat. The question is which panel your traffic lives in."
- **Leave out:** the hybrid's numbers (Hard problem 1 asks for them).

## Chapter 31

### 31.1 · Wherever the server dies, Bo sees it once (3, interactive, M)

- **Where:** "Delivering each message once", after the bullet opening "**At least once, then drop repeats**, the lab's choice" (line 97).
- **Why words struggle:** the guarantee is three pieces on three machines (a kept message, a stored id, a dropped seq), and each matters only for some crashes. The likely mistake is that the ack alone is enough.
- **Title:** "Wherever server A dies, Bo sees the message once". **Quiet line:** "Time runs down. Ann's client keeps the message until an ack comes."
- **What it shows:** four lifelines: Ann's client, the server (A, then B), Postgres, Bo's client. Buttons set where A dies: **Before it stores**, **After it stores**, **After it publishes**. The whole exchange is drawn: the send, a red cross, the reconnect to B, the same `clientMsgId` again, "stored as 43" or "already here: 43", the publish, Bo's "43" or "has it: drops it", the ack. Bold: "Sent twice, stored once, shown once".
- **First state:** After it stores: 43 is in Postgres, and nobody knows.
- **Facts:** store, publish, ack: lines 59 to 62, and `server.mjs` lines 53 to 66. Ref `append` returns the stored message for a repeat, and `onSend` publishes it again. `run(dies)` returns the arrows and the counts; published once, once and twice.
- **Beside it:** "Pick where server A dies, and find which piece saves the message: the kept copy, the stored id, or Bo's last seq."
- **Leave out:** an ack lost to dropped Wi-Fi (Check question 3), `append`'s lock and its order (Hint 1).

### 31.2 · A gap is a question the client can ask (3, interactive, M)

- **Where:** same heading, after the paragraph opening "A message broker works the same way." (line 99).
- **Why words struggle:** one sentence of rule has three cases, plus a sync already in flight, which first appears in the lab. The likely mistake is that 43 is kept until 42 comes.
- **Title:** "Bo's screen never skips a number, whatever the network does". **Quiet line:** "Bo hands on only the next seq. For anything further on, he asks for all he's missing."
- **What it shows:** three rows: stored in Postgres; what reached Bo, each marked "handed on", "repeat: dropped" or "gap: dropped, sync asked"; Bo's screen. Buttons **Next message arrives**, **Next one is lost**, **The last one repeats**, **The sync answers** (enabled while one is out). Bold: "Bo has 41. Stored: 43. A sync is out."
- **First state:** 41 handed on, 42 lost, 43 dropped, a sync out for everything after 41.
- **Facts:** 41, 42 and 43, line 89; Ref `client.mjs`: `receive`, `requestSync`, and `onFrame`'s `synced` case, with `syncing` and `resync`; Ref `server.mjs` `onSync`. The sync answers with what was stored when it was asked, so a 44 that arrives meanwhile makes the client ask again. Port them and compare on random sequences: the screen never skips or repeats.
- **Beside it:** "Lose a message, then let the next one arrive. **The sync answers** shows what comes back."
- **Leave out:** what happens when nothing follows the lost message (Check question 4, Hard problem 3): one neutral line, "Nothing has told Bo yet".

### 31.3 · Positions move, ids don't (2, interactive, M)

- **Where:** "Editing together", after the bullet opening "**CRDTs**, data types that merge concurrent edits by design" (line 127).
- **Why words struggle:** operational transformation gets `cat`, CRDTs an unrelated `(ann, 7)`, so they can't be compared. The likely mistake is that a CRDT also shifts positions, only smarter.
- **Title:** "Ann adds an s, Bo deletes the c: a position goes stale, an id doesn't". **Quiet line:** "Both edit `cat` at the same moment. Then each copy gets the other's edit."
- **What it shows:** two rows, Ann's copy and Bo's, each in three stages: `cat`, after its own edit, after the other's. Buttons **As sent**, **Transformed**, **By id**. As sent: Ann's ends `ats`; Bo's gets "insert at 3" on the two letters `at`, "past the end", red. Transformed: the server turns 3 into 2; both `ats`. By id: each letter carries its id, `c` stays as a crossed-out tombstone, and "after (bo, 3)" finds the `t`; both `ats`.
- **First state:** As sent, with the failure.
- **Facts:** lines 126 and 127: positions 3 and 0, and the ids `(ann, 7)` and `(bo, 3)`. Say that Bo typed `cat`, so its letters are `(bo, 1)` to `(bo, 3)`.
- **Beside it:** "Switch between **As sent**, **Transformed** and **By id**, and look at what Bo's copy is told."
- **Leave out:** two inserts at the same spot, the rule for ties and the buffer for early operations: Hard problem 1's answer.

## Chapter 32

### 32.1 · The life of one delivery (3, interactive, M)

- **Where:** "Sending once: timeouts, retries and idempotency keys", after the paragraph opening "The way out is the same as Chapter 10's: an idempotency key." (line 71).
- **Why words struggle:** five kinds of answer, a four-part key, a generation, and a redrive explained 34 lines later. The likely mistakes: a new key for each try, or that a timeout means nothing was sent.
- **Title:** "The same key on every try, so a lost answer doesn't become a second email". **Quiet line:** "One row of the deliveries table, and what the provider and Ada have seen."
- **What it shows:** the row (status, tries, next try, key `9001:ada:email:0`), a log of up to five tries, and "Ada's inbox: 1". Buttons for what the provider does next: **Sends it**, **Sends it, but the answer is lost**, **503**, **429, wait 30 s**, **400**; **Redrive** once it's dead. Bold: "Tried 2 times, 1 email in the inbox".
- **First state:** a lost answer, then sent: the second try got the first message's id.
- **Facts:** Ref `dispatcher.mjs` `attempt`: 5 tries; waits of 0 to 1, 2, 4 then 8 s, or after a 429 the 30 s asked plus 0 to 30 more. Show ranges, not draws. `providers.mjs`: a timeout did deliver, and a known key returns the first id. `redrive`: generation + 1, tries back to 0. Edge: after a final lost answer, a redrive makes the inbox 2 (line 105).
- **Beside it:** "Press **Sends it, but the answer is lost** a few times, and watch the key and the inbox."
- **Leave out:** a changing key (Break it 1), and quiet hours.

### 32.2 · Eight hours later isn't always 07:00 (2, static, S)

- **Where:** "Preferences, quiet hours and time zones", after the paragraph opening "Each user chooses their channels, addresses and quiet hours." (line 109).
- **Why words struggle:** "counting minutes forward from 23:00 would end quiet hours at 06:00 or 08:00" means running two opposite clock changes in your head. The likely mistake is mixing up which night is longer.
- **Title:** "On two nights a year, eight hours after 23:00 isn't 07:00". **Quiet line:** "Los Angeles, quiet from 22:00 to 07:00. Each bar is real time from 23:00."
- **What it shows:** three bars on one axis of real hours, 0 to 10, with local times as ticks: an ordinary night, ending at 8 h; Nov 6 to 7, 2027, with 01:00 to 02:00 twice, at 9 h; Mar 13 to 14, 2027, with no 02:00 to 03:00, at 7 h. One dashed vertical line, "count 8 hours", crosses all three, labeled 07:00, 06:00 "an hour early" and 08:00 "an hour late". Blue marks at each real 07:00.
- **First state:** the only one.
- **Facts:** I ran Ref `quietUntil` on `ch32.test.mjs`'s dates (lines 103, 112 and 115): 8, 9 and 7 hours. Compute the ticks with `Intl.DateTimeFormat`, or fix the offsets at −7 and −8.
- **Beside it:** "The dashed line is what adding minutes gives you. The blue marks are when quiet hours really end."
- **Leave out:** `atLocalMinutes`'s halving, and an end the clocks skip.

### 32.3 · Two watches, two copies, two rows (2, static, S)

- **Where:** "One message per event, user and channel", after the paragraph opening "The lab uses the first and the third together." (line 91).
- **Why words struggle:** two kinds of repeat (the bus sends the event again; the event matches two watches) and two guards (the table's key, the provider's) are named in separate places. The likely mistake is one delivery per watch.
- **Title:** "One event, two matching watches, two copies: still one email". **Quiet line:** "The table's key is the event, the user and the channel."
- **What it shows:** left, event 9001, a note tagged `urgent` and `billing`, arriving twice. Middle, Ada's watches: `urgent` by email and SMS, `billing` by email and push; then her preferences, SMS off. Right, the table: (9001, Ada, email) and (9001, Ada, push), with the second copy's arrow ending in "already there: adds nothing". Beside the send arrow: "sent with one key, so a retry isn't a second email either".
- **First state:** the only one.
- **Facts:** `dispatcher.mjs` `handleEvent`'s steps 2 to 5 (starter comments, lines 88 to 98); `schema.sql`'s primary key; both tags, line 84; the two guards, line 91. The channels are my example, as is SMS being off: any set works.
- **Beside it:** "Follow the email: two watches ask for it, the event comes twice, and one row is made."
- **Leave out:** why the key isn't `event_id` alone (Check question 3), and `ON CONFLICT` (Break it 4).

## Part page

**Yes, a map (rank 2, interactive, M),** built like Part II's (`part-2-map.png`), after the intro, before the table. The page's last paragraph lists which labs extend the notes app and which stand alone in seven sentences: that's the map in words, and a reader can't see from it that Chapters 26, 32, 35 and 36 hang off one stream.

- **Title:** "One stream of events, and the services that read it". **Quiet line:** "The notes app at the end of Part IV. Blue is new in the chapter picked below."
- **What it shows:** nginx, then the notes app with 27 (rate limits), 28 (shedding), 36 (attachments) and 38 (timeouts, breakers) as numbered lines; Postgres with 26 (the outbox); then 26's relay and bus; then the four readers: history (26), notifications (32), search (35), thumbnails (36). Below the app, 36's object store and caching edge; beside nginx, 28's scaler. Under it all, a grey strip, "On their own": 25 estimates, 29 IDs, 30 feeds, 31 chat, 33 bookings, 34 ledger, 35 (first week), 37 batch and streams, 39 design docs. **Back** and **Next** step through 26, 27, 28, 32, 35, 36, 38.
- **First state:** the end of Chapter 38, everything drawn. About 24 labels: if it's tight, drop the scaler first, then the ports.
- **Facts:** consumer groups `history`, `notifications`, `search` and `thumbnails` (Ref `history/server.mjs` line 13, `notifications/dispatcher.mjs` line 190, `search/server.mjs` line 14, `attachments/thumbnails.mjs` line 77); databases of their own for the first three, while the thumbnail worker writes the app's; the page's last paragraph for what stands alone. Whoever reviews 33 to 39 should confirm 36's and 38's lines.
- **Beside it:** "Press **Back** to take the system apart a chapter at a time."

## Rank 1

- 25: Twitter's fan-out of 75, 4,600 to 345,000 (line 68): Chapter 30 draws it.
- 26: the four ways to get events out (lines 58 to 75) as four small pipelines; the SQL example and the lab's picture do most of it.
- 26: polling against log-tailing on a time axis: an event waits for the next poll (line 415). One clear sentence.
- 27: two copies both read "1 token left" (line 89): Chapters 8, 10 and 21 have that race.
- 27: three copies with a limit of 20 each, against one shared (lines 107 to 113). The numbers say it.
- 28: jitter spread over `Retry-After` (line 98): add a pointer to Chapter 9's picture instead.
- 29: random against ordered inserts in a B-tree (line 51): Hard problem 3 measures it.
- 30: two fan-outs that interleave, in a list and in a sorted set (lines 57 and 58).
- 30: refilling a page past deleted posts, from the last id read and not the last kept (Step 3): Hint 1 already says it.
- 31: the four transports on one time axis (lines 22 to 44): this reader knows them, and the table is good.
- 31: a heartbeat every 5 s against a 15 s expiry (line 107). Clear as it is.

## Text errors, confirmed

1. **Chapter 27, line 58:** "A script that sends 50 a second gets its first 20 at once, then 10 a second." Tokens come back while a script at an even 50 a second is still sending, so with the lab's rule its first refusal is request 25, at 480 ms, and 29 pass in the first second, then 10 a second (`find/part-4a/tb.mjs`, the same arithmetic as `TOKEN_BUCKET`). The sentence holds only if the 50 come all at once. Fix: "A script that sends 50 at once, every second, gets 20 the first time, then 10 each second" (computed: 20, 10, 10, 10).

Nothing else I checked was wrong: the ID's parts and its rounding, 25 days to 2^53, 0.17% clashes, the scaler's timeline, the estimate's 12 servers and 219 TB, Chapter 30's ratios, and the quiet-hours nights.
