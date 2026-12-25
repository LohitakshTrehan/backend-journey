# Part IV, second half: where a picture would help (Chapters 33 to 39)

Fresh reading review, 2026-12-25. Line numbers are those of `book/part-4-system-design/` that day. "ref" is `solutions/` on `reference-solutions`. The numbers in the specs were computed or run again; the scratch scripts are in `find/part-4b-work/`. The titles of 33.1, 34.2, 37.2 and 37.3 name their first state, so they must change with the state; the others hold in every state.

## Table

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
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

Chapter 39: none needed beyond a fix to its picture.

## Existing pictures

| File | Verdict | Fix |
| --- | --- | --- |
| `ch33-sale-path.png` | Right against the text and code. | Small: "Sweeper" stands in the row like a fourth step after Confirm, with no arrow. Add a dashed arrow from Hold, labeled "if it runs out or is released". |
| `ch34-top-up.png` | Fine: both transfers sum to zero, and the fee is 88. | None. |
| `ch35-reindex.png` | Right, but it shows the parts, not why the order matters (35.3 does). It sits after the paragraph that needs it. | Move it up to follow step 3 of the list (line 203). Add a quiet line, such as "Numbers give the order". |
| `ch36-media.png` | **Wrong by omission, and one label is adrift.** The app has no line to the store, though it starts, lists and completes the upload there (lines 23 and 25). "4. read, write thumbs" floats beside "on a miss", far from the worker's arrow, which points one way though the worker reads too. | Add an arrow from Notes app down to Object store, "start, list, complete: no bytes". Put label 4 under the worker's arrow, and give that arrow two heads. Add a quiet line. |
| `ch37-mapreduce.png` | Right; file names match `IntermediateName`. | None needed. A quiet line could say what the dashed arrows are (the coordinator hands out tasks). |
| `ch38-breaker.png` | States and labels are right, the drawing is broken: "after openMs" ends in empty space above Half-open, that box's bottom border is cut off, and "probe fails" touches the frame. | Upgrade in place (38.2). If it stays static, fix those three. |
| `ch39-shared-notes.png` | **Misleading label:** "commit, ack" sits on the arrow to Postgres, but the ack goes to the editor, after the commit (`designs/shared-notes.md`, "Typing"). It also touches both boxes. No arrow returns to the editors, so they never seem to get each other's edits. | Label that arrow "commit". Make the editors' arrows two-headed, with one label, "edits in; ack and others' edits out". |

## Chapter 33

### 33.1 · The second buyer waits, then what? (rank 3, interactive, M)

- **Where:** "Three ways to sell each seat once", after the bullet that opens "Cons: buyers who all want the same seat collide." (line 72), before "Three more options".
- **Why words struggle:** in every way the second buyer waits; what differs is what it does on waking, told in one bullet (line 64). Likely mistake: "the lock fixes it", though the naive buyer waits on a lock too.
- **Title and quiet line:** "The second buyer waits, then Postgres checks the condition again" / "99 of 100 seats are sold. Time runs down; only the order counts."
- **What it shows:** columns Ada, Bob, "What Postgres holds". Buttons for the way, plus **Back** and **Next**; four rows each.
  - *Read, then write:* both read 99; Ada writes 100, Bob's `UPDATE` waits; she commits; he writes 100. Two tickets for seat 100 (red).
  - *FOR UPDATE:* Ada reads 99, locks; Bob's read waits; Ada commits; Bob reads 100: sold out.
  - *One UPDATE:* Ada's runs; Bob's waits; Ada's commits; `100 < 100` is false: no row, sold out.
  - *Unique seat:* both choose 100; Ada's ticket goes in; Bob's is refused; he looks again: none free.

  The title changes with the way. Result line: tickets for seat 100.
- **First state:** *One UPDATE*, all rows drawn, the recheck in blue.
- **Facts:** lines 34-40, 50, 60-64, 68-70; `labs/ch33-bookings/naive.go`; order checked against ref `sell.go` lines 13-108.
- **Beside it:** "Pick a way, press **Next**, and watch what Bob looks at when his wait ends."
- **Leave out:** the full `WITH` statement (Step 2's hint), 98 of 100 (Check 1), `SKIP LOCKED` (Check 3).

### 33.2 · Who gives the token back? (rank 2, interactive, M)

- **Where:** "Holds that expire", after the bullet "Cons: a hold now ends in two places, a takeover and the sweep." (line 118).
- **Why words struggle:** the leak needs seat, hold and gate in the reader's head at four moments. Likely mistake: that a takeover is simply better, since no seat waits.
- **Title and quiet line:** "A takeover that keeps the old token leaves a seat nobody can buy" / "Two seats, so two tokens. Tokens left plus seats taken should always make two."
- **What it shows:** seats 17 and 18 as tiles (free, or held by whom until when), and the gate's tokens. Buttons **Only the sweep ends a hold** and **A buyer may take it over**, plus **Back** and **Next**:
  1. 10:00: Ada takes a token, holds 17 until 10:10. Tokens 1.
  2. 10:10: her hold ends; 17 still says held.
  3. Bob takes a token and asks for 17. *Sweep:* refused, and his token goes back: 1. *Takeover:* it's his until 10:20: 0.
  4. 10:11: the sweep. *Sweep:* 17 freed, Ada's token back: 2 tokens, 2 free seats. *Takeover:* nothing to free: 0 tokens, and 18 is free (red: "can't be sold").

  Result line, computed: tokens + taken = 2, or 1.
- **First state:** *takeover*, step 4.
- **Facts:** lines 108-118; the same story in `bookings_test.go`, `TestGateKeepsEveryToken` (2 seats; tokens 1, 1, 2); ref `gate.go` lines 276-312.
- **Beside it:** "Step through both with **Next**, and add up tokens and taken seats."
- **Leave out:** crash leaks and the repair (Check 5).

## Chapter 34

### 34.1 · What we have equals what we owe (rank 3, interactive, M)

- **Where:** "Double entry", after "At the end of the day the provider owes us nothing, Alice's wallet holds $15, and Bob's holds $5." (line 94).
- **Why words struggle:** a wallet of $20 is stored as -2000, and paying *adds* 500 to Alice's number. The table lists postings, not the balances they leave. Likely mistake: reading debit as "money out" for every account.
- **Title and quiet line:** "Every transfer keeps the two bars the same length" / "Above, in cents: what we own, are owed or have spent (+). Below: what we owe (-)."
- **What it shows:** two stacked horizontal bars on one scale. Top: `provider:fake`, `bank:operating`, `fees:provider`. Bottom: `wallet:alice`, `wallet:bob`. **Back** and **Next** through the day; the transfer's postings are listed under the bars with "sum 0".

  | After | provider | bank | fees | alice | bob |
  | --- | --- | --- | --- | --- | --- |
  | 1 | 2000 | 0 | 0 | -2000 | 0 |
  | 2 | 2500 | 0 | 0 | -2000 | -500 |
  | 3 | 2500 | 0 | 0 | -1500 | -1000 |
  | 4 | 2000 | 0 | 0 | -1500 | -500 |
  | 5 | 0 | 1867 | 133 | -1500 | -500 |

  Result line: "Alice sees $15.00, stored as -1500. All five accounts sum to 0."
- **First state:** after 3, Alice pays Bob: the change is inside the bottom bar.
- **Facts:** lines 77-94; sides from `ledger.go` lines 66-68 and 107; fees from `provider.go`'s `Fee`. Compute balances from the postings; assert a sum of 0 at each step.
- **Beside it:** "Press **Next** through the day: a transfer changes both bars, or moves money within one."
- **Leave out:** a dropped posting (the write-up asks), and suspense.

### 34.2 · Webhooks in any order (rank 2, interactive, M)

- **Where:** "Payments through a provider", after "The payment's states only move forward:" (line 143).
- **Why words struggle:** six table rows give a fix each; that they're one rule isn't visible. Likely mistake: that a refund arriving first is refused or parked until the success comes.
- **Title and quiet line:** "The refund came first, so both transfers are posted at once" / "Alice's $20 top-up. Deliver the provider's two events in any order, as often as you like."
- **What it shows:** three strips: the state (`pending`, `succeeded`, `refunded`), the event ids seen, and the wallet's postings. Buttons **Deliver: succeeded**, **Deliver: refunded**, **Start over**. The sentence says what the last delivery did:
  - new and useful: "credited $20", "gave $20 back", or both;
  - same id again: "seen before: nothing changes";
  - success after the refund: "new id, but older than the state: recorded, nothing moves".

  Result line, computed: state and wallet balance.
- **First state:** the refund delivered once: `refunded`, postings +$20.00 and -$20.00, success still in flight.
- **Facts:** lines 134-143. A pure `apply(state, event)`, checked against ref `payments.go` lines 64-116: every order and repeat of the two events ends `refunded`, with one top-up, one refund, wallet 0. Keep the two memories separate: event ids seen, and the state.
- **Beside it:** "Try to break it: press **Deliver: refunded** first, or either one twice."
- **Leave out:** the code's order of work (Hint 1), a decision made without the lock (Break it 3), and a refund the wallet can't cover (Hard problem 4).

### 34.3 · Locks from left to right (rank 2, static, S)

- **Where:** "Reconciliation: trust, but verify", after "Reconciliation runs while webhooks and transfers keep arriving, so it takes its locks in the order they do." (line 170).
- **Why words struggle:** seven sentences hold three actors, two kinds of row and two deadlocks that don't happen. The reader has to draw it. Likely mistake: that the fix is one sorted list for reconciliation alone, instead of an order everyone shares.
- **Title and quiet line:** "Everyone takes locks from left to right, so nobody waits in a circle" / "Each dot is a row the transaction locks. Left to right is the order it asks."
- **What it shows:** columns, in this order: `payment 1`, `payment 2`, then the accounts by id: `bank:operating`, `fees:provider`, `provider:fake`, `suspense:settlement`, `wallet:alice`, `wallet:bob`. Lanes:
  - a webhook for Bob's payment 2: `payment 2`, `provider:fake`, `wallet:bob`;
  - Alice pays Bob: `wallet:alice`, `wallet:bob`;
  - reconciliation: all eight.

  Under a rule, one red lane, "If it reconciled line by line": `wallet:bob`, then an arrow back left to `wallet:alice`, labeled "waits for the transfer, which waits for it".
- **First state:** the whole picture.
- **Facts:** line 170; ref `reconcile.go` lines 45-62 and `payments.go` lines 76-124; id order is byte order (`COLLATE "C"`).
- **Beside it:** "Read each lane from the left. The red one goes back, and that's the deadlock."
- **Leave out:** the SQL, which is the learner's.

## Chapter 35

### 35.1 · BM25's two knobs (rank 3, interactive, M)

- **Where:** "Ranking with BM25", after the paragraph that opens "`tf` is how many times the term appears in the document" (line 109).
- **Why words struggle:** the idea is a shape (steep, then flat), and nobody sees a shape in a fraction. Likely mistake: that `k1` is a weight on the word, or that `b` acts on every document (at average length it does nothing).
- **Title and quiet line:** "The tenth use of a word adds far less than the second" / "What a word's repeats are worth. Dashed: the ceiling, k1 + 1."
- **What it shows:** x: uses in the document, 0 to 20. y: TF, 0 to 3. Two curves, always both: a document of average length, and one twice as long. A faint straight line, "just counting", leaves the frame at 3. Sliders **k1** (0.2 to 2.0) and **b** (0 to 1). Result line, computed: "Average length: 1 use 1.000, 2 uses 1.375, 10 uses 1.964. Twice as long: 0.710, 1.073, 1.818."
- **First state:** k1 1.2, b 0.75.
- **Facts:** `TF` as line 106 and `labs/ch35-search/search.go` lines 22-24 state it. Check against line 109: 1.000, 1.375, 1.571, 1.964; ceiling 2.2. Edges: at b = 0 the curves meet, and the sentence says "length no longer counts"; k1 stops at 0.2, because at 0 `b` would do nothing.
- **Beside it:** "Move **k1** and watch how soon repeats stop paying. Move **b** and only the long document changes."
- **Leave out:** a comparison of two words' IDFs (Check 1).

### 35.2 · A list ready at every letter (rank 2, interactive, M)

- **Where:** "Autocomplete", after "**A trie that keeps the top completions at each node,** the lab's choice." (line 139).
- **Why words struggle:** reading and adding are two operations on a structure the reader hasn't seen. Likely mistake: that a suggestion searches the words below the prefix.
- **Title and quiet line:** "Each letter leads to a list that's already sorted" / "A node per prefix, holding its three heaviest words and their weights."
- **What it shows:** a path of nodes, `s`, `se`, `sea`, `seas`, each with its list; other branches as faint stubs, "never visited".
  - `s` and `se`: seattle 80, see 70, sea 50
  - `sea`: seattle 80, sea 50, search 50
  - `seas`: season 10

  Buttons **Type a letter**, **Delete a letter**, and **60 people search "season"**. That last one gives `s` and `se` seattle 80, season 70, see 70 (sea falls off), `sea` seattle 80, season 70, sea 50, and `seas` season 70; the changed lists light up, and the button becomes **Undo**. Result line: "Typed sea: seattle, sea, search. 1 list read."
- **First state:** `sea` typed, before the search.
- **Facts:** words, weights and k = 3 from `TestSuggest` (`search_test.go` lines 391-408); ties in byte order (`heavier`, `trie.go` line 30). Compute the lists by brute force from the words; both states checked.
- **Beside it:** "**Type a letter** at a time, then add sixty searches for "season" and count the lists that change."
- **Leave out:** how a list is updated (Hint 1's `place`), and weights that fall (Hard problem 5).

### 35.3 · Mark first, then the snapshot (rank 3, interactive, M)

- **Where:** "Rebuilding the index without downtime", after "Why nothing is lost: an event the consumer applied before the mark was for a write that had committed before the mark" (line 205).
- **Why words struggle:** each write has two moments, committed and applied, against two more, mark and snapshot. The paragraph walks four cases in prose. Likely mistake: that a consistent snapshot is enough, and the mark is housekeeping.
- **Title and quiet line:** "Snapshot first, and a write can fall between the two" / "One write, two orders of the same reindex. Only the order matters: distances mean nothing."
- **What it shows:** two lanes, left to right. "Mark, then snapshot (the lab)" and "Snapshot, then mark". The write is a short bar in both lanes, from "commits" to "applied". A slider, **When the write commits**, moves both. Beside each lane, two answers: "In the snapshot?" and "Its event reaches generation 2?" Two no's: "lost", in red. The result line names the route: snapshot, event, or both ("same version: nothing changes").
- **First state:** the write commits after the snapshot and is applied before the mark in the lower lane (lost), and is kept in the upper one.
- **Facts:** lines 199-205. `inSnapshot = commit < snapshot`; `reaches = applied > mark`; `applied = commit + lag`. With marks at 3.5 and 7.5, lag 1.5 and commits 1 to 10: the upper lane is never lost, the lower one at 4, 5 and 6. Order as in ref `search/store.mjs`'s `reindex`.
- **Beside it:** "Slide the write along. In the lab's order there's no place to lose it."
- **Leave out:** Break it 2's messages.

## Chapter 36

### 36.1 · Cut off, then resumed (rank 2, interactive, M)

- **Where:** "Resuming, finishing and cleaning up", after "The store remembers every part it has received, until the upload is completed or aborted." (line 73).
- **Why words struggle:** three parties, three kinds of request, and the memory in an unexpected place. Likely mistake: that the browser keeps the list of parts, or reuses the old URLs.
- **Title and quiet line:** "The browser remembers one id; the store remembers the parts" / "An 11 MiB file in parts of 5, 5 and 1 MiB. Thick arrows carry the file's bytes."
- **What it shows:** three lifelines (browser, app, store), a strip of three part slots under the store, and **Back** and **Next**:
  1. Browser asks the app; the app starts the upload in the store, and returns three URLs, good for an hour. Row: `uploading`.
  2. Browser PUTs the parts to the store. Part 1 arrives; the connection drops (red).
  3. Later, the browser asks the app with the attachment's id; the app lists the store's parts: 1. It signs fresh URLs for 2 and 3.
  4. Browser PUTs 2 and 3.
  5. Browser asks to complete; the app lists all three, the store joins them, and the row becomes `uploaded`, with its event, in one commit.
- **First state:** everything drawn, step 3 highlighted.
- **Facts:** lines 21-25, 61 and 71-73; `attachments/client.mjs` (`uploadFile`, `resumeUpload`); `ch36.test.mjs` line 217 (stops after one part); `URL_TTL` in `uploads.mjs`.
- **Beside it:** "Press **Next** and follow the thick arrows: none of them reaches the app."
- **Leave out:** 7 of 12 parts (Check 3), and a crash inside step 5, which would double the picture.

### 36.2 · Checked every time, stored once (rank 3, interactive, M)

- **Where:** "Private media at the edge", after "Two details make signed URLs cache well." (line 151).
- **Why words struggle:** two caches with different keys, and three lifetimes: an hour in the browser, one to two for the URL, 7 days at the edge. Likely mistake: that a new signature means a new copy, or that a cached copy skips the signature check.
- **Title and quiet line:** "A new signature still finds the old copy" / "One thumbnail. The browser's cache is keyed by the whole URL, the edge's by the path."
- **What it shows:** a line of four stops: browser's cache, edge: signature check, edge: cache, origin. The request is drawn as far as it goes. **Back** and **Next**:
  1. 10:05, page load; URL expires 12:00: signature good, edge MISS, origin asked.
  2. 10:40, again: same URL, so the browser's own copy answers.
  3. 11:05: the app now signs until 13:00. New URL: the browser has no copy; the edge does: HIT.
  4. 12:30, someone opens the 10:05 link: 410, though the edge holds the bytes.
  5. The same link with its expiry edited: 403.

  Result line: "Origin asked once in five requests."
- **First state:** step 3.
- **Facts:** lines 118-122, 136, 151; `nginx-edge.conf.template` (`secure_link` before the cache, `proxy_cache_key $uri`, `proxy_cache_valid 200 7d`, `max-age=3600`). Expiry: the next whole hour at least an hour away; computed: 10:05 and 10:40 give 12:00, 11:05 gives 13:00.
- **Beside it:** "Press **Next** and see where each request stops."
- **Leave out:** the signature's formula (Step 5), and the whole-URL key acted out (Break it 4).

## Chapter 37

### 37.1 · Four kinds of window (rank 2, static, S)

- **Where:** "Event time and processing time", after "**Session:** a key's events until a gap of inactivity." (line 100).
- **Why words struggle:** four shapes in four lines, and "sliding" means two things (line 98). Likely mistake: that hopping and sliding are the same, or that a session has a fixed length.
- **Title and quiet line:** "Two windows follow the clock, two follow the events" / "Dots are events. Each row has its own scale."
- **What it shows:** four rows, each with its own labeled axis and the chapter's own example:
  - *Tumbling, 1 minute:* 9:00, 9:01, 9:02 edges; a click at 9:01:30 is in one window.
  - *Hopping, 5 minutes, every minute:* overlapping bars from 9:01 to 9:05; a click at 9:05:30 is in five.
  - *Sliding, 10 seconds:* payments at 0, 8 and 19 seconds; the first two pair up, the third is 11 seconds after the second and doesn't.
  - *Session, 30-minute gap:* clicks at 9:00, 9:10, 9:25, then 10:00: two visits, the second starting after a 35-minute gap.

  Accent: the windows that hold the row's marked dot.
- **First state:** all of it.
- **Facts:** the lengths are lines 97-100's; the event times are made up to fit them, so call them examples. Count for hopping: starts 9:01 to 9:05 each cover 9:05:30.
- **Beside it:** "Count how many windows hold the marked event in each row."
- **Leave out:** nothing.

### 37.2 · The watermark's staircase (rank 3, interactive, L)

- **Where:** "Watermarks: when is a window done?", after "**Publish a correction.**" (line 111).
- **Why words struggle:** a watermark is a third clock that moves only when events arrive. Likely mistakes: that a window closes when the wall clock passes its end, and that any click older than the watermark is dropped (only its window's end counts).
- **Title and quiet line:** "Two clicks arrive after 9:00 has closed" / "Across: when a click happened. Down: the order they arrived. The staircase is the watermark."
- **What it shows:** x from 9:00:00 to 9:02:00, with the 9:00 window shaded; ten rows, one dot each, at 0:05, 0:20, 0:50, 1:05, 0:55, 1:12, 0:40, 1:25, 0:30, 1:50. The staircase steps right after each row. Words at the right only where something happens: "9:00 fires: 4", "dropped" (red), "corrected: 5". Controls: slider **Delay** (0, 10, 20, 30 s); buttons **Drop late clicks** and **Correct for 30 s**. Result line: count sent, after which click, dropped.
- **First state:** delay 10, dropping.
- **Facts:** the rules in `stream.go`'s comments; run on ref `stream.go`. Dropping: 0 s fires after click 4 with 3, drops 3; 10 s: 6, 4, 2; 20 s: 8, 5, 1; 30 s: 10, 6, 0. At 10 s with corrections: 4, then 5, then 6. Judge each click by the watermark before it. A window whose end is exactly the lateness behind is closed.
- **Beside it:** "Raise the **Delay**: fewer clicks are dropped, and the answer comes later."
- **Leave out:** code, and Check 3's 9:04:30.

### 37.3 · A watermark that moves less often (rank 2, interactive, S)

- **Where:** "Three engines, one stream", after "Neither engine is wrong." (line 131).
- **Why words struggle:** the same rule and the same 10 seconds give 3,724 dropped against 197. The reason, many clicks passing between two moves of the watermark, is a picture the reader has to make alone. Likely mistake: that Flink waits longer.
- **Title and quiet line:** "While the watermark stands still, late clicks still count" / "The same ten clicks and 10-second delay. Flink moves its watermark on a timer; here, five clicks pass between two ticks."
- **What it shows:** 37.2's chart. Buttons **After every click (the lab)** and **After every five clicks**. The staircase gets long flat treads. Under it, the lab's real counts out of 100,000 as four bars: Go 3,724; Flink every 1 ms 2,723; Flink every 200 ms 197; batch 0.
- **First state:** every five clicks: 9:00 fires after click 10 with all 6; none dropped.
- **Facts:** lines 115, 129, 131 and 454. Computed with 37.2's function plus "move only when i mod N is 0": every click 9:00 fires with 4 and drops 2; every five, 6 and 0. (Two or three clicks change nothing here, so offer only these two.)
- **Beside it:** "Switch between the two and watch clicks 7 and 9."
- **Leave out:** "which one is right?" (Check 5): the text gives it, the picture needn't.

### 37.4 · Replay after a crash (rank 2, interactive, M)

- **Where:** "Fault tolerance in a stream", after "Processing those events twice is harmless inside the engine" (line 125).
- **Why words struggle:** "twice" is harmless in one place and harmful in another, and the sentence that says why is abstract. Likely mistake: that restoring a checkpoint undoes what was already sent out.
- **Title and quiet line:** "The replay sends 9:00 again; only an upsert takes it calmly" / "The same ten clicks, now with their offsets in the log, 0 to 9."
- **What it shows:** the log as ten cells; the processor's state (9:00's count, next offset); the sink's rows. Buttons **Upsert by window** and **Append**, plus **Back** and **Next**:
  1. Offsets 0 to 3 read; checkpoint saved: 9:00 = 3, next 4.
  2. 4 to 6 read: at 5, 9:00 fires with 4, sent to the sink; at 6, a late click is dropped.
  3. Crash: the state is gone, the sink's row stays.
  4. Restore: 9:00 = 3, next 4.
  5. 4 to 6 read again: 9:00 fires with 4 again. *Upsert:* still one row, 4. *Append:* two rows, 8 in all (red).
- **First state:** step 5, *Append*.
- **Facts:** lines 119-125; states and firing checked on ref `stream.go` with delay 10; `Result.Late` carries the offset, so the sink keeps the dropped click once.
- **Beside it:** "Step to the crash with **Next**, then switch the sink."
- **Leave out:** a checkpoint without its offset (Check 4, Break it 4), and saving both in one transaction (Hard problem 3).

## Chapter 38

### 38.1 · Which timer covers which wait (rank 2, static, S)

- **Where:** "Timeouts", after "For a hang, the first two are the ones that work, and Step 10 uses both." (line 74).
- **Why words struggle:** three similar names, each covering another stretch of one query, and whether each helps depends on which side runs it. Likely mistake: that `statement_timeout` protects the app from a database that hangs.
- **Title and quiet line:** "In a hang, only the app's own timers go off" / "One query, from asking for a connection to the answer. Lengths mean nothing."
- **What it shows:** one bar cut into stages: "get a connection: a free one, or open and sign in", "query travels", "Postgres runs it", "answer travels". Brackets above, in the lane "timed by the app": `connectionTimeoutMillis` over the first stage, `query_timeout` over the other three. Below, in the lane "timed by Postgres": `statement_timeout` over "Postgres runs it" only, with a broken arrow back, "its cancel can't arrive if answers don't". Beside each bracket, what's left behind: "nothing sent", "the query may still run: close the connection", "stopped, locks released".
- **First state:** all of it.
- **Facts:** lines 57-74; confirm two edges in the docs before building, since I didn't open them: where `statement_timeout`'s clock starts (PostgreSQL 16), and that `query_timeout` starts when the query is sent (node-postgres).
- **Beside it:** "Look at which side runs each timer, then imagine that no more bytes come back."
- **Leave out:** `lock_timeout` and the other settings (Hard problem 3).

### 38.2 · The breaker at work (rank 2, interactive, M, in the existing picture)

- **Where:** the existing picture, moved to follow "It has three states." (line 101).
- **Why words struggle:** the boxes don't say what each call gets, or when it opens. Likely mistakes: that half-open lets a share of the traffic through, and that time alone closes the breaker.
- **Title and quiet line:** "Open, the breaker refuses at once, and Redis gets a rest" / "The lab's defaults: it opens at half of at least 10 calls in 10 seconds, and probes after 5."
- **What it shows:** the three states and their arrows, redrawn, the current one in blue; under them the last 15 calls as marks with a key: answered, timed out (red), refused at once. Controls: **Redis answers** / **Redis times out**, **Send 5 calls**, **Wait 5 seconds**, **Start over**. Result line: state, and calls and failures in the window.
- **First state:** open, after 5 answered, 5 timed out, 5 refused.
- **Facts:** `createCircuitBreaker`'s comment and defaults (chapter lines 348-368). Run on ref `resilience.mjs`: 5 good then 5 failing opens it at the tenth; after 5 s, 5 calls are 1 probe and 4 refusals; a failed probe reopens it for 5 s, a good one closes it with an empty window. Outcomes leave the window after 10 s.
- **Beside it:** "Make Redis time out, press **Send 5 calls** twice, then **Wait 5 seconds** and send five more."
- **Leave out:** why one probe (Check 3), and calls that outlive a state (Break it 2).

### 38.3 · Four patterns, one inside the other (rank 2, static, S)

- **Where:** "Bulkheads", after "The lab's `resilient` puts the patterns together in an order that makes each one useful." (line 138).
- **Why words struggle:** "outside", "inside", "before" and "applies to each" describe nesting in seven sentences. Likely mistake: that a refusal by the bulkhead or the breaker is retried, or that a wait for a slot counts against the dependency.
- **Title and quiet line:** "Each layer stops one kind of trouble before the next one sees it" / "A call enters from the left. Red exits are errors."
- **What it shows:** four nested boxes around the dependency, outermost first, each with its exit:
  1. **Retry loop, with a budget:** tries a timeout again; stops when the tries or the budget run out.
  2. **Bulkhead:** no slot and no room to wait: refused, never retried.
  3. **Breaker:** open: refused, never retried.
  4. **Timeout, for each attempt:** gives up, the breaker counts a failure, and the retry loop may try again (one arrow back to layer 1).

  A small note on the bulkhead: "keeps the slot until the work itself ends".
- **First state:** all of it.
- **Facts:** line 138; `resilient` and `isRetryable`, complete in `starters/ch38/resilience.mjs`.
- **Beside it:** "Follow the four ways out. Only one of them leads back in."
- **Leave out:** the code of the four functions, which the learner writes.

### 38.4 · When the page starts, and when it stops (rank 3, interactive, M)

- **Where:** "Alerting on the SLO", after "Cons: still misses a slow burn that never reaches 14.4." (line 195).
- **Why words struggle:** two rolling windows over an outage that starts and ends, joined by "and". Likely mistake: that the short window makes the alert faster. It makes it stop.
- **Title and quiet line:** "The 5-minute window ends the page soon after the errors end" / "Steady traffic, 99.9% objective. A bar shows when that window burns above 14.4."
- **What it shows:** a two-hour axis in minutes from the outage's start, with four bars: errors; the last hour above 14.4; the last 5 minutes above 14.4; the page, where both are. A faint bar behind the page: "with the hour alone". Controls: slider **Outage** (1 to 60 min); buttons **Requests failing**: all, 10%, 2%, 1%. Result line: "Pages after 52 seconds, stops 4.9 minutes after the errors; on the hour alone, 59."
- **First state:** 15 minutes, all failing: hour 0.9 to 74.1, five minutes 0.1 to 19.9, page 0.9 to 19.9.
- **Facts:** lines 187-195 and 208. `rate(t, w) = overlap of (t - w, t] with the outage × share / w`, above 0.0144. Checked against ref `createSloMonitor`, which agrees to its one-minute buckets. At 10%, a page needs 8.6 minutes; at 2%, 43.2; at 1% (a burn of 10) it never comes, as line 195 says.
- **Beside it:** "Try **1%**, and no **Outage** pages at all: that's the gap the table below fills."
- **Leave out:** the 6-hour page, the ticket and the share of the budget spent (Check 4 asks for them, for a 10-minute outage).

## Chapter 39

None needed. The chapter is about writing and reviewing, and its tables and lists read well; the one picture it has needs the fix above.

## Part page

Not mine: the reviewer of Chapters 25 to 32 has it.

## Rank 1

- **33, line 148:** a returned token hiding behind `DECR` then `INCR`: five events and a counter, as a small static table.
- **33, line 94:** statements per way as bars (1,000, 3,200, about 98,000); the table already does it.
- **34, lines 104-110:** what `Post` answers for a new key, a replay, a changed request and a failed first try, as a decision tree.
- **35, line 57:** documents to postings, and a phrase as positions p and p + 1. Tested: the two tables side by side already are this picture.
- **35, line 74:** buffer, segments, tombstones and a merge; Chapter 16's picture covers the shape.
- **35, line 127:** the top-k min-heap, one candidate at a time.
- **36, line 65:** a real presigned URL, taken apart (make one with `presignParts`).
- **37, line 93:** a consumer that stalls for a minute: the same clicks by event time and by processing time.
- **37, line 49:** a dead worker's lease running out, on one timeline.
- **38, line 21:** 40 requests a second at 5 ms and at 5 s: 0.2 against 200 in flight.
- **38, line 23:** retries at three layers as a tree of 64 (Check 2 asks for it).
- **39, line 80:** one edit through the design: typed, committed, acked, sent to the others, then a snapshot and its event. If built, in the existing picture, and without the cache or a change of owner (Step 6's findings).

## Text errors, confirmed

None. I recomputed every score, IDF and TF in Chapter 35's worked example, Chapter 34's balances and fees, Chapter 38's burn-rate table and its 52 seconds, Chapter 33's statement counts, Chapter 36's part sizes and Chapter 39's 329 TB: all agree with the text. The only confirmed mistakes are in the pictures of Chapters 36, 38 and 39, listed above.
