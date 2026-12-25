# Part III: where a picture would help (Chapters 15 to 24)

Read on 2026-12-25. `book/` files are `book/part-3-how-systems-scale/`; line numbers are that day's. "Ref" is `refsol/solutions/labs/`. **Upgrade** means the chapter's existing widget changes in place (same widget id), so the chapter gains no second drawing. My scratch checks are in `find/part3-scratch/` (`ring.mjs`, `check.mjs`, `lsm.mjs`, `grid.mjs`, `calc.mjs`).

## Table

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

## Existing pictures

All ten are right against the text and the code unless noted. They predate the house style: 18, 19, 21 and 22 use green for success, 20 a color per node, and 15, 16, 18, 19, 21, 22 and 24 draw arrows in the axis grey, too faint for lines that carry meaning.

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

## Chapter 15

### 15.1 · Two goroutines, one counter (rank 2, interactive, M)

- **Where:** "Goroutines, and why Go needs locks", after the list under "That's the difference from Chapter 14's event loop." (line 26), so after line 30.
- **Why words struggle:** years of one JavaScript thread say a line runs whole. "Both read 5, both write 6" passes too fast to unlearn that.
- **Title:** "Two increments, one result: the second write erases the first". **Quiet line:** "`n++` is three steps. The numbers give the order in which they ran."
- **What it shows:** columns Goroutine A and B, each with *read n*, *add 1*, *write n* and the value it holds; between them the shared `n`, from 5. Buttons **A's next step**, **B's next step**, **Start again**; switch **No lock / With a mutex**. With the mutex, the other column says "waiting for the lock" and its button is off.
- **First state:** no lock, finished: A reads 5, B reads 5, A writes 6, B writes 6. Result: "n is 6 after two increments. One is lost."
- **Facts:** lines 26 and 28. `step(state, who)`: of the 20 possible orders, only the 2 where one goroutine finishes first give 7; with the mutex, all do.
- **Beside it:** "Use **A's next step** and **B's next step** to find an order that gives 7. Then turn on **With a mutex**."
- **Leave out:** the Check's 1,000 loops and `atomic.Int64`.

### 15.2 · The channel that counts (rank 2, interactive, M)

- **Where:** "Two limits between a request and Postgres", after "The limit is a buffered channel of `max` slots" (line 47).
- **Why words struggle:** a newcomer expects a channel to carry data. Here nobody reads the messages: a full buffer *is* the limit, and "sending takes a slot" sounds backwards.
- **Title:** "A full channel is a full house: the next request waits, then gets a 503". **Quiet line:** "A limit of 3, so a buffer of 3. Sending fills a place; receiving empties one."
- **What it shows:** three places holding request numbers; rows "Waiting to send" and "Turned away". Buttons **A request arrives**, **One finishes** (the first waiter takes its place), **100 ms pass** (every waiter gets a 503), **A waiting client hangs up**, **Start again**.
- **First state:** 2, 3 and 4 inside, 5 waiting, 6 turned away. Result: "3 in flight, 1 waiting, 1 refused".
- **Facts:** lines 43 and 47; `starters/ch15/go/limit.go` lines 9 to 19. Blocked senders are served in order (Go's `runtime/chan.go`: confirm). Unlike Chapter 4's pool picture, waiting ends here.
- **Beside it:** "Fill the channel with **A request arrives**, then decide what happens first: **One finishes**, **100 ms pass** or **A waiting client hangs up**."
- **Leave out:** Go code, and the order of the two `select`s (Check 4).

## Chapter 16

### 16.1 · Where a write is when the power goes (rank 2, interactive, M)

- **Where:** "Durability", after "A process crash doesn't. The page cache belongs to the kernel" (line 38).
- **Why words struggle:** `write()`, page cache, `fsync`, `kill -9` and a power cut are five new things in three paragraphs. The likely mistake: "crash" means one thing.
- **Title:** "kill -9 loses nothing; a power cut loses what isn't on the disk yet". **Quiet line:** "Each record is shown in every place that holds it."
- **What it shows:** three boxes: your program, the kernel's page cache, the disk. Buttons **Put**, **fsync**, **Wait 35 s**, **kill -9**, **Power cut**, **Start again**. A Put lands in the page cache; `fsync` and the wait copy it all to disk; `kill -9` empties the first box; a power cut empties two. Then: "A fresh Open finds: …".
- **First state:** k1 to k5 written, k1 to k3 on disk. Result: "kill -9 now loses 0 records. A power cut can lose 2: k4 and k5."
- **Facts:** lines 36, 38 and 40; 35 s is the 30 s age plus the 5 s wake-up. Function: `after(event, cache, disk)`.
- **Beside it:** "Write with **Put**, sync some with **fsync**, then compare **kill -9** with **Power cut**."
- **Leave out:** the drive's own cache (the Mac note covers it), and times per Put.

### 16.2 · A crash in the middle of compaction (rank 3, interactive, M)

- **Where:** "Compaction, and a crash in the middle", inside "A crash before step 2 leaves the old segments whole" (line 62), split before "The lab's crash test kills a copy of itself".
- **Why words struggle:** two files, a temporary one, a rename, a delete and a replay order, all in the head. The likely mistake: a tombstone with nothing older to delete is waste.
- **Title:** "Drop the tombstone, and a crash brings the deleted key back". **Quiet line:** "Open replays segments oldest first, so the last record of a key wins."
- **What it shows:** `000001.seg`: gone = v1, keep = v1. `000002.seg`: keep = v2, gone deleted. The compacted file, first as `000002.seg.compact`. Right, the index Open builds. Buttons **Crash before the rename**, **after the rename**, **after the deletes**; switch **Keep tombstones / Drop them**.
- **First state:** after the rename, dropped: `000001.seg` is still there, the new `000002.seg` holds only keep = v2, and the index says gone = v1, red, "came back". The other five combinations are right.
- **Facts:** lines 56 to 62; `kv.go`, `compact`'s TODO; `kv_test.go` line 396. `compact(segments, keep)` and `open(segments)`; I ran all six.
- **Beside it:** "Choose where to **crash**, then switch to **Keep tombstones**."
- **Leave out:** the fsyncs, and code.

### 16.3 · Where an LSM-tree looks for a key (rank 3, interactive, L)

- **Where:** "LSM-trees: segments kept in order", after "Writes can't arrive sorted, so they first go into a memtable" (line 72).
- **Why words struggle:** memtable, skip list, log, SSTable, Bloom filter and false positives in one paragraph. The likely mistake: a read searches every file.
- **Title:** "A read stops at the first place that has the key". **Quiet line:** "Newest at the top. d2 is the second value of d. This memtable is flushed at four keys."
- **What it shows:** the memtable (h2 e1) and its log; table 2 (a1 c1 d2 k1); table 1 (b1 d1 f1 h1); each table's filter. Buttons **Get d**, **Get f**, **Get h**, **Get z**, **Put the next key**, **Compact**.
- **First state:** Get f: memtable, no; table 2's filter, "not here", skipped; table 1, "probably", read: f1. Result: "1 file read, 1 skipped".
- **Then:** puts of c2 and f2 flush table 3 (c2 e1 f2 h2). Compact leaves a1 b1 c2 d2 e1 f2 h2 k1.
- **Facts:** lines 66 to 74. `put`, `get`, `compact`: I ran every value above. This filter is exact, so say "a real filter's 'probably' is wrong about 1 time in 100".
- **Beside it:** "Follow **Get f** past the table that doesn't have it. Then **Put the next key** until the memtable is full, and **Compact**."
- **Leave out:** code (Hard problems 2 and 3), tombstones, levels.

### 16.4 · A table of dead slots (rank 2, interactive, M)

- **Where:** "B-trees: pages updated in place", after "The first 10,000 were heap-only tuple updates" (line 104).
- **Why words struggle:** the chapter's densest paragraph. That 40 KB of slots take 280 KB, and that VACUUM frees them without shrinking anything, both sound wrong.
- **Title:** "One live row, 35 pages: they ran out of slots, not space". **Quiet line:** "Each update leaves a dead 4-byte slot. An 8 KB page has room for 291."
- **What it shows:** 35 small page squares; one page enlarged, slots along one edge, the rest empty: "291 slots: 1,164 bytes of 8,192". Slider **Updates**, 0 to 10,000; switch **n has no index / n is indexed**; buttons **VACUUM**, **VACUUM FULL**.
- **First state:** 10,000, indexed. Result: "35 pages, 280 KB. The live row is in the last one."
- **States:** no index, 1 page. VACUUM: slots reusable, still 35 pages. VACUUM FULL: 1 page.
- **Facts:** lines 97 to 104. `pages = floor(updates / 291) + 1`, a model: say so, with the measured 35 to 37.
- **Beside it:** "Drag **Updates** with and without the index, then try **VACUUM** and **VACUUM FULL**."
- **Leave out:** when the size matters (Check 5).

## Chapter 17

### 17.1 · One partition, already sorted (rank 3, interactive, M)

- **Where:** "Wide-column: one table per query", between the `notes_by_tag` code (lines 76 to 86) and the existing picture (line 88).
- **Why words struggle:** SQL-looking tables hide that a partition key is a *place*. The likely mistake: any column can go in the `WHERE`.
- **Title:** "Name the partition, and the answer is the top of one list". **Quiet line:** "Rows sit in partitions by tag, newest first. Blue rows are the ones read."
- **What it shows:** two partitions, for example on two machines. db: 12:04 n5 Ada, 12:03 n2 Grace, 12:03 n4 Grace, 12:01 n1 Ada. ops: 12:03 n2 Grace, 12:02 n3 Ada. Buttons **The newest 2 tagged db**, **The newest 2 tagged ops**, **Every note by Ada**.
- **First state:** the first. Result: "1 partition asked, 2 rows read, nothing to sort".
- **Ada:** n5, n1 and n3 are scattered over both. Result: "No partition named, so Cassandra refuses". With `ALLOW FILTERING` it would read all 6 rows to find 3.
- **Facts:** lines 71 to 86; `labs/ch17-data-models/store_test.go` lines 133 to 138, the existing picture's rows.
- **Beside it:** "Compare **The newest 2 tagged db** with **Every note by Ada**: only one says where to look."
- **Leave out:** the table that would serve Ada (Check 2, Step 3), and a key without `note_id` (Break it 2).

### 17.2 · Wide-column is still a row store (rank 2, static, S)

- **Where:** same section, after "One name trips people up: wide-column is not column-oriented." (line 97).
- **Why words struggle:** the two names sound alike and mean opposite layouts, a mistake that survives into design reviews.
- **Title:** "The same nine values on disk: row by row, or column by column". **Quiet line:** "The query counts notes per author. Blue is what it needs; the dashed line is what it reads."
- **What it shows:** a 3 by 3 table (id, title, author): n1 one Ada, n2 two Grace, n5 five Ada. Then two strips of nine cells. By row, the authors are cells 3, 6 and 9, and the dashed line spans all nine: "Postgres, Bigtable, HBase, Cassandra". By column, they're the last three, and it spans those: "Column stores, for analytics".
- **First state:** the only one. Bold line: "9 values read, or 3".
- **Facts:** line 97; DDIA page 95-99; values from `store_test.go` lines 134 to 138. Counts only, no sizes or speeds.
- **Beside it:** "Here is one small table laid out both ways, with a query that needs a single column."
- **Leave out:** compression, which the text doesn't teach.

## Chapter 18

### 18.1 · Seven bits at a time (rank 3, interactive, M)

- **Where:** "Protobuf on the wire", after "`0a` is field 1 with wire type 2" (line 58), just under the dump with `80 a4 a7 da 06`.
- **Why words struggle:** "7 bits per byte, the low bits first, with the top bit set on every byte but the last" is three rules in one clause. Chapter 10's picture shows one-byte values only.
- **Title:** "A varint spends one bit of each byte on 'more to come'". **Quiet line:** "The number in binary, cut into sevens from the right, then sent lowest group first."
- **What it shows:** row 1, the number in binary, in groups of seven, each with its own letter; row 2, the bytes: a leading bit (blue; 1, more follows; 0, last), then a group, then its hex. Slider **Number**, 0 to 20,000; button **The note's time: 1,800,000,000**.
- **First state:** 300: `10 0101100` becomes `1 0101100`, `0 0000010`. Result: "300 is `ac 02`: 2 bytes".
- **Facts:** lines 37 and 49; protobuf's encoding guide. `varint(n)`: 127 = `7f`, 128 = `80 01`, 16,383 = `ff 7f`, 16,384 = `80 80 01`, 1,800,000,000 = `80 a4 a7 da 06`.
- **Beside it:** "Drag **Number** past 127 and 16,383, where a byte is added, then find **The note's time** in the bytes above."
- **Leave out:** negative numbers (Hard problem 5) and the reading loop (Hint 1).

### 18.2 · Found by number, found by name (rank 2, interactive, M)

- **Where:** same section, after "Two rules follow from the bytes. A name never travels" (line 60).
- **Why words struggle:** the next table has eight changes and three readers, and its binary and JSON columns often disagree. One picture gives the rule behind both.
- **Title:** "Binary finds a field by its number, JSON by its name". **Quiet line:** "What an old client sent, read by code with a new schema."
- **What it shows:** left, the old data twice: `12 07 45 6e 67 69 6e 65 73` ("field 2: Engines") and `{"title":"Engines"}`. Middle, the new schema's line. Right, what each reader gets. Buttons **No change**, **Rename** (`headline = 2`), **Renumber** (`title = 7`), **Reuse the number** (`color = 2`, title deleted).
- **First state:** Rename. Binary: headline = "Engines". JSON: "title" is unknown: an error, or dropped. Result: "Safe for binary, breaks JSON".
- **Others:** Renumber: binary, no title; JSON, title = "Engines". Reuse: binary, color = "Engines", wrong and silent; JSON, unknown key.
- **Facts:** lines 49 to 75. `readBinary` looks up 2, `readJson` "title".
- **Beside it:** "Try **Rename** and **Renumber**: each breaks the reader the other one spares."
- **Leave out:** the `json_name` syntax and `reserved` (Hint 3, Check 5).

### 18.3 · Bytes with no labels (rank 2, interactive, M)

- **Where:** "Avro: names instead of numbers", after "Avro, from the Hadoop world, has no field numbers at all." (line 89).
- **Why words struggle:** two schemas applied to one record. The likely mistake: the reader decodes with its own.
- **Title:** "The writer's schema cuts the bytes; the reader's picks by name". **Quiet line:** "Nothing in the bytes says where a field starts or what it's called."
- **What it shows:** a strip: `0e` notes/1, `0e` Engines, `80 c8 ce b4 0d`. Above, the writer's schema: name, title (strings), create_time (long). Below, the reader's: title, pinned (boolean, default false), name. Switch **With the writer's schema / With the reader's alone**. Lines join equal names.
- **First state:** with the writer's: create_time is skipped, pinned takes its default. Result: "title: Engines, pinned: false, name: notes/1".
- **Reader's alone:** title = "notes/1", then `0e` where a boolean must be 0 or 1. Result: "A wrong title, then an error".
- **Facts:** line 89; the Avro specification (string: zigzag length, then UTF-8; long: zigzag varint). My encoder gave these bytes: check them with an Avro library.
- **Beside it:** "Switch to **With the reader's alone** to see why the writer's schema must reach the reader."
- **Leave out:** a field added without a default (Hard problem 2).

## Chapter 19

### 19.1 · How far a commit travels before it returns (rank 3, interactive, M)

- **Where:** "Leaders and followers", after "With no synchronous standby named, every level stronger than `local` behaves like `local`" (line 40).
- **Why words struggle:** five near-identical rows of "written", "flushed" and "applied" on two machines, then a sentence that cancels three of them.
- **Title:** "Each level makes a commit wait one stop further". **Quiet line:** "The WAL's route. COMMIT returns at the flag; blue is what it waited for."
- **What it shows:** five stops: primary's memory, primary's disk | standby's operating system, standby's disk, standby's queries see it. Buttons `off`, `local`, `remote_write`, `on`, `remote_apply` move the flag. Switch **A synchronous standby / None named**.
- **First state:** `on`, with a standby: the flag at the standby's disk. Result: "If the primary dies right after: safe on two disks".
- **None named:** the last three put the flag at the primary's disk: "Commits a replica hadn't received are lost if a replica takes over". Step sentence: "This is how the lab's cluster runs."
- **Facts:** lines 32 to 40, in the table's own words. `flagAt(level, hasStandby)`: ten cases. The primary sends only WAL it has flushed (`XLogSendPhysical` in `walsender.c`: confirm), so the order of stops is true.
- **Beside it:** "Click through the five levels, then switch to **None named**."
- **Leave out:** a standby that stops (Break it 3, Check 2), and durations.

### 19.2 · 100 bytes behind, 2 seconds old (rank 2, interactive, M)

- **Where:** "Replication lag", after "The figures come from three runs of the first kind" (line 51).
- **Why words struggle:** the sentence reads as a contradiction, and its reason (only commit records wait) needs the WAL as a picture.
- **Title:** "100 bytes behind, and 2 seconds old". **Quiet line:** "`replica2` replays the row at once, and holds its commit record for 2 seconds."
- **What it shows:** two WAL records, *new row* and *commit*, at the primary and at `replica2`, with a mark where `replica2` has replayed to. Under each server, what a query sees: "the new row" or "no new row". Slider **Time since the commit**, 0 to 3 s.
- **First state:** 1.2 s: row replayed, commit held. Result: "About 100 bytes behind. What a reader sees is 1.2 s old."
- **From 2.0 s:** the row appears: "0 bytes behind, up to date".
- **Facts:** lines 44 and 51; `cluster.sh` line 82. `seen(t) = t >= 2`. Record widths aren't sizes: draw them equal.
- **Beside it:** "Drag **Time since the commit**: the byte count hardly moves while the data gets older."
- **Leave out:** `replay_lag`'s own error, and which measure to alert on (Check 1).

### 19.3 · Four reloads, three rules (rank 3, interactive, M, upgrade of `ch19-read-router`)

- **Where:** the existing embed at line 63, after "Postgres names every position in its WAL" (line 61).
- **Why words struggle:** the picture shows one read. That a user can see a row and then *not* see it needs two moments.
- **Title:** "Remember both positions, and no reload goes backwards". **Quiet line:** "A read tries `replica2` first. It runs 2 seconds late."
- **What it shows:** a session (last write, last seen, needs), three servers with their positions, the page you get. **Back** and **Next**: 1 you write A, at 0/100; 2 you reload at once; 3 someone writes N, at 0/140, and you reload; 4 `replica2` reaches 0/100, and you reload. Rules: **Any replica**, **Last write**, **Last write and last seen**.
- **First state:** step 4, third rule: needs 0/140, `replica2` skipped, `replica1` answers "A and N".
- **Pages at steps 2, 3, 4:** any replica: empty, empty, A. Last write: A; A and N; A ("N is gone"). Both: A; A and N; A and N.
- **Facts:** lines 44 and 53 to 61; the scene of `router_test.go`'s `TestMonotonicReads`. `route(rule, session, replicas)`.
- **Beside it:** "Step through with **Last write**, and find the step where only **Last write and last seen** is right."
- **Leave out:** when the position is recorded (Hint 3). Keep "primary: only after `maxWait`".

### 19.4 · The unluckiest read (rank 3, interactive, M)

- **Where:** "Many leaders, or none", inside "A leaderless store writes to `w` of its `n` replicas" (line 86), split before "Replicas that missed a write catch up".
- **Why words struggle:** `w + r > n` comes as a rule. A reader who doesn't see the overlap memorizes it, and Chapters 22 to 24 lean on it.
- **Title:** "3 written and 3 read, out of 5, always share one". **Quiet line:** "This is the unluckiest read: it asks the replicas that missed the write first."
- **What it shows:** five replicas; the last `w` hold the new value, the rest the old one; the read asks `r` from the other end; the overlap is blue. Sliders **w** and **r**, 1 to 5.
- **First state:** 3 and 3. Result: "3 + 3 > 5: every read meets the new value. Writes and reads each survive 2 nodes down."
- **2 and 3:** "2 + 3 isn't more than 5: a read can miss the write".
- **Facts:** line 86; DDIA page 179-181. `overlap = max(0, w + r - n)`; writes survive `n - w`, reads `n - r`.
- **Beside it:** "Lower **w** or **r** until the read misses. The text's `n` = 3 works the same way."
- **Leave out:** `n` = 3 as an option (Check 5 asks its cases). Say that the text's edge cases still apply.

## Chapter 20

### 20.1 · The lab's own ring (rank 3, interactive, L, upgrade of `ch20-ring`)

- **Where:** the existing embed at line 36, after "**A ring of virtual nodes.** Picture the hash values" (line 34).
- **Why words struggle:** the clockwise rule is easy. Why one point per node fails is the hard part, and it's in a table below.
- **Title:** "One point per node gives n1 most of the ring; many points even it out". **Quiet line:** "An arc belongs to the point at its clockwise end."
- **What it shows:** the ring, arcs shaded by owner (greys; the new n4 blue), and five bars of ring share with a line at the fair one. Buttons **1**, **10**, **100 points each**; **Add n4 / Remove n4**.
- **First state:** 1 point, n4 added: n0 17.1%, n1 62.4%, n2 4.3%, n3 9.4%, n4 6.7%. Result: "n4 took 6.7%. The busiest has 3.12 times its share".
- **Others:** 10 points: 8.6%, 1.49. 100: 20.1%, 1.10. Before n4: 2.50, 1.29, 1.05.
- **Facts:** `partitioner.go` (`Hash`), `ring.go` (`n0#0`). `ring.mjs` has the functions: with the lab's 100,000 keys it gives line 40's 6.8% and 3.11; exact arcs differ in the last digit, so label the bars "share of the ring". Precompute the 500 points (BigInt).
- **Beside it:** "Compare **1** with **100 points each**, then **Add n4** and see whom it takes from."
- **Leave out:** `Owner`'s search.

### 20.2 · Sixteen move, or four (rank 2, interactive, M)

- **Where:** after "**A fixed number of partitions.** Create many more partitions than nodes, once" (line 53).
- **Why words struggle:** "only if both remainders agree" (line 32) and "takes whole partitions" (here) are 20 lines apart, and nothing sets the two side by side.
- **Title:** "A fifth node: mod N moves 16 of 20 keys, fixed slots move 4". **Quiet line:** "Each box is a hash value, 0 to 19, and the node that holds it. Blue ones just moved."
- **What it shows:** a 2 by 10 grid. Buttons **hash mod N / 20 fixed slots** and **4 nodes / 5 nodes**. One box's rule is spelled out: "7 mod 4 = 3, 7 mod 5 = 2", or "7 is always slot 7".
- **First state:** mod N, 5 nodes: 0 to 3 stay, 16 are blue. Result: "16 of 20 changed node: 80%".
- **Slots, 5 nodes:** 0 to 3 go to n4, one from each node; all hold 4. "4 of 20: 20%".
- **Facts:** lines 32, 49 and 53; `slots.go` lines 14 to 20 and `Add`'s comment. `h % 4 === h % 5` holds for 0 to 3 of every 20.
- **Beside it:** "Go from **4 nodes** to **5 nodes** with each scheme."
- **Leave out:** why 20% is the least possible (Check 1), and how `Add` picks a slot.

### 20.3 · Which shards a tag costs you (rank 3, interactive, M)

- **Where:** "Finding data by something other than its key", between the table (line 80) and "Scatter/gather is the same pattern as a `Promise.all`" (line 82).
- **Why words struggle:** "partitioned by document" and "by term" name the layout, not what it costs, and the trade runs both ways at once.
- **Title:** "A local index makes the search ask everyone; a global one makes the save". **Quiet line:** "Four shards, four notes tagged go. Blue shards take part."
- **What it shows:** shards with their notes and index rows: s0 001 (go), s1 006 (go), s2 003 (go, db), s3 005 (go). Buttons **Local index / Global index** and **Find go / Save note 003**.
- **First state:** local, find: all four blue. Result: "4 shards asked. The slowest one sets the time."
- **Others:** local, save: s2 only. Global, find: s1 only, which holds go: 001, 003, 005, 006. Global, save: s2, s1 (go) and s3 (db).
- **Facts:** lines 73 to 82; `cluster.go`. Owners computed with the lab's `Hash` and 100 points a shard (`calc.mjs`): 001 s0, 003 s2, 005 s3, 006 s1, `tag:go` s1, `tag:db` s3.
- **Beside it:** "Compare **Find go** and **Save note 003** under each index: the work moves from the read to the write."
- **Leave out:** which to choose (Check 3), and `Put`'s order of statements.

### 20.4 · The answer before the question (rank 2, interactive, M)

- **Where:** "Partitions and order", after "Chapter 19's cluster had one log, so every replica saw writes in the same order." (line 96).
- **Why words struggle:** two leaders, two followers and two logs in one sentence, just after learning that a replica always shows a prefix. That's still true here.
- **Title:** "Two logs, no shared order: the answer shows up first". **Quiet line:** "Each follower copies its own leader's log, in order."
- **What it shows:** partitions A and B, each with a leader's and a follower's log; one reader of both followers. **Back**, **Next**: 1 the question is written; 2 the answer is; 3 one follower catches up; 4 the other does. Switch **Key: the message / Key: the conversation**.
- **First state:** by message, step 3: the question is in A's leader only, the answer in both of B's logs. Result: "The reader sees an answer to nothing".
- **By conversation:** both entries are in A's log, question first. The follower shows nothing, the question, then both.
- **Facts:** line 96, its own example. `visible(followers)`: by conversation, no step shows the answer alone.
- **Beside it:** "At step 3, switch to **Key: the conversation**: one log puts the question first."
- **Leave out:** recorded dependencies, and delays in ms (Hard problem 2).

## Chapter 21

### 21.1 · Which versions a query sees (rank 3, interactive, M)

- **Where:** "Read Committed and snapshots", after "Snapshot isolation fixes it: each transaction reads from one consistent snapshot" (line 19).
- **Why words struggle:** MVCC gets one sentence, and the levels differ only in *when* the snapshot is taken. The likely mistake: Repeatable Read locks what it read.
- **Title:** "Read Committed takes a new snapshot for each query, so a report can disagree with itself". **Quiet line:** "An update adds a version. Blue versions are the ones this query sees."
- **What it shows:** versions: alice on, bob on, carol off (made by 100; carol's later "replaced by 102"), carol on (made by 102). **Back**, **Next**: 1 the report counts; 2 transaction 102 puts carol on call and commits; 3 the report lists. Switch **Read Committed / Repeatable Read**.
- **First state:** Read Committed, step 3: carol's new version is blue. Result: "2 on call, then 3 names".
- **Repeatable Read:** her old version is: "2 on call, 2 names".
- **Facts:** lines 17 to 19; `cmd/anomalies` 2 gives the 2 and 3 (it inserts carol; here she's updated, so an old version exists). `visible(version, snapshot)`: made before it, not replaced before it.
- **Beside it:** "Go to the end at **Read Committed**, then switch to **Repeatable Read** and watch which carol is read."
- **Leave out:** the options that fix `ShiftReport`.

### 21.2 · Two likes, five ways (rank 3, interactive, M)

- **Where:** "Lost updates", between the table of fixes (line 40) and "Compare-and-set is what Chapter 3's Hard problem 1 did" (line 42).
- **Why words struggle:** four fixes in four cells, each a different answer to "what does the second transaction do?"
- **Title:** "Two likes at once: read, then write, and one of them is erased" (for a fix: "…, and both count"). **Quiet line:** "Time runs down. n1 starts with 10 likes. Grey means waiting."
- **What it shows:** columns A, B and "likes" (as in `ch10-one-insert`); **Back**, **Next**, and a button per way:
  - **Read, then write:** both read 10; A writes 11; B writes 11.
  - **One UPDATE:** B waits for A, then makes 12.
  - **FOR UPDATE:** B's read waits, reads 11, writes 12.
  - **Repeatable Read:** both read 10; A writes 11; B's UPDATE fails with 40001; B runs again: 12.
  - **Compare-and-set:** both read version 7; A makes 8; B matches 0 rows and reads again: 12.
- **First state:** the first way, finished. Result: "11 likes, not 12".
- **Facts:** lines 33 to 40; `cmd/anomalies` 1 runs the first. Run the other four in two `psql` sessions before drawing.
- **Beside it:** "Pick a fix and watch what B does: wait, fail or try again."
- **Leave out:** Go code, and SQL beyond the table's.

### 21.3 · Write skew under three protections (rank 2, interactive, M, upgrade of `ch21-write-skew`)

- **Where:** the existing embed at line 48.
- **Why words struggle:** the picture gives two outcomes as captions. The third, `FOR UPDATE`, comes 23 lines later in words, where comparing it with Serializable is the point.
- **Title:** "Both check, then both write: nobody is left on call". **Quiet line:** "Time runs down. Alice and Bob each ask to go off call; one must stay."
- **What it shows:** columns Alice, Bob and "on call now"; **Back**, **Next**; three buttons:
  - **Repeatable Read:** both see 2, both go off, both commit: 0.
  - **Serializable:** the same until Bob's COMMIT fails with 40001: 1. His retry sees 1, and he stays.
  - **Lock the rows first** (at Read Committed): Alice locks both rows and sees 2; Bob waits; Alice goes off and commits; Bob sees 1 and stays.
- **First state:** Repeatable Read, finished: "0 on call", red, "nobody left".
- **Facts:** lines 46 to 54 and 71; `cmd/anomalies` 3, 4 and 7 print every value.
- **Beside it:** "Compare **Serializable** with **Lock the rows first**: one refuses Bob at the end, the other makes him wait."
- **Leave out:** throughput (Check 4), and Hint 2's `SELECT`.

### 21.4 · A lock on nothing (rank 2, interactive, M)

- **Where:** "Write skew and phantoms", after "**They don't.** With a free plan's limit of one pinned note" (line 55).
- **Why words struggle:** "materializing the conflict" is an abstract name for a small trick, and "nothing to lock" is hard to believe of a statement that runs without an error.
- **Title:** "With no pins yet, FOR UPDATE locks nothing, and both get in" (it changes with the buttons). **Quiet line:** "Two pins at once for one user. A lock marks a row that is really locked."
- **What it shows:** the user's row (the limit), their pins, and two transactions: *lock, count, insert*. Buttons **Lock the pins / Lock the user's row**; **Free: limit 1, none pinned / Paid: limit 3, two pinned**.
- **First state:** free, pins: both count 0, both insert. Result: "2 pinned; the limit is 1".
- **Others:** paid, pins: the second waits, counts 3, is refused. User's row, either plan: the second waits, then is refused.
- **Facts:** line 55; Break it 3 (line 198); `anomalies_test.go` lines 240 to 248. `rowsLocked(what, plan)` drives all four.
- **Beside it:** "**Lock the pins** for each plan, then **Lock the user's row**: a lock works only on a row that exists."
- **Leave out:** the changed query (Hint 3).

## Chapter 22

### 22.1 · The later write loses (rank 2, interactive, M)

- **Where:** "Unreliable clocks", after "The danger is code that quietly trusts time-of-day clocks across machines." (line 43).
- **Why words struggle:** real time and stamped time run side by side, and one sentence has to name both for two nodes.
- **Title:** "A clock 3 ms fast beats a write made 2 ms later". **Quiet line:** "Top: when each write really happened. Bottom: the time its node stamped on it."
- **What it shows:** two parallel scales in ms, a mark for A's write and one for B's on each, joined by lines that cross when the order flips. Sliders **A's clock runs ahead by**, 0 to 10 ms, and **B writes this much later**, 1 to 10 ms.
- **First state:** 3 and 2: A stamped 3, B stamped 2. Result: "Last write wins keeps A's. B's later write is gone, with no error."
- **Others:** ahead by less than the gap: B's is kept. Equal: "a tie: the store needs another rule". The title follows the sliders.
- **Facts:** line 43. Compare skew with gap; B's clock is taken as right.
- **Beside it:** "Move **B writes this much later** past A's error: only then does the store keep the write that came last."
- **Leave out:** Check 3's readings (10.000 and 9.998), and Lamport timestamps (Hard problem 4).

### 22.2 · One value, 25 nodes (rank 2, interactive, L)

- **Where:** "Gossip, under faults", after "Efficiency is a second trade. Every message costs, and so does every hop." (line 71), before the table.
- **Why words struggle:** "grid", "star", "hops" and "messages per operation" are shapes and counts, told in prose.
- **Title:** "Corner to corner on the grid takes 8 hops; through a hub, 2". **Quiet line:** "Each node passes a new value once to its neighbors, except the one it came from."
- **What it shows:** 25 dots, joined as a 5 by 5 grid or a star. Buttons **Grid / Star**, **Start at the edge / Start in the middle**, **Back**, **Next hop**, **Play**. A dot shows the hop at which it got the value.
- **First state:** grid, from a corner, finished: 0 to 8. Result: "8 hops: 800 ms at 100 ms each. 56 messages."
- **Others:** grid, middle: 4 hops, 56. Star, a leaf: 2 hops, 24. Star, the hub: 1 hop, 24.
- **Facts:** `broadcast.go`, `learn`; Maelstrom's `grid-topology`; `spread(kind, start)` in `grid.mjs`. 56 a broadcast fits the table's 26.8 an operation (half are reads). Line 80's 48 counts the star's replies: say "replies not counted".
- **Beside it:** "Step a value out with **Next hop** on the **Grid**, then on the **Star**."
- **Leave out:** the table's medians (see Text errors), batching, resending, and a cut hub (Check 5).

## Chapter 23

### 23.1 · Allowed, or not (rank 3, interactive, M)

- **Where:** "One copy, as far as anyone can tell", after "The classic failure: Alice reloads a sports site and sees the final score" (line 14).
- **Why words struggle:** the definition is about intervals: "one instant, somewhere between its request and its response". The likely mistake: while a write is in progress, any answer is fine.
- **Title:** "Alice has seen the final score, so Bob can't be told the old one". **Quiet line:** "A bar runs from request to response. Only the order matters, not the length."
- **What it shows:** three bars: the write "final", Alice's read, Bob's read. Buttons: **Alice got** and **Bob got** (playing, final); **Bob asks** (while Alice waits, after her answer, after the write is done).
- **First state:** final, playing, after her answer, with the write still running. Result: "Not linearizable: rule 2".
- **The other eleven:** broken only when Bob asks after the write is done and gets playing (rule 1). When allowed, a dot on each bar marks an instant that explains it.
- **Facts:** lines 9 to 14. `linearizable(ops)`: some order, keeping "ended before the other began", in which each read returns the last write. I ran all twelve (`check.mjs`).
- **Beside it:** "Change what **Bob got** and when **Bob asks**, and predict the verdict first."
- **Leave out:** transactions and snapshots (Check 1).

### 23.2 · How stale a `seq-kv` read may be (rank 2, interactive, M)

- **Where:** "Weaker promises, and what they cost", after "Sequential consistency lets a read be stale in a precise way." (line 55).
- **Why words struggle:** "any of the last 32 states that this node hasn't already moved past" holds a window, a position per node and a direction. I read it three times.
- **Title:** "A node may read an old total, but never one older than its last". **Quiet line:** "Each box is a state of the store, newest on the right. Blue is what n2 may read next."
- **What it shows:** totals 1323 to 1330; n2's marker at 1325. Buttons **n2 reads** (the marker moves to the state it read), **Another node adds 1**, **n2 adds 1** (runs on the newest state and moves n2 there), **Start again**; switch **seq-kv / lin-kv**.
- **First state:** seq-kv, 1325 to 1330 blue. Result: "n2's next read may return any of 6 totals". With lin-kv, only the newest is blue.
- **Facts:** line 55 (its first run's 1325 and 1330). Maelstrom v0.2.4's `service.clj`, `Sequential`: a uniform pick from the client's index to the newest, buffer 32. `mayRead(marker, newest)`: reads never decrease; at most 32 states.
- **Beside it:** "Press **n2 reads** a few times: it can stand still or jump ahead, never go back."
- **Leave out:** using a write to make a read current (Hint 1): no comment on **n2 adds 1**.

### 23.3 · Silence after a yes (rank 2, interactive, M)

- **Where:** "Atomic commit and two-phase commit", after "The weak spot is the coordinator. If it crashes after the participants voted yes" (line 91).
- **Why words struggle:** "can't commit, in case…, and can't abort, in case…" asks the reader to hold two possible worlds from inside one participant.
- **Title:** "Shard A voted yes and hears nothing. Should it commit?" **Quiet line:** "Two things that may have happened. Shard A sees the same in both."
- **What it shows:** two panels, each with Shard A, the coordinator and Shard B, time running down. Left: A yes, B no, so the decision is abort. Right: both yes, and "commit" is in the coordinator's log. The coordinator crashes before it tells anyone. Switch **It crashes / It doesn't**: without the crash, A hears "abort" on the left, "commit" on the right, and unlocks.
- **First state:** it crashes. Both Shard A lines read "voted yes, rows locked", then "nothing arrives". Result: "Shard A can't tell which, so it keeps its locks and waits".
- **Facts:** lines 88 to 91. Two fixed scripts and a switch.
- **Beside it:** "Compare Shard A's side of the two panels, then choose **It doesn't** to see the message it's missing."
- **Leave out:** what a restarted coordinator does with an empty log (Hard problem 3), and a lost log (Check 4).

### 23.4 · How n1's entry loses its place (rank 3, interactive, M, upgrade of `ch23-raft-lock`)

- **Where:** the existing embed at line 117, after "Raft, the algorithm in the lab, in a few steps:" (line 108) and its list.
- **Why words struggle:** four steps of rules, then a picture of the end. The reader runs the vote and the commit rule in their head to get there.
- **Title:** "Only an entry a majority stores becomes a grant". **Quiet line:** "Three logs. Blue entries are committed; a dashed one is stored by n1 alone."
- **What it shows:** today's drawing, plus each node's term and role; **Back**, **Next**:
  1. n1, leader of term 2, appends entry 7, "acquire job, a": 1 of 3.
  2. n2 and n3 store it: committed, token 7.
  3. n1 is cut off, and appends entry 8 for c: 1 of 3.
  4. n2 hears no heartbeat and starts term 3; n3 votes yes: 2 of 3.
  5. n2's no-op is entry 8: committed.
  6. a's lease has run out: b's acquire is entry 9, token 9.
  7. The cut heals: n1 steps down, and its entry 8 is replaced.
- **First state:** step 6. Result: "Committed: 7, 8 and 9. n1's entry 8 never counts."
- **Facts:** lines 110 to 115, and today's picture.
- **Beside it:** "Go **Back** to see how n1 came to hold an entry nobody will apply."
- **Leave out:** pre-votes, timeouts, and why an index works as a token (Check 5).

## Chapter 24

### 24.1 · Which paper runs on which (rank 2, static, S)

- **Where:** end of "How to read a systems paper", after "Your write-up answers them in one page per paper." (line 19).
- **Why words struggle:** the links between the six ("in GFS", "Bigtable needs Chubby, too") are scattered through four sections. A reader ends with six facts instead of one stack.
- **Title:** "Four of the six papers describe one stack". **Quiet line:** "An arrow means 'uses'. Its label says for what."
- **What it shows:** below, GFS 2003 (files) and Chubby 2006 (locks). Above, MapReduce 2004 (batch jobs) and Bigtable 2006 (a sorted map). Arrows: MapReduce to GFS, "its files"; Bigtable to GFS, "its log and SSTables"; Bigtable to Chubby and GFS to Chubby, "elects its master". Apart, with no arrows: Spanner 2012 (transactions) and Dynamo 2007, Amazon's (no leader). Under each, the chapters it builds on: Bigtable 16 and 20, Chubby 22 and 23, Dynamo 19 and 20, Spanner 22 and 23; MapReduce, 37 to come.
- **First state:** the only one.
- **Facts:** lines 31, 41, 47 to 49, 55 to 67; the years are in the headings.
- **Beside it:** "Keep this map while you read: most of these systems are built on one another."
- **Leave out:** Colossus and the descendants (the table at line 81), and why GFS's master is off the data path (Check 2).

### 24.2 · Which cart came after which (rank 3, interactive, L)

- **Where:** "Dynamo: availability first", after the list whose fourth bullet opens "Concurrent writes become conflicting versions, tagged with vector clocks" (line 60).
- **Why words struggle:** a definition by quantifiers, "if each of its counters is at least the other's; if neither did…", with no example.
- **Title:** "Neither clock covers the other, so both carts are kept". **Quiet line:** "One counter per replica that handled the cart. A replica adds one to its own."
- **What it shows:** replicas X and Y, each with a cart and a clock of two counters, compared one by one. Buttons **X adds eggs**, **Y adds bread**, **Y removes milk**, **They meet**, **Start again**.
- **First state:** both began with milk, at [X 1, Y 0]. X added eggs: [X 2, Y 0]. Y added bread: [X 1, Y 1]. Result: "Neither came after the other: concurrent".
- **They meet:** if one clock covers the other, both take that cart. If neither does, the app merges every item, at [X 3, Y 1]; a removed milk comes back.
- **Facts:** line 60; the Dynamo paper, section 4.4 and Figure 3 (the merging write adds one to its own counter). `covers(a, b)`, `merge`; I ran `covers` on four pairs.
- **Beside it:** "Change one side and press **They meet**. Start again, and change both."
- **Leave out:** the book, the pen, and why Amazon accepts it (Check 4). The first state has no removal.

### 24.3 · The same two commits, without the wait (rank 2, interactive, M, upgrade of `ch24-commit-wait`)

- **Where:** the existing embed at line 75, after "Commit wait turns that into ordering." (line 73).
- **Why words struggle:** the picture holds two cases, one drawn and one in small print, and the second is the failure that commit wait exists for.
- **Title:** "Commit wait makes a later transaction get a larger timestamp" (without: "Without the wait, a later transaction gets a smaller one"). **Quiet line:** "Bars are TT.now(), in ms of true time. One clock is as fast as the lab allows, the other as slow."
- **What it shows:** today's drawing with an axis. Switch **Wait / Don't wait**; slider **Seconds since the last sync**, 0 to 30.
- **First state:** wait, 25 s. Result: "s1 = 10.65, s2 = 14.45: the right order. T1 waited 12.1 ms."
- **Don't wait:** s1 = 10.65, s2 = 2.35, red: "T2 came later and is stamped earlier". Wrong at every setting.
- **Waiting at 0 s:** 2.1 ms, 1.90, 3.20. **At 30 s:** 14.1 ms, 12.40, 16.70.
- **Facts:** `truetime_test.go` lines 14, 99 and 100: clock error 0.9 + 0.15t, ε = 1 + 0.2t; `waitStep` 0.1 ms; T2 starts 1 ms after the acknowledgment. `run(age, gap, wait)` in `check.mjs`.
- **Beside it:** "Choose **Don't wait**, then go back and drag **Seconds since the last sync**."
- **Leave out:** the loop's code, and reads (Hard problem 1).

## Part page

A map would help: the page is one paragraph and a table, and its chapters are one system seen from ten sides. Part II's map is the model (rank 2, interactive, M).

- **Where:** `README.md`, between the intro paragraph (line 3) and the table (line 5).
- **Title:** "One data system, and the chapter that explains each part". **Quiet line:** "Blue is what the chapter picked below adds."
- **What it shows:** a client on the left. In the middle, a node drawn as nested boxes: its API and bytes (18), its data's shape (17), its transactions (21), its storage engine (16). Behind it, two replicas (19). Below, a second group of three for the other half of the keys (20). Between the nodes, a network line with a break, and a clock (22). Across each group, a dashed "agree on one log" (23). Off to one side: 15, "Go, the language of every lab", and 24, "six papers that built whole systems from these parts".
- **States:** **Back** and **Next** move through 15 to 24, with one sentence each. Ideas that return: 16's log is what 19 ships; 19 has one log and 20 has many; 22's fencing token becomes 23's log index; 16, 20 and 23 meet again in 24.
- **First state:** everything drawn, Chapter 23 picked: "Three copies, one log: they agree even when a node is cut off".
- **Facts:** the chapters' own leads, and Chapter 19 line 21, Chapter 20 line 96, Chapter 23 line 76, Chapter 24 lines 39 to 49. Under 20 labels.
- **Leave out:** hours, weeks and lab names: the table has them.

## Rank 1

- **15**, Break it 4: a request holds the pool's only connection and waits for a second. The text is clear, and Chapter 4's pool picture carries over.
- **16**, line 50: group commit as a timeline of batches. One sentence does it, and the benchmark table proves it.
- **16**, line 72: a Bloom filter's bits (three keys, sixteen bits, a false positive). Good on its own, but 16.3 comes first.
- **17**, line 103: the measured table as a chart of rows written. The numbers are few and readable.
- **18**, line 9: backward and forward compatibility as two arrows. The table does it.
- **19**, line 70: GitHub's split brain as two coastlines. A story, well told.
- **20**, line 19: the same keys placed by range and by hash. The encyclopedia line works.
- **20**, line 69: one hot key split into a hundred. Clear, and Hard problem 1 builds it.
- **21**, line 75: the two crossed waits of a deadlock. Two sentences are enough.
- **22**, line 13: the six meanings of a missing reply. Chapter 3's lost-message widget already teaches it: link back to it.
- **22**, line 34: the time-of-day clock stepping back beside the monotonic one. The table is clear.
- **23**, line 65: a Lamport counter jumping from 1 to 5, then 6. The text's example is worked through.
- **24**, line 71: ε as a sawtooth, 1 to 7 ms. The lab's `cmd/sawtooth` prints it.
- **24**, line 25 (GFS's read path) and line 33 (which tasks rerun): Chapter 37's MapReduce picture covers the second.

## Text errors, confirmed

1. **Chapter 22, line 71** ("a value's latency is how long it takes to reach every node") and **line 153** ("measure how long a value takes to reach every node, its stable latency"). The table's numbers aren't that.
   - The checker inside `maelstrom.jar` (v0.2.4, `jepsen/checker.clj`, `set-full-element-results`) takes the time from the broadcast's acknowledgment to the *start of the last read that missed the value*, or 0 if no later read missed it.
   - Reads are rare (50 a second over 25 nodes), so the figure runs under the real time. On a 5 by 5 grid at 100 ms a hop, a flood needs 4 to 8 hops, so 400 to 800 ms, with a median of 600. The table says 457.
   - `grid.mjs`, which copies that rule, gave a median of 461 to 482 ms for the grid (maximum about 800) and 185 to 187 ms for the star (maximum 200), over six runs. The table has 457, 795, 179 and 204.
   - Suggested: "a value's latency is Maelstrom's stable latency: how long after its broadcast was acknowledged a read last missed it. That's a little under the time the value really took." The medians and the ranking stand.

Nothing else I checked was wrong. With the lab's 100,000 keys, `ring.mjs` gave Chapter 20's mod N figure and its keys moved and five-node loads for 1, 10 and 100 points, to the last digit; every number in Chapter 24's picture recomputes.
