# Plan: the visuals of Parts III to VII

**All of it is built** (2026-12-25; `visuals-progress.md` and ERRATA have the results, and AGENTS.md the widget ids). Where a builder or a reviewer left a spec, the doc is right and the spec is history: 124 are interactive, not 123. Written 2026-12-25 from six reading reviews (Part IV had two). Each row's number points to its full spec: where it goes, the title, the states and controls, the first state, the facts with line numbers, the sentence beside it, and what would spoil a lab or a Check. Specs: [Part III](visuals-report-part-3.md), [Part IV, Chapters 25 to 32](visuals-report-part-4a.md) and [33 to 39](visuals-report-part-4b.md), [Part V](visuals-report-part-5.md), [Part VI](visuals-report-part-6.md), [Part VII](visuals-report-part-7.md). Line numbers are those of commit 0a35d08. Paths under `scratchpad/find/` in the specs were that session's; the two data files a build needs are in [visuals-data](visuals-data).

Rank: 3 = a learner would have stalled without it, 2 = clearly faster with it. Size: S (a shape), M (a stepper or slider), L (a simulation with real logic). The house style is approved (AGENTS.md's Decisions, 2026-12-25), so there is no pilot.

## Totals

| | All | Rank 3 | Rank 2 | Interactive | Static | Chart | Of these, upgrades of an existing picture |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Part III: Chapters 15 to 24 | 33 | 14 | 19 | 31 | 2 | 0 | 5 |
| Part IV: Chapters 25 to 39 | 45 | 20 | 25 | 35 | 9 | 1 | 4 |
| Part V: Chapters 40 to 47 | 26 | 10 | 16 | 22 | 2 | 2 | 1 |
| Part VI: Chapters 48 to 54 | 28 | 14 | 14 | 20 | 5 | 3 | 2 |
| Part VII: Chapters 55 to 60 | 19 | 8 | 11 | 15 | 4 | 0 | 0 |
| All | 151 | 66 | 85 | 123 | 22 | 6 | 12 |

**Order:** Part III first, then IV, V, VI and VII, as the owner will read. Each part is finished completely (built, checked, reviewed fresh, exported, committed, pushed) before the next. If the allowance runs short, a part's rank 3 rows, its text errors and its wrong pictures come before its rank 2 rows.

## Text errors, confirmed

Each goes in with its chapter's visuals, with an ERRATA row. All six were checked again after the reviews.

- **Chapter 22, lines 71 and 153:** "a value's latency is how long it takes to reach every node". Maelstrom's checker (`set-full-element-results` in `jepsen/checker.clj`, inside `maelstrom.jar` 0.2.4) measures to the last read that missed the value, so its figure runs a little under that. The table's numbers and the ranking stand.
- **Chapter 27, line 58:** "A script that sends 50 a second gets its first 20 at once, then 10 a second." Tokens come back meanwhile: sent evenly, the first refusal is request 25. True only of 50 sent at once.
- **Chapter 40, line 66:** a token looks only at the tokens before it, and then `bank` takes meaning from `river` in "the bank of the river", where `river` comes later. "The river bank" fixes it.
- **Chapter 47, line 35:** "an answer reaches the user only through every box on the left". Its tokens stream to the page before the grounding check runs, as lines 82 to 87 say.
- **Chapter 53, line 461 (Check 5's answer):** 2.08 bits per character should be 2.05, as the table (line 125) and the lesson (line 142) say.
- **Chapter 60, line 21:** "`shutdown` lets due tasks finish". The spec runs every one-shot task already scheduled, due or not, and cancels periodic ones.

## To settle while building

- **15.2:** that Go serves blocked senders in order. **19.1:** that `walsender` sends only flushed WAL. **38.1:** when `statement_timeout`'s and `query_timeout`'s clocks start (their docs).
- **18.3:** its Avro bytes come from the reviewer's own encoder: check them with a real library. **21.2:** run its five ways on Postgres.
- **40.2:** better on Gemma 4 E2B's real top 20, if Ollama runs here; else the book's own word counts. **42.3:** one rerun, recording `ef_search` and how the owner's rows are spread. **43.3:** `rag/compare.mjs`'s last table for all eleven scores, or draw the six the chapter quotes.
- **49.3:** its training-loss line was measured by the reviewer and isn't in the book: rerun it, and quote it in the text too. **52.3:** batch norm's defaults, in PyTorch's docs.
- **57.2:** its two states where only one side asks for order: check with herd7. **58.2:** the comparison run must go on to the top floor.
- **60.1** follows 27.1 and 27.2 a year of reading later: use the same marks, and drop it if they already say it.
- **Part IV's map:** its lines for Chapters 36 and 38, against those chapters.

## Part III: Chapters 15 to 24

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 15.1 | "Two goroutines can touch the same memory" | Interactive | Two `n++` in any order you click, with and without a mutex | Ch 15 line 26 | 2 | M |
| 15.2 | "The limit is a buffered channel of `max` slots" | Interactive | Requests take slots, wait, get a 503, or leave | Ch 15; `starters/ch15/go/limit.go` | 2 | M |
| 16.1 | "A successful `write()` doesn't mean" | Interactive | What `kill -9` loses, and what a power cut loses | Ch 16 lines 36 to 40 | 2 | M |
| 16.2 | "A crash before step 2 leaves the old segments whole" | Interactive | Crash a compaction anywhere, with tombstones kept or dropped | Ch 16; `kv_test.go`; ref `kv.go` | 3 | M |
| 16.3 | "Writes can't arrive sorted" | Interactive | A read's path through memtable, filters and SSTables | Ch 16 lines 66 to 74 | 3 | L |
| 16.4 | "The first 10,000 were heap-only tuple updates" | Interactive | Dead 4-byte slots fill 35 pages; VACUUM can't shrink them | Ch 16's measured table | 2 | M |
| 17.1 | "with two kinds of key" | Interactive | Which rows a query reads, by partition and order | Ch 17; `store_test.go` | 3 | M |
| 17.2 | "One name trips people up" | Static | The same table on disk by row and by column | Ch 17 line 97; DDIA page 95-99 | 2 | S |
| 18.1 | "written as a varint: 7 bits per byte" | Interactive | A number cut into 7-bit groups, then bytes | Ch 18; protobuf's encoding guide | 3 | M |
| 18.2 | "Two rules follow from the bytes" | Interactive | Old bytes and old JSON read through a changed schema | Ch 18 lines 60 to 75 | 2 | M |
| 18.3 | "Avro, from the Hadoop world, has no field numbers" | Interactive | Nameless bytes, lined up by the right schema or the wrong one | Ch 18; Avro specification | 2 | M |
| 19.1 | "The setting `synchronous_commit` decides" | Interactive | How far a commit travels before it returns, at each level | Ch 19's table | 3 | M |
| 19.2 | "The bytes column hides a trap" | Interactive | A commit record held for 2 s: few bytes, old data | Ch 19 line 51 | 2 | M |
| 19.3 | "Postgres names every position in its WAL" | Interactive, upgrade | Four reloads under three routing rules | Ch 19; `router_test.go` | 3 | M |
| 19.4 | "A leaderless store writes to `w` of its `n` replicas" | Interactive | The unluckiest read, for any `w` and `r` | Ch 19; DDIA page 179-181 | 3 | M |
| 20.1 | "Picture the hash values" | Interactive, upgrade | The lab's real ring: points per node against load | `partitioner.go`, `ring.go`, `cmd/moves` | 3 | L |
| 20.2 | "**A fixed number of partitions.**" | Interactive | 20 keys, a fifth node: mod N moves 16, slots 4 | Ch 20; `slots.go` | 2 | M |
| 20.3 | "The lab splits notes by ID" | Interactive | Shards a write and a query touch, per index | Ch 20; `cluster.go` | 3 | M |
| 20.4 | "Chapter 19's cluster had one log" | Interactive | An answer without its question, and the key that prevents it | Ch 20 line 96 | 2 | M |
| 21.1 | "Snapshot isolation fixes it" | Interactive | Row versions, and which ones each query sees | Ch 21; `cmd/anomalies` 2 | 3 | M |
| 21.2 | "A lost update happens when" | Interactive | Two likes, five ways, one step at a time | Ch 21's table; `cmd/anomalies` 1 | 3 | M |
| 21.3 | "Write skew is subtler" | Interactive, upgrade | The same two transactions under three protections | Ch 21; `cmd/anomalies` 3, 4, 7 | 2 | M |
| 21.4 | "**They don't.** With a free plan's limit" | Interactive | A lock on no rows holds nobody back | Ch 21; `pins.go`; Break it 3 | 2 | M |
| 22.1 | "The danger is code that quietly trusts" | Interactive | A fast clock beats a later write | Ch 22 line 43 | 2 | M |
| 22.2 | "Efficiency is a second trade" | Interactive | One value crossing a grid and a star, hop by hop | `broadcast.go`; Maelstrom's grid | 2 | L |
| 23.1 | "That gives two rules you can test" | Interactive | Pick what two reads returned: allowed or not | Ch 23 lines 9 to 14 | 3 | M |
| 23.2 | "Sequential consistency lets a read be stale" | Interactive | Which past totals a node may still read | Ch 23; Maelstrom's `service.clj` | 2 | M |
| 23.3 | "The weak spot is the coordinator" | Interactive | Two opposite decisions that look the same to a shard | Ch 23 lines 88 to 91 | 2 | M |
| 23.4 | "Raft, the algorithm in the lab, in a few steps" | Interactive, upgrade | The cut, the vote, the no-op, the replaced entry | Ch 23 lines 110 to 113 | 3 | M |
| 24.1 | "Your write-up answers them in one page per paper" | Static | Which paper's system runs on which | Ch 24's sections | 2 | S |
| 24.2 | "tagged with vector clocks" | Interactive | Two carts, their clocks, and when they conflict | Ch 24 line 60; Dynamo paper 4.4 | 3 | L |
| 24.3 | "Commit wait turns that into ordering" | Interactive, upgrade | The wait switched on and off, for any clock age | `node.go`, `truetime.go`, `truetime_test.go` | 2 | M |
| Map | The part page | Interactive | One data system, and the chapter that explains each part | The chapters | 2 | M |

### Existing pictures

| File | Verdict | Fix |
| --- | --- | --- |
| `ch15-two-limits.png` | Fine, near its words | None |
| `ch16-log-store.png` | Misleading: Compaction's arrow comes from `000001.seg` alone. The code rewrites every segment older than the newest and renames the result over the newest of them, `000002.seg` (`kv.go`, `compact`'s TODO) | A bracket around both full segments into Compaction, whose text becomes "Rewrites both into 000002.seg". Say that the writer goroutine runs it; now it sits under "On disk" as if it were a file |
| `ch17-data-shapes.png` | Fine | Add the quiet line that the shaded names are copies; it's now a footnote of one column |
| `ch18-round-trip.png` | Right. The red box's last line is a citation, "DDIA Figure 4-7", where the reader looks for the result | Replace it with "for every client"; the text already cites the figure |
| `ch19-read-router.png` | Right, but one moment only, so neither anomaly is visible | Upgrade: 19.3 |
| `ch20-ring.png` | Right. Its side text speaks of "a fifth node" beside a ring whose new node is the fourth; no control for the idea the next table is about, points per node | Upgrade: 20.1 |
| `ch21-write-skew.png` | Right. "3. commit" floats between the two COMMIT boxes | Upgrade: 21.3 |
| `ch22-fencing.png` | Time isn't to scale, though it has a time axis and a labeled "15 s". At the pause's scale (38 px a second), the lease ends 6 s after its grant and 4 s into the pause; line 51 says a 10-second lease with 5 seconds left | Move "lease expires" to a third of the way into the pause and the grant 10 s before it, or drop "15 s" |
| `ch23-raft-lock.png` | Right. "never commits" sits in n1's index 9 column, so it reads as entry 9 | Upgrade: 23.4 (put the words under entry 8) |
| `ch24-commit-wait.png` | Right, and to scale (56.7 px a ms; I recomputed every number). Dense on first sight | Upgrade: 24.3 |

## Part IV: Chapters 25 to 39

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
| 33.1 | "Three ways to sell each seat once" | Interactive | Two buyers, one seat left: where the second waits, and what it then sees | `naive.go`; ref `sell.go`; PostgreSQL's Read Committed | 3 | M |
| 33.2 | "A hold in Postgres that ends by itself" | Interactive | How a takeover loses a gate token, and the sweep doesn't | Ch 33 lines 108-118; `TestGateKeepsEveryToken` | 2 | M |
| 34.1 | "Here is a day in the lab" | Interactive | Five transfers; what we have always equals what we owe | Ch 34's table, lines 86-94 | 3 | M |
| 34.2 | "The payment's states only move forward" | Interactive | Deliver webhooks in any order, twice: same ending | Ch 34 lines 134-143; ref `payments.go` | 2 | M |
| 34.3 | "it takes its locks in the order they do" | Static | Everyone locks left to right, so no circle forms | Ch 34 line 170; ref `reconcile.go` | 2 | S |
| 35.1 | "TF, how much the repeats count" | Interactive | BM25's curve bending under two sliders, `k1` and `b` | Ch 35 line 109; Lucene's formula | 3 | M |
| 35.2 | "A trie that keeps the top completions at each node" | Interactive | Each letter reads one ready list; one search updates a whole path | `TestSuggest` in the lab | 2 | M |
| 35.3 | "Why nothing is lost" | Interactive | One write slid past the mark and the snapshot, in both orders | Ch 35 lines 199-205; ref `search/store.mjs` | 3 | M |
| 36.1 | "The store remembers every part it has received" | Interactive | A cut-off upload resumes by asking the store | `client.mjs`, `uploads.mjs`, the resume test | 2 | M |
| 36.2 | "Two details make signed URLs cache well" | Interactive | One image, five requests: which check or cache answers each | `nginx-edge.conf.template`; `signing.mjs`'s comment | 3 | M |
| 37.1 | "A window can be cut four ways" | Static | Tumbling, hopping, sliding and session windows, side by side | Ch 37 lines 95-100 | 2 | S |
| 37.2 | "Watermarks: when is a window done?" | Interactive | Ten clicks out of order, the watermark's staircase, who's dropped | `stream.go`'s rules; run on the reference | 3 | L |
| 37.3 | "Neither engine is wrong" | Interactive | The same clicks, with a watermark that moves less often | Ch 37 lines 129-131 | 2 | S |
| 37.4 | "Processing those events twice is harmless inside the engine" | Interactive | Crash, restore, replay: an upserting sink against an appending one | Ch 37 lines 119-125; `stream.go` | 2 | M |
| 38.1 | "A database driver has timeouts of its own" | Static | One query cut into stages, with the timer over each | Ch 38 lines 57-74; node-postgres's docs | 2 | S |
| 38.2 | "It has three states" | Interactive, in the existing picture | The breaker opening, probing and closing as calls end | `createCircuitBreaker`'s comment; ref `resilience.mjs` | 2 | M |
| 38.3 | "an order that makes each one useful" | Static | Four patterns nested, and what each one stops | `resilient` in the starter | 2 | S |
| 38.4 | "Burn rate over two windows" | Interactive | When a page starts and stops, with one window and with two | Ch 38 lines 187-208; ref `slo.mjs` | 3 | M |
| Map | The part's page | Interactive | The notes app grows services around one stream of events | The labs' files | 2 | M |

### Existing pictures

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
| `ch33-sale-path.png` | Right against the text and code. | Small: "Sweeper" stands in the row like a fourth step after Confirm, with no arrow. Add a dashed arrow from Hold, labeled "if it runs out or is released". |
| `ch34-top-up.png` | Fine: both transfers sum to zero, and the fee is 88. | None. |
| `ch35-reindex.png` | Right, but it shows the parts, not why the order matters (35.3 does). It sits after the paragraph that needs it. | Move it up to follow step 3 of the list (line 203). Add a quiet line, such as "Numbers give the order". |
| `ch36-media.png` | **Wrong by omission, and one label is adrift.** The app has no line to the store, though it starts, lists and completes the upload there (lines 23 and 25). "4. read, write thumbs" floats beside "on a miss", far from the worker's arrow, which points one way though the worker reads too. | Add an arrow from Notes app down to Object store, "start, list, complete: no bytes". Put label 4 under the worker's arrow, and give that arrow two heads. Add a quiet line. |
| `ch37-mapreduce.png` | Right; file names match `IntermediateName`. | None needed. A quiet line could say what the dashed arrows are (the coordinator hands out tasks). |
| `ch38-breaker.png` | States and labels are right, the drawing is broken: "after openMs" ends in empty space above Half-open, that box's bottom border is cut off, and "probe fails" touches the frame. | Upgrade in place (38.2). If it stays static, fix those three. |
| `ch39-shared-notes.png` | **Misleading label:** "commit, ack" sits on the arrow to Postgres, but the ack goes to the editor, after the commit (`designs/shared-notes.md`, "Typing"). It also touches both boxes. No arrow returns to the editors, so they never seem to get each other's edits. | Label that arrow "commit". Make the editors' arrows two-headed, with one label, "edits in; ack and others' edits out". |

## Part V: Chapters 40 to 47

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 40.1 | Tokens, "Encoding a new text replays the merges" | Interactive | Six words shrink from 31 tokens to 10, one merge at a time | `labs/ch40-llm/bpe.mjs`; its reference | 3 | M |
| 40.2 | Sampling, after the settings table | Interactive | One list of next words under temperature, top-k and top-p | Ref `sampling.mjs`; this book's word counts | 3 | M |
| 40.3 | "Two numbers describe a model's speed" | Interactive | Reading time against writing time, as prompt and answer grow | Ch 40 lines 27 to 28 | 2 | M |
| 41.1 | "Streams are where Chapter 40's warning comes due" | Interactive | Bytes cut into chunks, decoded alone and with memory | `starters/ch41/test`; Break it 1 | 2 | M |
| 41.2 | The chapter's picture, line 119 | Interactive, in the existing picture | Pick how the call goes; see what the browser gets | `starters/ch41/ai/ask.mjs` | 2 | M |
| 41.3 | "The lab's budget works like a hotel's hold" | Interactive | Worst cases held, then settled small; a fourth question refused | Ch 41 line 149; ref `ai/budget.mjs` | 3 | M |
| 42.1 | "The cosine of the angle is the dot product divided" | Interactive | Two vectors, three measures; length fools two of them | Ch 42 line 44; ref `vectors/math.mjs` | 3 | M |
| 42.2 | "Three numbers tune it" | Interactive | A graph search that gets stuck, until `ef_search` grows | HNSW paper, algorithm 2 | 3 | L |
| 42.3 | Filtering, "The notes app searches one owner's notes" | Static | The filter comes after the index, so few rows survive | Ch 42 line 116; ERRATA line 172 | 2 | S |
| 42.4 | "RRF, worked" | Interactive | Two ranked lists merge; a slider for k | Ref `vectors/hybrid.mjs` | 2 | M |
| 43.1 | "The overlap in fixed-size chunking" | Interactive | A sentence slid across the cuts, with and without overlap | Ref `rag/chunk.mjs` | 2 | M |
| 43.2 | "A *cross-encoder* reads the question and one passage" | Static | Two models read apart, against one that reads both | Ch 43 lines 71 to 73 | 3 | S |
| 43.3 | "Step 6 also shows how to choose `minScore`" | Interactive | Best scores on a line, and a threshold to move | Ch 43 lines 91 to 111 | 2 | M |
| 44.1 | Scoring retrieval, after the table | Interactive | Mark the right passages in a ranked list; three scores | Ref `evals/metrics.mjs` | 3 | M |
| 44.2 | "Kappa is 1 for perfect agreement" | Interactive | Kappa as the share of the way from chance to perfect | Ref `evals/agreement.mjs` | 3 | S |
| 45.1 | "**Structured output.**" | Interactive | Which next pieces a schema bans, and what it still allows | `starters/ch45/finetune/form.mjs` | 2 | M |
| 45.2 | "The input reaches the output two ways" | Interactive | Two thin matrices fill a whole grid, rank by rank | Ch 45 line 77 | 2 | M |
| 45.3 | The knowledge task's table | Chart | Each model's right answers, without and with sources | Ch 45 lines 180 to 186 | 2 | S |
| 46.1 | "A run ends when the model answers" | Interactive | Every step reads the whole conversation again | Ch 46 line 56 | 2 | M |
| 46.2 | "A run must survive between the request" | Interactive | Two tabs, an old tab and a crash meet one row | Ref `agent/runs.mjs` | 3 | M |
| 46.3 | "Simon Willison names the dangerous combination" | Interactive | A door code's way out, and three links to cut | Ch 46 line 98; `agent/fixture.json` | 2 | M |
| 46.4 | "The handshake opened a session" | Interactive | Host, client and server, and what each revision sends | Ch 46 lines 153 to 183 | 2 | M |
| 47.1 | "The lab redacts by pattern" | Interactive | A placeholder split across tokens, held until whole | Ref `ship/redact.mjs` | 2 | M |
| 47.2 | "Is the answer supported?", after the five rules | Interactive | One sentence at a time through the grounding rules | Ref `ship/grounding.mjs` | 3 | M |
| 47.3 | "A model that hangs is worse" | Chart | Where 52, 10 and 40 seconds went, and which breaker was open | Ch 47 lines 133 to 138 | 2 | S |
| Map | The part page | Interactive | One question's path, growing a chapter at a time | Each chapter's "What the lab builds" | 2 | M |

### Existing pictures

| File | Verdict | Fix |
| --- | --- | --- |
| `ch40-loop.png` | Right | None needed. It lacks a quiet line; optional: "Prefill happens once; the blue box then runs once per token." |
| `ch41-ask.png` | Right: statuses, retries and settling match `ai/ask.mjs` | Upgrade in place: see 41.2 |
| `ch42-hnsw.png` | **Wrong.** An HNSW node exists on every layer below its top one, and line 86 says every vector is in the bottom layer. Measured from the pixels: six of layer 1's seven nodes (x = 406, 547, 707, 848, 990 and 1220) have no node under them on layer 0; only 1113 does. Layer 2's first node (441) isn't on layer 1 | Line the columns up: every layer 2 x also on layer 1, every layer 1 x also on layer 0. Also, "every vector, up to 2m links each" touches layer 0's first circle: break it in two lines. Shorten the diamond's label to "the query"; 42.2 takes over `ef_search` |
| `ch43-rag.png` | Right, readable, well placed | None. "nothing spent" means no chat-model tokens, as line 157 explains |
| `ch44-evals.png` | Right | Optional: a title that states the finding, "The judge grades every answer, and your labels grade the judge" |
| `ch45-lora.png` | Right: 8 × (1,152 + 6,912) = 64,512, 0.81% of W | None. 45.2 answers a different question |
| `ch46-agent-loop.png` | Right against `agent/loop.mjs` | None |
| `ch47-answer-path.png` | Right order (re-rank, screen, choose, reserve) against `ship/routes.mjs` | "above the threshold" should be "at or above the threshold" (`selectEvidence` keeps a score equal to `minScore`). The sentence under it is off: see Text errors |

## Part VI: Chapters 48 to 54

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 48.1 | "Broadcasting lets arrays of different shapes combine" (34) | Interactive | Three subtractions from one table, one silently wrong | NumPy's broadcasting rules; computed | 3 | M |
| 48.2 | "Its gradient follows from the chain rule" (95) | Interactive | A line's errors on the left, the loss's slope on the right | `mse`, `mse_grad` | 3 | M |
| 48.3 | "A model with many weights has a curvature for every direction" (167) | Interactive | A path down a narrow valley, by learning rate and scaling | Lines 165 to 194; computed | 3 | M |
| 48.4 | "Each row pushes its true class's score up" (235) | Interactive | Probabilities minus the label, as pushes on three scores | `softmax`, `cross_entropy_grad` | 2 | M |
| 49.1 | "Each message gets a score `z = x @ w + b`" (85) | Interactive | One message, word by word, to a probability of spam | The lab's trained model | 3 | M |
| 49.2 | "A model gives scores; a product needs a yes or no" (128) | Interactive | A threshold sliding over real scores, trading precision for recall | The lab's validation and test scores | 3 | M |
| 49.3 | "the classic U of bias against variance" (155) | Chart | Training loss against held-out loss, by penalty | Table at 145; training loss measured | 2 | S |
| 49.4 | "Three leaks" (159) | Interactive, in the existing picture | Where each leak crosses from the test set | Lines 161 to 165 | 2 | M |
| 50.1 | "keep the split that lowers the squared error the most" (41) | Interactive | A threshold sliding over eight points, and each gain | `best_split` | 3 | M |
| 50.2 | "fit a small tree to the *residuals*" (80) | Interactive | Boosting tree by tree: what's left, and what's added | `fit_boosting` | 3 | M |
| 50.3 | "k-means picks k centers" (140) | Interactive | Assign, move, repeat, and one start that gets stuck | `assign`, `lloyd`, `inertia` | 2 | L |
| 51.1 | "The activation is what makes depth worth anything" (20) | Interactive | ReLUs adding bends until they follow a curve | Computed | 3 | M |
| 51.2 | "applying the chain rule at each node" (31) | Interactive, in the existing picture | The backward pass, one node and one local slope at a time | `scalar.py` | 2 | M |
| 51.3 | "Two rules make it correct" (35) | Interactive | A value used twice: right, too early, and overwritten | `Value.backward` | 3 | M |
| 51.4 | "the outputs shrank a thousandfold or more by layer 9" (102) | Chart | Signal and gradient at each of nine layers | `experiments.py depth` | 2 | S |
| 52.1 | "Slide it one pixel and repeat" (46) | Interactive | A 3 by 3 kernel over an edge, with padding and stride | `conv2d`, `out_size` | 3 | M |
| 52.2 | "each unit depends on a 32-by-32 region" (90) | Static | How far each layer sees in the image | `SmallCNN`; computed | 2 | S |
| 52.3 | "an image's answer depends on which other images share its batch" (111) | Interactive | One image, two batches, two modes | Line 107; PyTorch's `BatchNorm2d` | 2 | M |
| 52.4 | "In practice the rate changes during training" (161) | Chart | Four learning-rate schedules and what each scored | `warmup_cosine`; table at 177 | 2 | S |
| 53.1 | "Attention lets each position gather information" (24) | Interactive | One query, its scores, weights and blend, by position | `attention`, `causal_mask` | 3 | M |
| 53.2 | "A *causal mask* sets the score of every later position" (37) | Interactive | Who sees what, and the token each must predict | Lines 18 and 37 | 2 | S |
| 53.3 | "Run naively, each step recomputes every earlier position" (154) | Interactive | Generation with and without a KV cache, past the window | `generate` | 3 | M |
| 53.4 | "**Reshape straight to heads.**" (419) | Static | A right split and a wrong one, number by number | `split_heads` | 2 | S |
| 54.1 | "So the lab splits by time, … into three windows" (22) | Static | What trains on which window, twice | `pipeline.py` | 3 | S |
| 54.2 | "Picture the ratings as a table" (58) | Static | Two thin tables giving every cell a score | Line 58's numbers | 2 | S |
| 54.3 | "In-batch negatives, corrected" (77) | Interactive | One row of a batch: raw, divided by 0.1, corrected | `in_batch_loss` | 3 | M |
| 54.4 | "The *population stability index* (PSI)" (200) | Interactive | Shares moving between bins, and what each adds | `psi`, `status` | 2 | M |
| Map | The part page | Static | The recommender, and the chapter behind each piece | The chapters | 2 | S |

### Existing pictures

| File | Verdict | Fix |
| --- | --- | --- |
| `ch48-learning-rate.png` | Right: I measured the steps against factors 0.5, -0.5 and -1.2. It sits after the eigenvalue paragraph (167), but it draws the easing paragraph (165). | Move it up, to follow line 165. 48.3 then takes its place. |
| `ch49-workflow.png` | Right. Its red line of "leaks to avoid" is a list, not a picture. | Upgrade in place: 49.4. |
| `ch50-tree.png` | Right: a rerun gave the same thresholds (5.037, 3.126, 6.818), counts and means. | None beyond the connectors and the quiet line. |
| `ch51-graph.png` | The numbers are right. `∂L/∂x` appears in all six boxes, and the book never defines the sign: no chapter of Part VI's text contains "∂". The rule at the bottom is easy to miss. | Upgrade in place: 51.2. At least add to the quiet line: "∂L/∂x is how fast L changes with x." |
| `ch52-im2col.png` | Right, readable, next to its words. | None beyond the connectors and the quiet line. |
| `ch53-block.png` | Right against `model.py`. The two layer norms are grey like the block behind them, and grey now means "waiting". | White fill for the two layer norms. |
| `ch54-stages.png` | Two faults. The batch pipeline "trains the sources", with one arrow, to Two towers; it also trains the factorization and the ranker (`pipeline.py`, `fit_stage` and `train_ranker`). And "seen, counts" enters Union, though the counts are Popularity's score (`recommend_for`'s docstring in `serve.py`). | Box text: "trains both models and the ranker, and builds the store". Label that arrow "seen movies" only, and add an arrow "counts" from the store to Popularity. |

## Part VII: Chapters 55 to 60

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 55.1 | "High-level policy, such as" (dependency inversion) | Static | The call goes down to storage; the dependency turns to point up | Ch 55 line 196; `ArchitectureTest` | 3 | S |
| 55.2 | "`ExpressOrderProcessor` extends `OrderProcessor`" | Interactive | One edit in the parent, and the subclass's price is never asked for | The lab's legacy classes; Break it 1 | 2 | M |
| 56.1 | "The last row is the opposite trade" | Static | The same grid cut by kind, or by operation | Ch 56 lines 25 to 45; `Channel`, `Result` | 2 | S |
| 56.2 | "The recursion choice is the subtle one" | Interactive | Two listeners, two events: delivered at once, or queued | `EventBusTest`; ref `EventBus` | 3 | M |
| 56.3 | The decorator order table | Interactive | One message through three layers, in each order, and its token | `NotifierTest`; ref decorators, run | 3 | M |
| 57.1 | "`Object.wait()` and `notify()` are the same idea" | Interactive | One condition: the signal wakes the wrong thread, and everyone sleeps | Ch 57 line 54; run with a real `ReentrantLock` | 3 | M |
| 57.2 | The x86 and ARM table | Interactive | The order you wrote, and an order another core may see | Ch 57 lines 170 to 183; `litmus/` | 3 | M |
| 57.3 | "Happens-before is transitive" | Interactive | The chain from the message's write to its read, and what breaks it | JLS 17.4.5; Ch 57 lines 189 to 198 | 2 | S |
| 57.4 | "A **ring buffer** is an array used in a circle" | Interactive | Two counters that only grow, over four slots used again and again | Ch 57 line 235; `SpscRing`, `RingTest` | 3 | M |
| 58.1 | "**The State pattern.**" (the fare gate) | Static | The fare gate as a state diagram, with the five words on it | Ch 58 lines 49 to 121 | 2 | S |
| 58.2 | "LOOK is what most real elevators do" | Interactive | One car's whole trip, floor by step, under three rules | The spec; `ElevatorTest`; ref `Car`, run | 3 | M |
| 58.3 | "Dispatch needs a cost for each car" | Interactive | Three cars, one call, and what each would cost | The spec; `ElevatorTest` line 223; ref cost, run | 2 | M |
| 59.1 | The table of locks | Interactive | Four buyers at once: who waits, for each size of lock | Ch 59 lines 36 to 41 | 2 | M |
| 59.2 | "**Holds that expire.**" | Interactive | A clock steps back, and an expired hold comes back to life | The spec; `BookingTest` line 124; ref, run | 2 | M |
| 59.3 | "The second rule is the **largest remainder method**" | Interactive | Whose share lost the most, and who gets the last cents | Ch 59 line 56; ref `Splits`, run | 2 | S |
| 60.1 | "Rate limiting in one process", after its table | Interactive | A burst, then a steady stream: bucket against log | Ch 60 lines 41 and 42; ref limiters, run | 2 | M |
| 60.2 | "Periodic tasks come in two kinds" | Interactive | One slow run, then fixed rate against fixed delay | `SchedulerTest` lines 200 to 250; ref, run | 2 | M |
| 60.3 | "**One drain per subscriber at a time.**" | Interactive | A message lands between "empty" and "done", and nobody comes | Ch 60 line 80; `BrokerTest` line 220 | 3 | M |
| Map | The part page | Static | Three chapters of parts, then nine builds, and what each leans on | The chapters | 2 | S |

### Existing pictures

| File | Verdict | Fix |
| --- | --- | --- |
| `ch55-design.png` | Right, readable | Darker arrows. The quiet line could add that the data types in `shop.model` are left out, since the title says "every dependency" and `Checkout` uses them (`ArchitectureTest` line 55) |
| `ch56-chain.png` | Right but for one label | `RateLimited`: "one token per message, per user" should be "one token per normal message, per user". Urgent ones take none (chapter line 81; ref `RateLimited.send`). Darker arrows |
| `ch57-ring.png` | Right | Orange is a second accent, and reads as a warning on a correct step. Use blue for one pair and a dark line for the other, keeping the numbers. Arrows 1 and 4 are too faint |
| `ch58-elevator-design.png` | Right, and correctly placed after the timer | Darker arrows |
| `ch58-vending-states.png` | Right against the spec | "tap: card approved (the follow-up)" sits directly under the quiet line and reads as a third title line. Add about 24 px of space above it. Darker arrows |
| `ch59-booking-hold.png` | One label is wrong | HELD says "no one else can hold or book its seats", but the owner can't hold them again either (spec, chapter lines 240 and 241; `BookingTest.aHoldIsAllOrNothing`: "the same user can't hold a seat twice either"). Write "no one can hold its seats again". Also, "the clock reaches expiresAt" is split by its own arrow and touches the Expired box: put it on one side |
| `ch60-queue-worker.png` | Right | It has no quiet line. Add one: "Blue is the queue. A caller returns as soon as its work is in it." Darker arrows |

Most of these older pictures draw their arrows in the axis grey, which the house style now keeps for boxes: move them to `--cds-text-secondary` whenever one is touched.
