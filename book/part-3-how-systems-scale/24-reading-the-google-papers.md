# 24 · Reading the Google papers

Six papers, from 2003 to 2012, shaped the data systems you use, and design reviews at Google still cite them. You'll read each with the same five questions, see what each gave up, and build Spanner's TrueTime commit wait in Go.

## How to read a systems paper

You've read specs before: an RFC, a TC39 proposal, a design doc for a new frontend framework. A systems paper is the same kind of document, written after the system shipped. It states a problem, the assumptions that made it solvable, the design, and measurements that argue the design works. The hard part is reading it for what it decided, not for every detail.

S. Keshav's [How to Read a Paper](https://web.stanford.edu/class/ee384m/Handouts/HowtoReadPaper.pdf) suggests three passes. The first takes 5 to 10 minutes: the title, abstract and introduction, the section headings, and the conclusions. The second takes up to an hour: read it all, look hard at the figures, and skip the proofs. The third, for the papers that matter most to you, rebuilds the work in your head and questions each assumption. For each of this chapter's papers, the second pass is enough if you can answer five questions:

| Question | Where to look |
| --- | --- |
| What workload and what failures was it built for? | The introduction and the assumptions |
| What's the one big idea? | The design overview, usually its first figure |
| What did it give up for that idea? | The consistency model, and what the paper calls out of scope |
| How does it recover when a machine dies? | The fault tolerance section |
| What replaced it, and why? | Later papers and talks, and this chapter's last section |

Your write-up answers them in one page per paper. The sections below give each paper's answers in brief, to check yours against, not to replace the reading.

Keep this map while you read. Four of the papers describe systems that use one another.

![Four of the six papers describe one stack](../images/ch24-paper-stack.png)

## GFS: a file system for big files on cheap machines (2003)

The Google File System was built for a workload unlike a laptop's. Machines fail all the time, so failure is normal, not exceptional. Files are huge, many gigabytes each. Most writes append to the end of a file, and most reads stream through it. The paper's largest clusters had over 1,000 storage machines.

One master holds all the metadata in memory: the file names, which chunks make up each file, and where each chunk lives. A file is split into 64 MB chunks, and each chunk is stored on three chunkservers by default. A client asks the master where a chunk is, then reads and writes the data directly with the chunkservers, so the master stays off the data path. It's like a page that fetches a manifest from one server, then downloads the assets from a CDN.

What it gave up is a simple consistency model. Record append, its main write, adds a record atomically "at least once": after a retry, a file can hold the same record twice, or padding between records. Readers deal with it, with record IDs to skip duplicates and checksums to skip padding. The single master keeps the design simple, and it's a single point that must be replicated: its operation log is copied to other machines, so a new master can take over. Every file's metadata must fit in its memory, which the paper called no serious limit; Google later outgrew it. Hadoop's HDFS follows the same design, with a NameNode as its master (Ref: DDIA: chapter 10 page 397-399). Google replaced GFS with Colossus, which keeps its metadata in Bigtable, spread across many machines, instead of in one master's memory.

## MapReduce: batch jobs that survive failures (2004)

MapReduce gives a programmer two functions to write. `map` turns each input record into key-value pairs; the framework groups all the values for each key, which is called the shuffle; `reduce` turns each key and its values into output. You've written the same shape with `Array.map`, a group-by, and `reduce`, on one machine. MapReduce runs it on thousands, over files in GFS (Ref: DDIA: chapter 10 page 399-403).

Its big idea is that recovery means running a task again. The master gives tasks to workers and pings them. When a worker dies, its finished map tasks run again elsewhere, because their output was on its local disk, and its unfinished tasks are rescheduled. A reduce task writes to a temporary file and renames it when it's done, an atomic operation, so a reduce that ran twice still commits one output; the master ignores a second report of a finished map task. If `map` and `reduce` are deterministic, the result equals that of a run without failures. Near the end of a job, the master also starts backup copies of the slowest tasks, the stragglers, and takes whichever copy finishes first. Without backup tasks, the paper's sort took 44% longer.

What it gave up is speed between stages: every stage writes its whole output to disk before the next one starts, which later systems such as Spark avoid. Google designed it for frequent faults because, in its data centers, a batch task is often stopped to make room for a more important one (Ref: DDIA: chapter 10 page 417-418). Chapter 37 builds a MapReduce word count.

## Bigtable: a sorted map across thousands of machines (2006)

Bigtable stores "a sparse, distributed, persistent multidimensional sorted map". A value is found by its row key, its column, and a timestamp, so each cell keeps several versions. Rows are kept sorted by key, and a table is split into tablets, ranges of rows, as in Chapter 20's key ranges that split (Ref: DDIA: chapter 6 page 202-203). Each tablet server serves many tablets.

Under each tablet is Chapter 16's LSM-tree: a write goes to a commit log in GFS and to an in-memory table, which is flushed to SSTable files in GFS when it fills up, and the files are merged in the background (Ref: DDIA: chapter 3 page 76-79). Bigtable needs Chubby, too: to elect its single master, to keep track of live tablet servers, and to hold the location of the root of a three-level index, like a B-tree's, that tells clients which server has each tablet. Clients cache that index, so most reads go straight to the right server.

What it gave up is transactions across rows: an update is atomic only within one row. Apache HBase is its open-source copy, and Cassandra borrowed its data model, both from Chapter 17.

## Chubby: a lock service on Paxos (2006)

Chubby is a lock service for "coarse-grained" locks, held for hours or days, such as the right to be a system's master, rather than for the length of one request. A Chubby cell usually has five replicas, which run Paxos to elect a master and agree on every change. It also stores small files, so the same service holds a lock and the address of whoever holds it. Its most popular use, the paper found, was as a name server.

Clients keep a session alive with KeepAlive calls, which extend a lease, 12 seconds by default. A lock holder can ask for a sequencer: the lock's name, its mode and a generation number that grows each time the lock is acquired. A server checks the sequencer before acting on a request, which is Chapter 22's fencing token, under another name. GFS and Bigtable use Chubby to elect their masters. ZooKeeper took many of its ideas, and Chapter 23's lab built a small Chubby of your own (Ref: DDIA: chapter 9 page 370-372).

What it gave up is throughput: every change goes through Paxos across five machines, so Chubby suits rare, important decisions, not a lock per request.

## Dynamo: availability first (Amazon, 2007)

Dynamo isn't Google's, but it's the counterpoint every design review needs. Amazon built it for services such as the shopping cart, which had to accept writes even while disks failed, networks broke, or a data center was lost, with targets such as answering 99.9% of requests within 300 ms. So it puts availability ahead of consistency (Ref: DDIA: chapter 5 page 177-191):

- Consistent hashing with virtual nodes spreads keys over the nodes, as in Chapter 20.
- Each key has N replicas, and a write or read waits for W or R of them, the quorums of Chapter 19. There's no leader.
- When a replica is down, a sloppy quorum writes to another node, which hands the write back later: hinted handoff.
- Concurrent writes become conflicting versions, tagged with vector clocks; the application merges them. A vector clock keeps one counter per replica that handled the key. A version came after another if each of its counters is at least the other's; if neither did, the writes were concurrent (Ref: DDIA: chapter 5 page 184-191). A cart's merge keeps every added item, so a deleted item can reappear.
- Replicas compare Merkle trees, hashes of their key ranges, to find and repair what differs.

Here is that rule on one cart, copied to two replicas, X and Y. One clock covers another when each of its counters is at least the other's. Press **They meet**. Then **Start again**, change only one side, and let them meet.

![If neither clock covers the other, both carts are kept](../images/ch24-vector-clocks.png)

*[Click here to play with this interaction](../assets/ch24-vector-clocks/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#ef75a046-fb5a).*

Cassandra and Riak followed its design. Amazon's DynamoDB, despite the name, "shared most of the name of the previous Dynamo system but little of its architecture": each partition's replicas use Multi-Paxos, with a leader.

## Spanner: transactions across the planet (2012)

Spanner is a database with SQL-like queries and serializable transactions across data centers, and its timestamps agree with real time. Data is split into ranges, and each range's replicas, spread over data centers, form a Paxos group with a leader. A transaction over several groups runs two-phase commit, from Chapter 23, but each participant, coordinator included, is a whole Paxos group. So a single crashed machine doesn't leave the others in doubt, which was 2PC's weak spot.

Its promise is external consistency: if transaction T1 commits before T2 starts, T1's timestamp is smaller. That's linearizability for transactions, Chapter 23's strict serializability. With such timestamps, a read at any timestamp sees a consistent snapshot of the whole database, without locks. Ordinary clocks can't give it, as Chapter 22 showed: two machines' clocks disagree.

TrueTime makes the disagreement explicit. `TT.now()` returns an interval, \[earliest, latest\], that is guaranteed to contain the true time. Time masters in each data center have GPS receivers or atomic clocks; every machine polls them every 30 seconds, and assumes its own clock drifts up to 200 µs per second in between. So the interval's half-width, ε, is a sawtooth: about 1 ms right after a poll, rising to about 7 ms before the next, and 4 ms on average (Ref: DDIA: chapter 8 page 289 and 293-295).

Commit wait turns that into ordering. The leader picks the commit timestamp s = `TT.now().latest`, so s is at or after the true time. Then it waits until `TT.after(s)` is true, about 2ε, before any client sees the commit. When the client hears of it, s has certainly passed, so any transaction that starts afterward, anywhere, gets a timestamp above s. The paper says the wait usually overlaps with Paxos replication, which the commit needs anyway. In its benchmarks, though, a write took about 14 ms with commit wait and 9.4 ms without, so the wait still added about 5 ms. Here it is with the lab's two machines, 25 seconds after a sync: one reads 4.65 ms ahead of true time, and one 4.65 ms behind.

In the picture, s1 and s2 are the two commit timestamps. Choose **Don't wait** to see them come out backward. Then go back to **Wait**, and drag **Seconds since the last sync**.

![Commit wait makes a later transaction get a larger timestamp](../images/ch24-commit-wait.png)

*[Click here to play with this interaction](../assets/ch24-commit-wait/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#ef75a046-fb5a).*

A read-only transaction takes s = `TT.now().latest` too, and runs without locks on any replica that has applied every write up to s. Spanner's timestamps are then consistent with causality, which Lamport clocks gave Chapter 23 only by passing counters along (Ref: DDIA: chapter 9 page 345-346). What it gave up: every commit waits, and keeping that wait short takes special hardware in every data center.

## What came after

| Paper | Its big idea | What it gave up | Open-source descendant |
| --- | --- | --- | --- |
| GFS | One master for metadata; big chunks on cheap machines | Simple consistency for concurrent writes | HDFS |
| MapReduce | Recover by running tasks again | Speed: each stage goes to disk | Hadoop MapReduce |
| Bigtable | A sorted map in tablets, on LSM-trees | Transactions across rows | HBase |
| Chubby | Coarse locks and small files on Paxos | Throughput | ZooKeeper |
| Dynamo | Always writeable, without a leader | Consistency; the app merges conflicts | Cassandra, Riak |
| Spanner | TrueTime and commit wait | Latency, and special clocks | CockroachDB, which skips commit wait |

The systems moved on. Colossus replaced GFS. Spanner grew a full SQL engine, described in Spanner: Becoming a SQL System. CockroachDB, a Spanner-inspired database, runs on ordinary NTP clocks, whose error is closer to 100 to 250 ms than to 7 ms. Instead of waiting that long on every commit, it restarts a transaction at a later timestamp when it reads a value inside its clock uncertainty interval, and it promises serializability, not Spanner's external consistency. The ideas outlived the systems: a single master with a replicated log, recovery by retrying idempotent work, LSM-trees, a lock service with fencing tokens, leaderless quorums, and clocks that admit their error.

## Read alongside

**Core, this week:**

- **The papers**, in order: [The Google File System](https://research.google/pubs/the-google-file-system/), [MapReduce: Simplified Data Processing on Large Clusters](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/), [Bigtable: A Distributed Storage System for Structured Data](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/), [The Chubby lock service for loosely-coupled distributed systems](https://research.google/pubs/the-chubby-lock-service-for-loosely-coupled-distributed-systems/), [Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) and [Spanner: Google's Globally-Distributed Database](https://research.google/pubs/spanner-googles-globally-distributed-database-2/). Give Spanner's sections 3 and 4.1 a third pass. S. Keshav's [How to Read a Paper](https://web.stanford.edu/class/ee384m/Handouts/HowtoReadPaper.pdf) first.
- **DDIA**, where it discusses each. GFS and MapReduce: chapter 10, "MapReduce and Distributed Filesystems", page 397-403 and 417-418. Bigtable: chapter 3, "SSTables and LSM-Trees", page 76-79, and chapter 6, "Partitioning by Key Range", page 202-203. Chubby: chapter 9, "Membership and Coordination Services", page 370-373. Dynamo: chapter 5, "Leaderless Replication", page 177-191. Spanner: chapter 8, "Relying on Synchronized Clocks", page 291-295.
- **Jordan has no life** (YouTube), from Distributed Systems Deep Dives: [Google File System (GFS) - It's Ok To Fail](https://www.youtube.com/watch?v=haho0XAFoeY), [MapReduce - Google Thinks You're Bad At Coding](https://www.youtube.com/watch?v=U4dQmL_zu5E) and [BigTable - One Database to Rule Them All?](https://www.youtube.com/watch?v=x2MdvCTWh3o). Then [Chubby - Eventual Consistency Is Too Hard...](https://www.youtube.com/watch?v=Sj8vo4YmUZI), [Dynamo - Why Amazon Ditched SQL](https://www.youtube.com/watch?v=TtrmHQCGbb0) and [Spanner - The Perfect Database?](https://www.youtube.com/watch?v=BNK_JMYoPyc).
- **AlgoMaster** System Design: [Distributed File Systems](https://algomaster.io/learn/system-design/distributed-file-systems), [MapReduce](https://algomaster.io/learn/system-design/mapreduce) and [Key-Value Stores](https://algomaster.io/learn/system-design/key-value-stores). System Design Interviews: [Design a Distributed Key-Value Store](https://algomaster.io/learn/system-design-interviews/design-key-value-store).

**Go deeper:**

- **Jordan has no life**, four more of Google's papers: [Dremel - Columns Are Better](https://www.youtube.com/watch?v=9AEkIg043Kc), [Mesa - Data Warehousing Done Right](https://www.youtube.com/watch?v=cOUTsmpd8M0), [Photon - Exactly Once Stream Processing](https://www.youtube.com/watch?v=CXGY1Kxu65g) and [Google Napa - Analytical Sorting??](https://www.youtube.com/watch?v=EX3pB5XtNBA).
- **AlgoMaster** System Design Interviews: [DynamoDB](https://algomaster.io/learn/system-design-interviews/dynamodb). Newsletter: [Designing a Distributed Key-Value Store (Step-by-Step)](https://blog.algomaster.io/p/designing-a-distributed-key-value-store).
- **Free:** what came after: Google Cloud's [A peek behind Colossus, Google's file system](https://cloud.google.com/blog/products/storage-data-transfer/a-peek-behind-colossus-googles-file-system), [Spanner: Becoming a SQL System](https://research.google/pubs/spanner-becoming-a-sql-system/), the 2022 DynamoDB paper, [Amazon DynamoDB: A Scalable, Predictably Performant, and Fully Managed NoSQL Database Service](https://www.usenix.org/conference/atc22/presentation/elhemali), and Cockroach Labs' [Living without atomic clocks](https://www.cockroachlabs.com/blog/living-without-atomic-clocks/). MIT's free [6.5840 Lab 1: MapReduce](https://pdos.csail.mit.edu/6.824/labs/lab-mr.html), ahead of Chapter 37.

## Lab

This lab stands alone, in Go, with no dependencies and no services. It simulates machines whose clocks drift, on simulated time, so a test runs minutes of it in an instant and gives the same result every run. You'll build TrueTime's interval, a store that reads as of a timestamp, and commits and reads that keep Spanner's promise. The folder is a Go module, `truetime`:

- `sim.go`: true time, which only the tests can read, and `LocalClock`, one machine's clock, which drifts at a fixed rate and syncs when the test says, complete
- `truetime.go`: `Interval` and `TrueTime`, whose `Now` isn't written yet
- `store.go`: a multi-version store, whose `Put` is complete and `ReadAt` isn't written yet
- `node.go`: one server, whose `Commit` and `Read` use the machine's own clock, as a database without TrueTime would
- `truetime_test.go`, the 9 tests, and `cmd/sawtooth`, which prints one machine's ε for two minutes, complete

From the repo root, `cd labs/ch24-truetime` and run `go test ./...`. All 9 tests fail.

### Step 1: reading as of a timestamp

A multi-version store keeps every version of a key, so a read can ask for the state as of any timestamp, as Chapter 21's snapshots did. Write `ReadAt` in `store.go`:

```go
// ReadAt returns the value of key as of ts: the version with the latest TS at or before ts. It
// returns false if the key had no version yet at ts.
//
// TODO: s.versions[key] is sorted, oldest first. Go through it from the newest, and return the first
// version whose TS isn't after ts. (A binary search, slices.BinarySearchFunc, is faster for keys with
// many versions.)
func (s *Store) ReadAt(key string, ts time.Time) (string, bool) {
	return "", false
}
```

Run `go test -run TestReadAt ./...`.

### Step 2: an interval that holds true time

Write `Now` in `truetime.go`:

```go
// Now returns an interval that holds true time.
//
// This starter returns the local clock's reading as both ends, as if the clock were never wrong.
//
// TODO: read tt.Clock, which also tells you how long it has counted since its last sync. The clock's
// error is at most ε = Base plus Drift times that time (Drift is a rate per second; a Duration is a
// count of nanoseconds, so multiply float64(since) by Drift and convert back). Return the reading
// minus ε as Earliest and plus ε as Latest.
func (tt *TrueTime) Now() Interval {
	local, _ := tt.Clock.Read()
	return Interval{Earliest: local, Latest: local}
}
```

`TestIntervalHoldsTrueTime` runs five machines for two minutes, whose clocks drift by up to 150 µs a second and sync every 30 seconds with up to 0.9 ms of error. Every interval must hold true time, and its ε must stay between 1 ms just after a sync and 7 ms just before the next. `TestIntervalAfterMissedSync` runs one machine for 90 seconds without a sync: its interval must keep growing, past 7 ms. Run them with `go test -run TestInterval ./...`, then run `go run ./cmd/sawtooth`. The starter prints an ε of `0s` and `false` in the last column; yours prints Spanner's sawtooth, with the clock's real error always inside. These are its first 30 seconds:

```
elapsed   ε         real error   inside?
0s        1ms       800µs        true
5s        2ms       1.55ms       true
10s       3ms       2.3ms        true
15s       4ms       3.05ms       true
20s       5ms       3.8ms        true
25s       6ms       4.55ms       true
30s       1ms       800µs        true
```

### Step 3: commit wait

`Commit` in `node.go` takes its timestamp from the machine's own clock:

```go
// Commit writes every key in writes as one transaction, and returns its commit timestamp. When Commit
// returns, the client has its acknowledgment, so any transaction it starts next must get a later
// timestamp, on any node.
//
// This starter uses the node's own clock as the timestamp, and doesn't wait.
//
// TODO:
//  1. Take the timestamp s from n.TT.Now().Latest: no true time is later, so s is at or after the
//     true time of the commit.
//  2. Commit wait: sleep (n.TT.Clock.Sleep(waitStep)) until n.TT.After(s), so s has certainly passed
//     before the client hears of the commit. A helper for this wait will serve Read too.
//  3. Put each write at s, and return s.
func (n *Node) Commit(writes map[string]string) time.Time {
	s, _ := n.TT.Clock.Read()
	for k, v := range writes {
		n.Store.Put(k, s, v)
	}
	return s
}
```

Make it pick its timestamp from TrueTime and wait. `TestCommitOrder` alternates ten commits between a fast node and a slow one, 25 seconds after their last sync, so one reads about 4.65 ms ahead and the other about 4.65 ms behind; each commit starts 1 ms after the one before was acknowledged, and their timestamps must follow that order. `TestCommitWaitIsShort` checks that a commit waits about 2ε, and not much longer, and `TestCommitWritesAtItsTimestamp` that all of a commit's writes sit at the timestamp it returns. Run `go test -run 'TestCommit' ./...`.

### Step 4: reads that keep the promise

Write `Read`, whose TODO is below `Commit`. `TestReadSeesEarlierCommit` commits on the fast node and reads on the slow one, 1 ms later. `TestReadIsRepeatable` reads on the fast node, then commits on the slow one 1 ms later: the commit must get a later timestamp than the read, or a second read at the first one's timestamp would return something else. `TestReadWaitIsShort` checks that a read waits about 2ε, like a commit. Spanner itself doesn't make a read-only transaction wait this way: a replica waits until it has applied every write up to the read's timestamp, its safe time, as Hard problem 1 explains. Run `go test -run 'TestRead' ./...`.

### Step 5: everything

```bash
go vet ./...
go test -race ./...
```

All 9 tests pass. Everything runs in one goroutine, so the race detector has nothing to find; it's there to keep the habit.

<details><summary>Hint 1: ε from a duration</summary>

`tt.Clock.Read()` returns the clock's reading and `since`, the time it has counted since its last sync. `Drift` is a rate, such as `200e-6`, and a `time.Duration` is a count of nanoseconds, so ε is `tt.Base + time.Duration(tt.Drift*float64(since))`. Subtract it from the reading for `Earliest`, and add it for `Latest`.

</details>

<details><summary>Hint 2: waiting out the uncertainty</summary>

Write one helper for `Commit` and `Read`: while `!n.TT.After(ts)`, call `n.TT.Clock.Sleep(waitStep)`. In the simulation, `Sleep` moves true time forward at once, so the loop costs nothing; the test measures how much simulated time passed.

</details>

## Break it

1. **A fixed ε.** Make `Now` return the reading plus and minus `Base` only, ignoring the time since the sync. `TestIntervalHoldsTrueTime` fails with `m1, 670ms after its last sync: interval [09:00:00.667999, 09:00:00.669999] doesn't hold true time, 09:00:00.670000`: that machine's clock started 0.9 ms slow and runs 150 µs a second slow, so after 670 ms its error has passed 1 ms.
2. **No commit wait.** Take the timestamp from `Latest`, but return without waiting. `TestCommitOrder` fails with `commit 1, on slow, started after commit 0 was acknowledged, but got timestamp 09:00:25.002349, not after 09:00:25.010650`: the slow node's timestamp came out 8.3 ms below the fast node's, though its commit started 1 ms later, and nothing waited out the difference.
3. **Read without waiting.** In `Read`, read at `Latest` without waiting. `TestReadIsRepeatable` fails with `a commit that started after the read finished got timestamp 09:00:25.002349, not after the read's, 09:00:25.010650`: the read's timestamp was still in the future, and a later commit landed below it.
4. **Read at the earliest.** In `Read`, use `Earliest` instead of `Latest`. `TestReadSeesEarlierCommit` fails with `a read on slow, after the commit at 09:00:25.010650 was acknowledged, read at 09:00:25.002446 and got "", false; want "new"`: a timestamp that may be in the past can miss a commit that was already acknowledged.

## Check

**1. Spanner's average ε is 4 ms. How long does a commit wait, and how much slower does that make a write?**

<details><summary>Answer</summary>

About 2ε, 8 ms on average: the timestamp is at the top of the interval, and the wait ends when the bottom of a later interval passes it. The wait runs while Paxos replicates the commit, which the commit needs anyway, so part of it is hidden. Not all of it: in the paper's benchmarks, a write took 14.4 ms with commit wait and 9.4 ms with it turned off, so the wait added about 5 ms.

</details>

**2. Why does GFS keep its master off the data path, and what does having one master cost?**

<details><summary>Answer</summary>

Clients ask the master only where a chunk is, cache the answer, and move the bytes directly with the chunkservers, so one master can serve thousands of clients: its work per request is small and in memory. The cost is that all metadata must fit in one machine's memory, which bounds how many files a cluster can hold, a limit Google later outgrew, and the master is one point that must not be lost: its operation log is replicated so another machine can take over. Colossus later spread the metadata across many machines.

</details>

**3. A Chubby sequencer and the fencing token from Chapters 22 and 23 solve the same problem. What is it, and what does each server have to do?**

<details><summary>Answer</summary>

A lock holder can pause or lose its session, and keep acting after someone else got the lock. A sequencer names the lock, its mode, and a generation number that grows each time the lock is acquired, like Chapter 23's log index. The server that does the protected work must check it, and refuse a request whose generation is older than one it has seen. A lock service alone can't stop a paused holder; only the server receiving its requests can.

</details>

**4. During a network partition, two requests edit the same Dynamo shopping cart on different replicas: one adds a book, the other deletes a pen. What does the next read return, and why did Amazon accept that?**

<details><summary>Answer</summary>

Both writes succeed, on different replicas, and become two versions whose vector clocks show neither came after the other. The next read returns both, and the cart's code merges them by keeping every item either version has. The book is there, but the pen may come back, because the version that still had it is merged in. Amazon chose this because refusing to add an item to a cart loses sales, while a reappearing item only annoys the customer.

</details>

**5. MapReduce recovers by running a task again. Why must `map` and `reduce` be deterministic, and what does the atomic rename add?**

<details><summary>Answer</summary>

A task can run twice: after a worker died, or as a backup for a straggler. If the functions are deterministic, both runs produce the same output, so it doesn't matter which one's output is used, and the job's result equals a run without failures. The rename makes the result atomic: each run writes a temporary file, and each rename replaces the final file in one step, so the final file holds exactly one run's output, never half of one or a mix of two.

</details>

## Hard problems

**1. Reads that don't wait.** The lab's `Read` waits about 2ε. Make it never wait: have the store remember the highest timestamp any read or commit has used, and give each commit a timestamp above that, as well as at least `TT.Now().Latest`. Done when `TestReadIsRepeatable` passes with a `Read` that never sleeps, so does every test but `TestReadWaitIsShort`, whose check that a read's time has certainly passed no longer applies, and you can explain why this works only because every commit in the lab goes through one store.

<details><summary>Answer</summary>

A read at timestamp s changes the state as of s only if a later commit gets a timestamp at or below s. If the store, which sees every commit, never gives one a timestamp at or below the highest read timestamp, that can't happen, and the read doesn't need to wait. Spanner relies on the same kind of promise within one Paxos group. Its leaders give out write timestamps in increasing order, and a replica serves a read at timestamp s only once it knows no later write in its group can get a timestamp at or below s: its safe time. A second store, or a second group, wouldn't know about the first one's reads, which is why the trick needs one place that sees every commit.

</details>

**2. Bigtable's index, by the numbers.** Bigtable finds a tablet through three levels: a root tablet, whose location Chubby keeps, points to METADATA tablets, which point to user tablets. Each METADATA row takes about 1 KB, and a METADATA tablet is limited to 128 MB. Done when you've computed how many user tablets three levels can address, and how many bytes that is with 128 MB tablets, matched your numbers with the paper's section 5.1, and explained how many round trips a client with an empty cache needs, and why clients cache.

<details><summary>Answer</summary>

A 128 MB tablet of 1 KB rows holds 2^17 rows. The root points to up to 2^17 METADATA tablets, each pointing to 2^17 user tablets: 2^34 tablets, or 2^61 bytes at 128 MB each. A client with an empty cache makes three round trips, one of them a read from Chubby, before it reaches the tablet. Caching the locations, and prefetching neighbors', makes most reads a single round trip.

</details>

**3. Readers for record append.** GFS's record append can leave duplicate records and padding in a file. In Go, write a file format with a record ID and a checksum per record, an appender that sometimes writes a record twice or leaves a padded gap, as a retry after a failure would, and a reader that returns each record once. Done when a test with injected duplicates and padding, over 10,000 records, reads each record exactly once, and a test that corrupts a record's bytes shows the reader skipping it.

**4. Design drill: Dynamo or Spanner.** For two features of a product you know, such as a like count and a payment, choose a Dynamo-style store or a Spanner-style one. Done when your write-up gives, for each, what a user sees during a network partition and after a conflict, the latency each write pays, and why your choice fits, and you've compared it with AlgoMaster's [Design a Distributed Key-Value Store](https://algomaster.io/learn/system-design-interviews/design-key-value-store).

**5. Commit wait on ordinary clocks.** Run the lab's nodes with a `Base` of 100 ms, as NTP over the internet might give. Done when a test reports how long each commit waits, and your write-up explains what CockroachDB does instead, from Cockroach Labs' post, and what that costs a transaction.

<details><summary>Answer</summary>

Each commit waits at least 200 ms, which is too slow for most applications. CockroachDB doesn't wait. A transaction that reads a value with a timestamp inside its clock uncertainty, a value that may or may not have been written before the transaction began, restarts at a later timestamp. Commits stay fast, and the cost moves to reads, which sometimes restart. CockroachDB does have a bound, a maximum clock offset it's configured with, but waiting it out on every commit would cost hundreds of milliseconds. Without that wait, two transactions on different keys can get timestamps in the reverse of their real order, which Cockroach Labs calls a causal reverse: CockroachDB promises serializability, not Spanner's linearizability.

</details>

## Write-up

In `notes/ch24.md`, write one page per paper: answer the five questions from this chapter's first section in your own words, and add one thing that surprised you. Then draw the commit wait diagram from memory, with your own numbers, and explain in three sentences why waiting out the uncertainty makes timestamps follow real time.

## At work

For your own team or a nearby one:

1. Find which of these papers' ideas your stack uses: a single master with a replicated log, an LSM-tree store, a lock service, leaderless quorums, or a database with external consistency. Read the internal design doc for one, and compare it with the paper.
2. Find a place where code compares timestamps taken on different machines, and decide what happens when those clocks disagree by 10 ms, and by 1 second.
3. Pick the paper most relevant to your work, and give a 10-minute summary of it to a teammate, using your write-up.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
