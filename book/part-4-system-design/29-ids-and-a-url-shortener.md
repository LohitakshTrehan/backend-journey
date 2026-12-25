# 29 · IDs and a URL shortener: Snowflake, UUIDs and short codes

Every note, message and short link needs an ID, and at scale no single counter can hand them all out. You'll build a Snowflake-style generator in Go that makes 64-bit, time-ordered IDs without asking anyone, with worker IDs leased from Redis and a careful answer to clocks that step back, then design a URL shortener around it.

## You already use IDs

You've given React list items a `key`, called `crypto.randomUUID()` for an optimistic update, and swapped a temporary ID for the server's one when the save came back. On the server, the same choices have bigger consequences.

| On the frontend | On the server |
| --- | --- |
| A `key` that only has to be unique among siblings | An ID unique across every server, forever |
| `crypto.randomUUID()` for a temporary item | A random UUID as a primary key, and what it does to the database's index |
| Sorting a list by `createdAt` | IDs that sort by when they were made, so "newest first" needs no extra column |
| `JSON.parse` turning a big number into a slightly different one | 64-bit IDs that JavaScript can't hold exactly, so APIs send them as strings |

That last row is real. JavaScript's numbers hold every integer exactly only up to 2^53 (`Number.MAX_SAFE_INTEGER` is one less, 9,007,199,254,740,991). The lab's IDs count milliseconds from a starting moment of their own, called their *epoch*, and they pass that limit 25 days after it. X's API (formerly Twitter's) uses this kind of ID: its older version sent each one twice, as the number `id` and the string `id_str`, and its current one sends only strings.

## What an ID has to do

Which properties matter depends on what the ID is for:

| Property | Why you'd want it | Example |
| --- | --- | --- |
| Unique | Two rows with one ID is data loss | Every message in a chat |
| Made without coordination | No round trip, no single point of failure on the write path | A thousand servers creating notes at once |
| Sorted by time | "Newest first" and "everything since this ID" use the ID alone, and new rows go to the end of the index | A feed, a log, a message history |
| Compact | 64 bits fit a `bigint` and index well; 128 bits are twice the size in every index that holds them | Foreign keys in large tables |
| Unguessable | Nobody can walk through your data by counting | Links to private documents |
| Reveals nothing | No creation time, server or volume in it | Public URLs for a business that hides its numbers |

No scheme has every property. A random ID is unguessable but not sorted; a time-ordered one reveals when it was made. You choose by what the ID is for.

## Six ways to make IDs

**A database counter.** Postgres's `bigint GENERATED ALWAYS AS IDENTITY`, or `bigserial`, as Chapter 26's outbox uses. (The notes themselves have had random UUIDs since Chapter 4, from `gen_random_uuid()`.)

- Example: every new row asks the database for the next number: 1, 2, 3.
- Pros: compact, ordered and simple.
- Cons: one database hands out every number, so it's on the path of every write, and shards (Chapter 20) would each count from 1 without a plan. Numbers go out in the order inserts start, not the order they commit, and a rolled-back insert leaves a gap. So "everything since this ID" can miss a row with a smaller number that commits later: Chapter 26's polling relay looks for unpublished rows, not ids above the last one, for that reason. Its history service can compare ids only because each note's writes lock the note's row first, so one note's ids follow commit order. The numbers also tell outsiders how many rows you have, and how fast they grow.

**Blocks of numbers.** Each server reserves a range, such as 1,001 to 2,000, and hands numbers out locally until it needs another. Flickr's "ticket servers", in production since 2006, split the numbers by odd and even instead: each ID is still a round trip, but to either of two MySQL servers, so one can fail.

- Example: a server asks the database for a block of 1,000 once, then makes 1,000 IDs without asking again.
- Pros: compact, and almost no coordination: one round trip per block.
- Cons: IDs from different servers don't sort by time, and a server that restarts loses the rest of its block, leaving gaps.

**Random UUIDs (version 4).** 122 random bits in a 128-bit value.

- Example: `crypto.randomUUID()` gives `3b0c4e8e-...`; every process makes its own, with no realistic chance of two matching.
- Pros: no coordination at all, unguessable, and reveals nothing.
- Cons: 128 bits, and no order. RFC 9562, the current UUID standard, warns that IDs which aren't time-ordered have poor index locality: each insert lands at a random place in a B-tree index (Chapter 16), instead of at its end. That hurts once the index outgrows memory. Almost every insert must then read a page of its own from disk first, while time-ordered IDs keep adding to the last page, which is already in memory. Hard problem 3 measures it.

**Time-ordered UUIDs (version 7).** RFC 9562's newer version: 48 bits of Unix time in milliseconds, then random bits.

- Example: two UUIDv7s made a second apart sort in that order, and each still has up to 74 random bits.
- Pros: no coordination, sorted by time, a standard that libraries and databases support; [ULID](https://github.com/ulid/spec) (Universally Unique Lexicographically Sortable Identifier) is an older format with the same idea, written in 26 characters instead of a UUID's 36.
- Cons: still 128 bits, and the time in it is readable.

**Snowflake IDs.** Twitter's design from 2010, built as it moved from MySQL to Cassandra, which has no way to hand out sequential IDs. An ID is 41 bits of milliseconds since a chosen epoch, 10 bits of worker ID and 12 bits of sequence, in a 64-bit number. A *worker* here is any running process that makes IDs, not Chapter 9's job worker, and its ID is its number, from 0 to 1,023. The 41 bits of milliseconds last about 69 years, so each system picks a recent epoch: the lab's is 2026-01-01, so its IDs run out in 2095. The top bit stays 0, so the ID is a positive signed 64-bit integer, as Postgres's `bigint` and Java's `long` expect. The lab builds this one.

The picture shows the three fields and the one number they make. The sequence counts the IDs one worker makes within a millisecond. Press **Next ID**, then **1 ms later**, and see which one moves the number more.

![A Snowflake ID: 41 bits of time, 10 of worker, 12 of sequence](../images/ch29-layout.png)

*[Click here to play with this interaction](../assets/ch29-layout/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#db6fdbd7-0e70).*

- Example: worker 174 makes up to 4,096 IDs in each millisecond, numbered 0 to 4,095, and no other worker can make the same ones.
- Pros: 64 bits, roughly sorted by time (Twitter promised within a second across machines, aiming for tens of milliseconds), and no coordination per ID. Discord uses them for every message, as part of the key that orders a channel's history.
- Cons: every running worker needs a unique worker ID, the clock can step backwards, an ID reveals its creation time and worker, and one worker can't make more than 4,096 IDs a millisecond.

**Short random codes.** For a URL shortener, a few random characters: 7 characters of 62 kinds (`a-z`, `A-Z`, `0-9`) give 62^7, about 3.5 trillion codes. The last section of this chapter compares them with the other ways to make a short code. In the table below, "unguessable" assumes a secure random source, such as the one `crypto.randomUUID()` uses, and even then RFC 9562 says no UUID should be the only thing that grants access. A Snowflake ID is easy to guess: a known time, one of 1,024 workers, and a sequence that's usually 0.

|  | Bits | Sorted by time | Coordination | Reveals | Unguessable |
| --- | --- | --- | --- | --- | --- |
| Database counter | 64 | Yes | Every ID | Count and growth | No |
| Blocks | 64 | Within a server | Every block | Roughly the count | No |
| UUIDv4 | 128 | No | None | Nothing | Yes, from a secure random source |
| UUIDv7 | 128 | Yes, to the millisecond | None | Creation time | Mostly: up to 74 random bits |
| Snowflake | 64 | Yes, roughly | A worker ID per process | Creation time and worker | No |
| Random short code | About 42 for 7 characters | No | A uniqueness check | Nothing | Against counting, not guessing |

Only the database counter orders events by what caused what, because one server hands out every number; none of the others does. Suppose Bob's reply gets its ID on a server whose clock runs behind: it can get a smaller ID than the message it answers, and sort above it. Two servers with blocks handed out at different times do the same (Ref: DDIA: chapter 9 page 344-345). Snowflake's order is only approximate for the same reason (Ref: DDIA: chapter 8 page 295). When an effect must sort after its cause, use a logical clock, such as Chapter 23's Lamport timestamps. When every node must agree on one order as it happens, you need a single leader or consensus, as Chapter 23's log did, and you pay for it: every number needs a round trip to the leader.

## Worker IDs

A Snowflake generator is only as unique as its worker ID: two processes with the same one will, sooner or later, make the same ID in the same millisecond. Four ways to give each process one:

- **From configuration.** Example: `WORKER_ID=17` in each server's environment. Pros: simple, no dependency. Cons: a person must never give two servers the same number, and copies started by an autoscaler (Chapter 28) need numbers nobody wrote down. A replacement also reuses its predecessor's number at once, a risk this section comes back to.
- **From the orchestrator.** Example: Kubernetes can run pods (Chapter 13) as a [StatefulSet](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/). Each pod gets a fixed, numbered name, `ids-0` to `ids-9`, and its replacement gets the same one. The process takes its worker ID from that number. Pros: stable and automatic. Cons: ties you to that orchestrator, only works for workloads run that way, and also hands the number to a replacement at once.
- **From the machine.** Example: the low 10 bits of the server's IP address. Pros: nothing to store. Cons: two machines can share those bits, and two processes on one machine always do. A collision makes duplicate IDs silently.
- **Leased from a coordinator**, the lab's choice. Example: at startup, a process claims a free number in Redis with `SET ... NX`, which succeeds only if the key doesn't exist yet, and a TTL. It renews the key every few seconds, and gives it back when it stops. Pros: automatic, works with any number of copies up to 1,024, and a crashed process's number comes back after its TTL. Cons: the lease can be lost, and Redis is needed all the time, not only at startup. With the lab's 10-second TTL, `idgen` stopped making IDs about 7 seconds into a Redis outage, and had exited within 10. Every copy does so together, and a Redis that restarts empty stops them all at their next renewal. So this design has "no single point of failure", as the property table puts it, only for outages shorter than the lease. A longer TTL rides out longer outages, but a crashed process's number then takes longer to come back.

Losing the lease is the subtle part. DDIA's own example of a process pause is a lease. A node checks that its lease is valid, then pauses, for garbage collection or because its virtual machine was suspended, and wakes up after the lease has expired, when another node may hold it (Ref: DDIA: chapter 8 page 295-297). The lab defends against it three ways. The process trusts its lease for only four fifths of the TTL, counted from the moment it sent the last renewal. The fifth left over is a margin for pauses and for clocks that disagree, Redis's included: Redis times the key's expiry with its own clock. A renewal that finds the key gone or taken ends the lease at once. And the generator checks the lease before every ID, against both of Go's clock readings: the monotonic one can stop while the machine sleeps, but the time of day keeps counting, so a lease that ran out during the sleep reads as expired. A pause just after that check does no harm, because the ID carries the time of the check, which is earlier than any ID the next holder can make, as long as the two machines' clocks agree within the margin. The same goes for a virtual machine paused by its host, where neither clock moves. The lease still looks valid when the machine wakes, but until its clock is corrected, its IDs carry the old time, and after that the lease reads as expired. In the lab's run, a process frozen with `kill -STOP` for 12 seconds, past its 10-second TTL, logged `lost worker ID 365: ids: the worker ID's lease was lost` the moment it woke, and exited.

The picture shows that freeze, right after a renewal. Stop **Frozen for** at 9 s, between the two deadlines: the process no longer trusts its number, and Redis hasn't given it away yet.

![The process stops trusting its worker ID before Redis gives it away](../images/ch29-frozen-lease.png)

*[Click here to play with this interaction](../assets/ch29-frozen-lease/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#db6fdbd7-0e70).*

Giving a number back needs the same margin. If `Release` simply deleted the key, another process could take the number in the same millisecond, and repeat the old holder's last IDs. In a test of that, 289 of 300 handovers repeated one, and a new holder whose clock runs behind repeats more. So `Release` ends the lease, then leaves the key in place for the margin, 2 seconds here, before anyone else can take the number.

A number from configuration or a StatefulSet has no such pause. The replacement starts at once, perhaps on a machine whose clock runs behind, and it can't know the time in its predecessor's last ID. The usual cure is to wait before making the first ID. Twitter's Snowflake did that after claiming its worker ID, for 10 seconds in its sample configuration.

A lease in one Redis isn't proof against every failure. If Redis fails over and loses the write that recorded a lease, two processes can hold the same worker ID. A fencing token (Chapter 22) doesn't help here: it needs a resource that checks it, and nothing checks a worker ID when an ID is made. So where duplicate IDs would be costly, take worker IDs from a consensus store such as etcd or ZooKeeper (Chapter 23), which keeps an acknowledged write when its leader fails.

## Clocks that step back

The time in an ID comes from the machine's time-of-day clock, which NTP corrects. When a clock ran fast, NTP can step it backwards, and the next IDs would be smaller than the last ones, or even repeat them (Ref: DDIA: chapter 8 page 288-289). A monotonic clock never goes back, but its value means nothing across machines, so it can't go into an ID. In Go, `time.Now()` carries both readings, and `now.Sub(Epoch)` uses the time of day, because `Epoch` has no monotonic reading. Four answers:

- **Wait it out**, the lab's choice for small steps. Example: the clock steps back 5 ms, so the generator sleeps 5 ms and carries on. Pros: IDs keep increasing, and callers barely notice. Cons: every caller waits, so it only works for short steps.
- **Refuse**, the lab's choice for big steps, over 10 ms. Example: the clock steps back a whole second, so `Next` returns `ErrClockMovedBackwards` until the clock is back within 10 ms of the last ID's time, and then waits out the rest. Pros: no duplicates, no stall; the error is visible and can alert someone. Cons: no IDs from this worker for a while. Twitter's Snowflake refused in this case.
- **Keep the old time.** Example: keep using the last ID's millisecond, and its sequence, until the clock catches up. Pros: never stalls. Cons: the 4,096 IDs of one millisecond must stretch over the whole step back, and the IDs' times are wrong while they do.
- **Avoid big steps.** Example: run NTP so it slews (slows or speeds the clock gently) rather than steps, or *smear* a leap second (Chapter 22): spread the extra second over a whole day, as Google's time servers do. Pros: no step to handle. Cons: it depends on every machine's configuration, so the generator still needs one of the answers above.

The lab's generator gives the first two answers. The picture starts with a step of 15 ms, too big to wait out. Move **Steps back by** to 10 ms or less, and the errors go, leaving only a wait.

![A small step back makes callers wait, and a big one gives them errors first](../images/ch29-clock-back.png)

*[Click here to play with this interaction](../assets/ch29-clock-back/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#db6fdbd7-0e70).*

## IDs in JSON

A Snowflake ID is a 64-bit integer, and in JavaScript every number is a 64-bit float, with 53 bits for the digits. Above 2^53, a float can't hold every integer, so `JSON.parse` rounds. The ID in this chapter's first picture, 127186195276554241, came back from `JSON.parse` in Node as 127186195276554240: the ID made just before it, in the same millisecond. Two different notes would become one in the browser. Printing a number changes digits too: JavaScript writes only as many as it needs to read the same float back. So 127186195272359936, which a float does hold exactly, prints as 127186195272359940, a different ID.

The fix is to send IDs as strings, `"id":"127186195276554241"`, and to treat them as opaque strings on the client, which is all a client needs to do with an ID anyway. The lab's `ID` type writes itself to JSON that way. `BigInt` can hold them exactly, but `JSON.parse` won't make one for you.

## Designing a URL shortener

A shortener turns `https://example.com/a/very/long/path?with=parameters` into `https://sho.rt/aZ3kQ9x`, and sends anyone who follows the short link to the long one. Here it is in Chapter 25's seven steps.

**1. Requirements.** Make a short link, with an optional custom code and expiry, and send anyone who follows it to the long URL. Redirects are the hot path: say under 50 ms at p99, and 99.99% available. A link, once made, must never be lost, and only its owner may change where it points.

**2. Estimate.** 100 million new links a month is about 40 a second. If each link is followed 100 times, that's 4,000 redirects a second on average, more at peak. Five years of links at 500 bytes each is 6 billion links and 3 TB, 9 TB with three copies.

**3. API.** `POST /links`, given a long URL and optionally a custom code and an expiry, answers 201 with the short link. `GET /{code}` answers with a redirect, 404 for a code that doesn't exist, or 410 for one that has expired.

**4. Data model.** One row per link, found by its code: `links (code, url, owner_id, created_at, expires_at)`, with an index on `owner_id` for a user's own list.

**5. High-level design.** Clients reach redirect servers through a load balancer. A redirect looks its code up in a cache, then in the store, and each click goes out as an event to a separate analytics service (Chapter 26), so a slow analytics database never slows a redirect. New links go through the same servers, which make the code and write the row.

These are step 5's boxes and arrows, with step 2's numbers. Trace one click along the blue path: the event that counts it leaves the path at the servers.

![A redirect looks up one code, and counting the click happens outside it](../images/ch29-shortener.png)

**6. Deep dives.** Three parts decide whether the design holds at these numbers: how codes are made, how the redirect answers, and where the links live.

**Four ways to make the short code.** All four write codes in *base 62*, with 62 digits: `0` to `9`, `a` to `z` and `A` to `Z`. Hexadecimal does the same with 16. The number 125 is two 62s and a 1, so in base 62 it's `21`.

- **A hash of the URL.** Example: take the first 7 base-62 characters of the URL's SHA-256. Pros: no state to make a code, and the same URL always gets the same code. Cons: two different URLs can share 7 characters, so every new code needs a check and a fallback; and two users shortening the same URL share one code, so neither gets their own statistics or can delete it alone.
- **An ID, encoded in base 62.** Example: a Snowflake ID in base 62 is at most 11 characters; a database counter needs only 7 characters for its first 3.5 trillion links. Pros: unique without any check. Cons: a counter's codes are sequential, so anyone can count your links or walk through them; a Snowflake's are long and reveal when they were made. Shuffling a counter's bits with a reversible function hides the order and keeps the codes short. Example: run the counter through a small cipher, keyed with a secret, that maps the 62^7 codes onto themselves (format-preserving encryption, such as NIST's FF1). Pros: codes as short as a counter's, unique without a check, and in no visible order. Cons: a weak function, such as multiplying by a constant, can be worked out from a few codes; a keyed cipher can't, but its key is one more secret to guard.
- **Random characters, checked.** Example: pick 7 random characters and insert them with a unique constraint, trying again on a clash. With 6 billion links stored, a new random code clashes about 0.17% of the time. Pros: short, impossible to count or walk through, and no coordination beyond the insert. They resist counting, not guessing: with 6 billion links stored, about 1 random guess in 590 finds one, so private links need longer codes. Cons: an extra attempt now and then, more often as the space fills.
- **A pool of codes made ahead.** Example: a key-generation service fills a table with unused random codes, and each server takes 1,000 at a time. Pros: the write path does no checking. Cons: another service to run, and codes held by a server that crashes are lost, which costs nothing but space.

**How to redirect.** `301 Moved Permanently` lets browsers and caches remember the redirect, so later clicks may never reach you. `302 Found` (or `307`) isn't cached unless you say so, so every click comes back: that costs more, but lets you count clicks, and change or disable a link later. It also lets a link expire: a browser that remembered a 301 goes on following it, and never sees the 410. Choose 302 when you need any of these; a 301 is the cheaper choice for links that never change or expire.

**Where to store it.** The data is one lookup by code, read far more often than written. Two choices:

- **A key-value store**, such as DynamoDB or Cassandra (Chapter 17). Example: the code is the partition key and the long URL the value. Pros: a lookup by key at any size, with sharding built in. Cons: listing one user's links needs a second table or index, and it's another system to run.
- **Postgres**, with the code as primary key. Example: step 4's `links` table. Pros: the team already runs it, and a user's links are one more index. Cons: about 40 writes a second is easy for one primary, but 6 billion rows, 3 TB in each copy, make backups, index builds and vacuum slow, so past some size it needs shards (Chapter 20). Reads go to replicas and the cache.

Either way, spread the links across shards by a hash of the code (Ref: DDIA: chapter 6 page 203-205), put Chapter 8's cache in front for the hot links, and a CDN (Chapter 36) at the edge for the hottest. A CDN that answers the redirect hides those clicks, as a 301 does, and keeps serving a changed or disabled link until its copy expires: count clicks from its logs, or let it keep a redirect for only a few seconds.

**7. Trade-offs and next steps.** The design trades cost for control: a 302 brings every click back, a request each time, so you can count clicks and change or expire links, and random codes cost an extra insert now and then. Custom codes (`sho.rt/launch`) need the same uniqueness check, and expiry is a column, or a TTL. Next: abuse needs checks against lists of malicious sites, and Chapter 27's rate limits per user. At 10 times the load, most redirects must come from the cache and the CDN, and the analytics service must keep up with 40,000 click events a second. Hard problem 1 builds it.

## What the lab builds

`snowflake.go` holds the generator: `Next`, which you write, packs time, worker and sequence into an ID, waits out small clock steps and refuses big ones; `Decode` splits an ID; and `ID` writes itself to JSON as a string. `lease.go` leases a worker ID from Redis: `Acquire`, `Renew` and two Lua scripts, which you write, and `KeepAlive`, complete. `clock.go` has the clock and a fake for the tests, and `cmd/idgen` serves IDs over HTTP, both complete.

## Read alongside

**Core, this week:**

- **DDIA** chapter 9, "Sequence Number Ordering", page 343-348, which goes on to the Lamport timestamps of Chapter 23. Chapter 8, "Monotonic Versus Time-of-Day Clocks", page 288-289.
- **AlgoMaster** System Design Interviews: [Generating Unique IDs](https://algomaster.io/learn/system-design-interviews/generating-unique-ids) and [Design URL Shortener](https://algomaster.io/learn/system-design-interviews/design-url-shortener).
- **Jordan has no life** (YouTube): [Design a URL Shortener (TinyURL, Bit.ly)](https://www.youtube.com/watch?v=xFeWVugaouk).
- **Free:** Twitter's [Snowflake README](https://github.com/twitter-archive/snowflake/tree/snowflake-2010), from 2010. Flickr's [Ticket Servers: Distributed Unique Primary Keys on the Cheap](https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/). RFC 9562, [Universally Unique IDentifiers (UUIDs)](https://www.rfc-editor.org/rfc/rfc9562), sections 5.4 and 5.7 for versions 4 and 7, and 2.1 and 6.11 on index locality.

**Go deeper:**

- **DDIA** chapter 8, "Process Pauses", page 295-299, which opens with a lease like the lab's. Chapter 6, "Partitioning by Hash of Key", page 203-205.
- **AlgoMaster** System Design Interviews: [Design Pastebin](https://algomaster.io/learn/system-design-interviews/design-pastebin).
- **Jordan has no life:** [Design PasteBin](https://www.youtube.com/watch?v=V_yOcipUqUE).
- **Free:** Discord's [How Discord Stores Billions of Messages](https://discord.com/blog/how-discord-stores-billions-of-messages). Redis's [SET](https://redis.io/docs/latest/commands/set/) command and [Distributed Locks with Redis](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/). Go's [time](https://pkg.go.dev/time) package, on its monotonic clock. X's [X IDs](https://docs.x.com/fundamentals/x-ids) page, on `id_str`. MDN's [Number.MAX\_SAFE\_INTEGER](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/MAX_SAFE_INTEGER) and [301 Moved Permanently](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/301).

## Lab

The lab is a Go module in `labs/ch29-ids/` (module `ids`, with go-redis v9.22, the last release that supports Go 1.25). Its tests need Redis, as Chapter 27's did, on `TEST_REDIS_URL` (default `redis://localhost:6379`), and give each run a key prefix of its own. Each command has `-timeout 60s`, so a `Next` that never returns fails within a minute, not Go's default of 10:

```bash
cd labs/ch29-ids
go test -timeout 60s ./...
```

The starter has these files:

- `snowflake.go`: `Next`, `Decode` and `MarshalJSON`, which you write; the constants, options and `NewGenerator`, complete
- `lease.go`: `Acquire`, `Renew` and the two Lua scripts, which you write; `KeepAlive`, `Release` and `ValidAt`, complete
- `clock.go`, with `SystemClock` and the tests' `FakeClock`, and `cmd/idgen/main.go`, the HTTP service, both complete
- `ids_test.go`, 17 tests

At the start, 16 fail; the one that passes checks that worker IDs stay within 10 bits.

### Step 1: the generator

Write `Decode`, then `Next`:

```go
// Decode splits an ID into its time, worker and sequence.
func Decode(id ID) Parts {
	// TODO (Chapter 29): the top 41 bits (below the sign bit) are milliseconds since Epoch, the next
	// 10 the worker, the last 12 the sequence. Shift right, and mask with MaxWorker and MaxSequence.
	return Parts{}
}
```

```go
// Next returns a new ID, larger than every ID this generator has returned before.
func (g *Generator) Next() (ID, error) {
	// TODO (Chapter 29): hold g.mu for the whole call, and loop:
	// 1. now := g.clock.Now(). If there's a lease and it isn't ValidAt(now), return ErrLeaseExpired.
	// 2. ms := now.Sub(Epoch).Milliseconds(); outside 0 to maxMillis, return ErrTimeOutOfRange.
	// 3. If ms < g.last, the clock stepped back. If it stepped back more than g.maxBackward, return
	//    an error that wraps ErrClockMovedBackwards (fmt.Errorf with %w); otherwise g.clock.Sleep
	//    for the difference, and go round the loop again.
	// 4. If ms == g.last: when g.seq is already MaxSequence, Sleep until the next millisecond starts
	//    and go round again; otherwise add 1 to g.seq. If ms is new, set g.last = ms and g.seq = 0.
	// 5. Return ms << (WorkerBits+SequenceBits) | g.worker << SequenceBits | g.seq, as an ID.
	return 0, errors.New("TODO: Next")
}
```

```bash
go test -race -timeout 60s -run 'Layout|Increase|Sequence|Step|Concurrent|Workers|Epoch' ./...
```

<details><summary>Hint 1: one loop, three ways round it</summary>

The loop only goes round again after a sleep: when the clock stepped back a little, or when the millisecond's 4,096 IDs are used up. Every other path returns. Read the clock at the top of each pass, never once before the loop, so a pass after a sleep sees the new time. Read it only once a pass, too: the ID must carry the time its lease was checked at.

</details>

<details><summary>Hint 2: how long to sleep for a full millisecond</summary>

Until the next millisecond starts: `Epoch.Add(time.Duration(g.last+1) * time.Millisecond).Sub(now)`. The test's fake clock stands 0.3 ms into a millisecond, so it checks that the sleep is 0.7 ms, not a whole one.

</details>

### Step 2: IDs in JSON

Write `MarshalJSON`, so an ID becomes a JSON string:

```go
// MarshalJSON writes the ID as a string. JavaScript's numbers hold integers exactly only up to 2^53,
// and these IDs pass that about 25 days after the epoch, so a browser would round them.
func (id ID) MarshalJSON() ([]byte, error) {
	// TODO (Chapter 29): the ID's decimal digits, in double quotes (strconv.Quote).
	return []byte(id.String()), nil
}
```

```bash
go test -timeout 60s -run JSON ./...
```

The test takes an ID made 30 days after the epoch, with sequence 1, checks that a float64 can't hold it exactly, and that it survives a round trip through JSON.

### Step 3: leasing a worker ID

Write the two scripts, `Acquire` and `Renew` in `lease.go`:

```go
// renewScript extends the key's TTL only if it still holds this lease's token.
// KEYS[1]: the worker ID's key. ARGV: the token, the TTL in milliseconds. Returns 1, or 0 if lost.
var renewScript = redis.NewScript(`
-- TODO (Chapter 29): if GET KEYS[1] equals ARGV[1], return the result of PEXPIRE KEYS[1] ARGV[2];
-- otherwise return 0. One script, so nothing can change the key between the check and the update.
return 0
`)
```

```go
// releaseScript gives the worker ID back only if the key still holds this lease's token. It doesn't
// delete the key: 'released' replaces the token, so no renewal can extend the key any more, and the
// key lives on for a margin before anyone else can take the ID.
// KEYS[1]: the worker ID's key. ARGV: the token, the margin in milliseconds. Returns 1, or 0 if lost.
var releaseScript = redis.NewScript(`
-- TODO (Chapter 29): if GET KEYS[1] equals ARGV[1], SET KEYS[1] to 'released' with PX ARGV[2], the
-- margin, and return 1; otherwise return 0. Don't delete the key: the ID has to rest for the margin.
return 0
`)
```

```go
// Acquire leases a free worker ID: it tries them from a random start, so processes starting
// together don't all race for worker 0, and claims the first with SET NX and the TTL. When Redis's
// answer gets lost, go-redis sends the command again, which then finds this process's own key, so the
// search goes on: that worker ID is wasted until its TTL ends, but nobody else gets it.
func Acquire(ctx context.Context, rdb redis.UniversalClient, prefix string, ttl time.Duration, opts ...LeaseOption) (*Lease, error) {
	cfg := leaseConfig{workers: MaxWorker + 1, clock: SystemClock{}}
	for _, opt := range opts {
		opt(&cfg)
	}
	// TODO (Chapter 29):
	// 1. Make a token with newToken(), and pick a random start from 0 to cfg.workers - 1
	//    (crypto/rand's rand.Int, with big.NewInt(cfg.workers) from math/big, which you import).
	// 2. Try the worker IDs from start, wrapping around: for each, note began := cfg.clock.Now(),
	//    then rdb.SetNX(ctx, workerKey(prefix, id), token, ttl). On an error, return it. On true,
	//    build the Lease (ID, rdb, key, token, ttl, clock), call l.extend(began), and return it.
	// 3. If every worker ID is taken, return ErrNoWorkerID.
	return nil, ErrNoWorkerID
}
```

```go
// Renew extends the lease by its TTL, if it still holds the key. If another process holds it, or
// it has expired, Renew returns ErrLeaseLost and the lease is no longer valid.
func (l *Lease) Renew(ctx context.Context) error {
	// TODO (Chapter 29): note began := l.clock.Now(), run renewScript with the key, the token and the
	// TTL in milliseconds, and read its answer with .Int(). On a Redis error, return it. On 0, call
	// l.end() and return ErrLeaseLost. On 1, call l.extend(began) and return nil. Ask Redis even when
	// the lease's own deadline has passed: while the key holds your token, the worker ID is yours.
	return ErrLeaseLost
}
```

```bash
go test -race -timeout 60s -run 'Acquire|Renew|Release|Lease|KeepAlive|Losing' ./...
go test -race -timeout 60s -count=3 ./...
```

The lease tests use real time with short TTLs (200 to 400 ms), and the whole suite takes about 3 seconds. A renewal that finds its key gone or taken must end the lease. One that can't reach Redis must return the error and keep the lease's deadline, so `KeepAlive` can try again at its next tick. One that comes late, after your deadline but before the key's, makes the lease valid again. Note `began` before each call, as the comments say. Redis starts the TTL when the command reaches it, which is a little later, so your deadline comes before the key's. If you noted it after the answer, a slow reply could push your deadline past the key's.

<details><summary>Hint 1: why the token</summary>

Every lease has a random token, stored as the key's value. Renewing and releasing check it first, in the same script, because the key you set may have expired and been claimed by another process. A plain `PEXPIRE` or `SET` would extend or overwrite their lease, not yours.

</details>

### Step 4: two services, and a pause

Run the service, ask it for IDs, and decode one:

```bash
REDIS_URL=redis://localhost:6379 PORT=8089 go run ./cmd/idgen
```

```bash
curl -s localhost:8089/id
curl -s localhost:8089/decode/127186195276554241
```

Each answer has the ID as a string, with its time, worker and sequence. Start a second copy in another terminal with `PORT=8090`: its log says it leased a different worker ID. Stop both with Ctrl-C: each gives its worker ID back, and 2 seconds later, once the margin has passed, `redis-cli --scan --pattern 'ids:worker:*'` prints nothing.

Then build the service, run it in the background, and freeze it past its 10-second TTL, as a long garbage-collection pause or a suspended virtual machine would. The `&` runs the service as background job 1, which `%1` names. `kill -STOP` freezes a process where it stands, without ending it, and `kill -CONT` lets it go on:

```bash
go build -o idgen ./cmd/idgen
REDIS_URL=redis://localhost:6379 ./idgen &
sleep 1; kill -STOP %1; sleep 12; kill -CONT %1
```

In the reference's run, the moment it woke it logged `lost worker ID 365: ids: the worker ID's lease was lost` and exited, rather than make IDs with a worker ID another process might hold.

## Break it

1. **Forget the sequence's limit.** In `Next`, never wait for a full sequence: replace `g.seq == MaxSequence` with `false`. With `go test -timeout 60s ./...`, two tests always fail, and two more do on a machine fast enough to make over 4,096 IDs in a millisecond. The first of the two is `TestFullSequenceWaitsForTheNextMillisecond`, with `the 4,097th ID = {Time:2026-01-01 00:00:05 +0000 UTC Worker:3 Sequence:0}, want the next millisecond with sequence 0`. Sequence 4,096 needs a 13th bit, the worker's lowest, so the `|` that joins the parts sets that bit and leaves the sequence bits at 0. Worker 3's lowest bit is already set, so the 4,097th ID above is its first ID of the millisecond again; worker 1 repeats itself the same way, and worker 2 would make worker 3's first ID. `TestTwoWorkersNeverCollide` shows the result: `ID 29360132096 was made twice: first by worker 1, then by worker 1`.
2. **Ignore the clock stepping back.** Replace `ms < g.last` with `false`. Three tests fail. `TestSmallStepBackIsWaitedOut` fails with `after a 5 ms step back, got 37727776768, not above 37748748288`: the generator went back in time with the clock. `TestLargeStepBackIsRefused` fails with `Next after a 1 s step back: err = <nil>, want ErrClockMovedBackwards`.
3. **Renew without the token.** Make the renew script a plain `PEXPIRE`. `TestRenewKeepsTheLeaseAndExpiryFreesIt` fails with `A renewing after B took the worker ID: err = <nil>, want ErrLeaseLost`: A's renewal extended B's key, and A would go on making IDs with B's worker ID.
4. **Send numbers to JavaScript.** Make `MarshalJSON` write the digits without quotes. `TestIDsTravelAsJSONStrings` fails with `JSON = {"id":10871635968004097}, want {"id":"10871635968004097"}: as a string, so a browser can't round it`. In Node, `JSON.parse("10871635968004097")` gives 10871635968004096.

## Check

**1. Why can't you simply use a database's auto-increment column for every ID in a sharded system?**

<details><summary>Answer</summary>

One counter means one place that every insert must visit, which is a bottleneck and a single point of failure, and each shard would have its own counter producing the same numbers. You can give shards separate ranges, or odd and even numbers, but then IDs stop sorting by time across shards, and adding a shard means re-planning the ranges. A Snowflake generator gives each process its own part of the ID space through the worker ID, and the time bits keep IDs roughly sorted across all of them.

</details>

**2. What goes wrong if two running processes share a worker ID?**

<details><summary>Answer</summary>

Both make IDs from the same time, the same worker bits and a sequence that starts at 0 each millisecond, so whenever both make an ID in the same millisecond, the first ones match exactly. Nothing reports it: the second insert fails on a unique key if you're lucky, and overwrites or merges data if you're not. That's why the lab leases worker IDs, checks the lease before every ID, and stops when the lease is lost.

</details>

**3. Why does the lab wait out a 5 ms step back but refuse a 1-second one?**

<details><summary>Answer</summary>

Waiting holds the generator's lock, so every caller waits too. Five milliseconds is shorter than many requests take anyway, and nobody notices. A second of stalled requests is an outage, and the clock may have stepped back further still. Refusing quickly with a clear error lets callers retry another process, and lets monitoring see that a clock is misbehaving.

</details>

**4. Your API returns Snowflake IDs as JSON numbers, and the web app sometimes shows the wrong note. Why?**

<details><summary>Answer</summary>

`JSON.parse` turns every number into a 64-bit float, which holds integers exactly only up to 2^53. The IDs are larger, so the browser rounds them, and two IDs from the same millisecond can round to the same number. The app then fetches or updates the wrong note. Send IDs as strings, as the lab's `ID` type does, and treat them as opaque strings in the client.

</details>

**5. For a URL shortener, would you choose a hash of the URL, a counter in base 62, or random codes? Why?**

<details><summary>Answer</summary>

Random codes, checked by a unique insert, for most shorteners: 7 characters give 3.5 trillion codes, nobody can count or walk through them, every user gets their own code for the same URL, and clashes are rare and cheap to retry. A hash makes equal URLs share a code, which breaks per-user statistics and deletion, and still needs a clash check. A plain counter gives the shortest codes but lets anyone enumerate every link, unless you shuffle its bits; that's worth it when codes must be as short as possible.

</details>

## Hard problems

**1. Build the shortener.** Add a Go service with `POST /links` (a long URL in, a short code out) and `GET /{code}` (a redirect), storing links in Postgres. Make codes from 7 random base-62 characters with a unique constraint and a retry, accept custom codes, cache lookups in Redis, and record clicks as events rather than in the redirect. Done when tests show a redirect for a new link, a 404 for an unknown code, a clash resolved by a retry (force one by seeding the random source), and that the redirect answers while the click store is down. Your write-up says whether you chose 301 or 302, and why.

**2. Block allocation.** Write a second generator that reserves blocks of 1,000 numbers from Postgres (one `UPDATE ... RETURNING` per block) and hands them out locally. Done when 8 goroutines on 3 generators make 100,000 unique numbers with 100 or so round trips to the database, and your write-up compares its numbers' order and gaps with Snowflake's, after you restart one generator halfway.

**3. UUIDv7 against Snowflake in an index.** Insert 1 million rows keyed by UUIDv4, by UUIDv7 and by Snowflake IDs into three Postgres tables, and compare the time to insert, the size of each primary key index, and how many index pages a range query by time reads. Two of the three tables can answer that query from the primary key alone. Find the one that can't, give it what it needs, and count that too. Postgres 16 has no function for UUIDv7, so make them in Go, with `github.com/google/uuid`'s `NewV7`. Done when your write-up has the table, and explains what RFC 9562 means by poor index locality using your numbers.

**4. Keep the old time.** Add a third answer to a clock that steps back: keep using the last millisecond, with its sequence, until the clock catches up, and refuse only when that millisecond's 4,096 IDs run out. Done when a test steps the fake clock back 2 seconds and still gets increasing IDs, and your write-up says what the IDs' times claim during those 2 seconds, and who could be misled by it.

<details><summary>Answer</summary>

Every ID made during the step back claims the time of the last ID before it, so their creation times are wrong by up to 2 seconds, all in the same millisecond. The clock ran fast before it stepped back, so those times are ahead of the real time. Anything that reads the time out of an ID is misled: a feed that sorts these posts after posts other machines made later, a query for "IDs since 14:00:05", or another machine's check that rejects IDs from the future. And the generator can make only 4,096 IDs in that time, about 2 a millisecond over the 2 seconds, so a busy worker runs out and refuses anyway.

</details>

**5. Leases from consensus.** Replace Redis with etcd for worker IDs: a lease with a TTL, keys attached to it, and keep-alives, using its Go client. Done when two processes can't hold the same worker ID even if you restart etcd's leader in the middle, and your write-up says what the Redis version would have done in the same failure, and why Chapter 23's consensus makes the difference.

## Write-up

In `notes/ch29.md`, write three things. First, the ID scheme you'd choose for three things in the notes app: note IDs, the history service's event IDs (Chapter 26), and share links. Give each its reason. Second, what your Step 4 pause showed. Third, your design for the shortener: the code scheme, the redirect status, the storage and the cache, each with what you gave up.

## At work

For a service you know:

1. Find how it makes IDs for its main records: a database counter, UUIDs, a Snowflake-style generator, or something else. Note what it gives up, from the property table in this chapter.
2. Find whether any API sends 64-bit IDs to a browser as numbers. If one does, check whether the client ever reads them as numbers.
3. If it uses a time-based ID, find what happens when the clock steps back.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
