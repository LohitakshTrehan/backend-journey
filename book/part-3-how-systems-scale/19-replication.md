# 19 · Replication

A replica is a copy of the database that follows the log of the primary, the one server that takes writes, and every copy is a little behind. You'll run a Postgres primary with two replicas, measure how far behind they are, and route reads so that no user sees their own write vanish or time run backwards.

## Three ways to scale a database

You've met copies that lag before: a CDN serves your static files from edge servers all over the world, and an edge can serve yesterday's bundle until its cache expires. A database that outgrows one machine faces the same trade, with data that changes every second. There are three ways to give a database more hardware, and they differ in what the machines share (Ref: DDIA: Part II introduction page 146-147). A node here is one machine of the group, or the database server on it, and has nothing to do with Node.js:

| Architecture | What the machines share | Its limit | An example |
| --- | --- | --- | --- |
| Shared-memory | Everything: one big machine | Cost grows faster than capacity, and it lives in one place | A single larger Postgres server |
| Shared-disk | Storage, over a fast network; each machine has its own CPUs and memory | If several machines write, they contend for the same disks, and the locking that keeps them apart limits how far it scales | Amazon Aurora, a cloud database that works like Postgres or MySQL. Its replicas read one shared storage service, and one machine does the writing, which avoids most of that locking |
| Shared-nothing | Nothing but the network: each node has its own CPUs, memory and disks | The application has to live with what the network does | Postgres with replicas, Cassandra, most distributed databases |

Shared-nothing needs no special hardware, and its nodes can sit in different regions, closer to their users and safe from the loss of one data center, which is why most systems you'll meet use it. Chapter 13 ran three copies of a stateless server, which is the easy case: any copy can answer any request. A database is the hard case, because each copy holds data. A shared-nothing database spreads data in two ways. Replication keeps a full copy on several nodes, which is this chapter. Partitioning splits the data so each node holds a part, which is Chapter 20, and most systems do both.

## Leaders and followers

The common design has one leader, Postgres's primary, which takes every write. Each follower, a replica or standby in Postgres's words, receives the leader's log and applies it in the same order. Reads can go to any of them, so a read-heavy app adds replicas to add read capacity. A replica has two more uses: it can take over when the leader dies, and it can sit in another region, near the users there. This design is called single-leader replication. Its strength is one order for all writes. Its price is that every write goes through one node, so when that node is down or far away, writes stop or slow down.

Postgres ships its write-ahead log, the WAL from Chapter 16, byte for byte. That's physical replication: a replica is an exact copy, down to the page layout, so it must run the same major version. Shipping the WAL is one of four ways a leader can send its changes, and they trade exactness against independence from the storage engine (Ref: DDIA: chapter 5 page 158-161):

| Log | What it sends | Trade-off |
| --- | --- | --- |
| Statement-based | Each SQL statement | Small: one `UPDATE` of a million rows is one statement. But `now()` or `random()` gives a different answer on each replica |
| Write-ahead log shipping | Changes to bytes in disk pages | Exact, and the log exists anyway. But it's tied to one storage engine and version, so you can't move the servers to a new major version one at a time: Postgres's streaming replication |
| Logical, row-based | Each changed row: its key and its new values | Readable by other systems, so it feeds change data capture (streaming each committed change, in order, to systems such as a search index or a cache). The two ends can run different versions. But one `UPDATE` of a million rows sends a million changes: Postgres's logical replication |
| Trigger-based | Whatever your trigger code writes | Flexible: it can copy only some tables, or feed another kind of database. But it's slower, because your code runs as part of every write |

When a write commits, the leader can wait for followers or not. Waiting is synchronous replication. By the time the user sees success, the write is on two machines, so losing one loses nothing. The price is a round trip to the follower on every commit, and writes that stop when that follower does. Not waiting is asynchronous replication. Commits stay fast, and a dead follower stops nothing, but a leader that dies can take its last commits with it. Waiting for every follower would stop all writes whenever any one of them was down. So a system usually waits for one follower, and makes another one synchronous if that one fails, which is called semi-synchronous replication (Ref: DDIA: chapter 5 page 153-155). Postgres does that with `synchronous_standby_names = 'FIRST 1 (replica1, replica2)'`. A commit then waits for one standby, the first in the list that's connected, so `replica2` steps in when `replica1` drops out. One name alone means one synchronous standby and no stand-in, as Break it 3 shows.

A new replica cannot replay everything the leader ever did. It copies a consistent snapshot: all the data as it stood at one moment, though writes go on during the copy. It notes the log position the snapshot matches, then asks the leader for every change after it (Ref: DDIA: chapter 5 page 155-156). The lab's script, `cluster.sh`, does this with `pg_basebackup`, Postgres's tool for copying a running server, and a replica that was down catches up the same way, from where it stopped. The setting `synchronous_commit` decides how far a commit waits:

| `synchronous_commit` | A commit returns once the WAL is | If the primary dies right after |
| --- | --- | --- |
| `off` | Written to the primary's memory | The last few commits can be lost, though the database stays consistent |
| `local` | Flushed to the primary's disk, which means really on it: Chapter 16's fsync | Commits a replica hadn't received are lost if a replica takes over |
| `remote_write` | Also written by the synchronous standby to its operating system | Safe, unless the standby's machine fails too |
| `on`, the default | Also flushed to the synchronous standby's disk | Safe on two disks |
| `remote_apply` | Also applied on the standby, so its queries see it | Safe, and readers of that standby see the write at once |

With no synchronous standby named, every level stronger than `local` behaves like `local`: replication is asynchronous, and that's how this chapter's cluster runs. A synchronous standby has a cost of its own, which Break it 3 shows: when it stops, commits on the primary wait for it.

The picture follows one commit's WAL, which the primary sends only after flushing it to its own disk. "In its OS" means in the memory of the standby's operating system, which is lost if that machine crashes. Click through the five levels, then switch to **None named**.

![Each level waits one stop further, if a synchronous standby is named](../images/ch19-commit-levels.png)

*[Click here to play with this interaction](../assets/ch19-commit-levels/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#bf054061-e109).*

## Replication lag

An asynchronous replica is behind by however long the WAL takes to arrive and be replayed, which means applied to its copy of the data. That delay is the replication lag. This chapter's cluster has two replicas: `replica1`, which replays as fast as it can, and `replica2`, which holds every commit for 2 seconds (`recovery_min_apply_delay`), so lag is easy to see. The lab's lag meter measured it two ways. It read `pg_stat_replication` on the primary, a view you query like a table, with a row for each connected replica: how far it has replayed, and its replay lag, the time recent WAL took to be replayed there. And it wrote a heartbeat, a row that exists only to be timed, and measured how long it took to appear on each replica:

| Load on the primary | `replica1` replay lag | `replica1`, a heartbeat's trip | `replica2`, bytes behind | `replica2`, a heartbeat's trip |
| --- | --- | --- | --- | --- |
| 100 one-row inserts a second | 0.2 to 0.7 ms | 0.8 to 2.7 ms | 27 to 57 KB | 2.0 s |
| One 200,000-row insert a second | 77 to 155 ms | 1.9 to 108 ms | 47 to 95 MB | 2.0 s |

The figures come from three runs of the first kind and two of the second on a 4-core sandbox, so read them as approximate. The first row shows the normal case: a replica on the same machine is about a millisecond behind. Under heavy writes, replay itself takes time, and `replica1` falls further behind. The bytes column hides a trap. After one small write, `replica2` was only about 100 bytes behind by the primary's count, about the size of that write. It stayed there while its data grew 2 seconds old. The reason is that Postgres delays only the commit records, the WAL entries that say a transaction committed. Everything before one is replayed at once, and stays invisible until the commit itself is replayed. Measure lag in time, not only in bytes. Even `replay_lag` is an estimate, worked out from a few samples of recent WAL: in the batch runs, `replica2`'s read as low as 1.26 s while every heartbeat took 2.0 s.

Here is that one small write, on the primary and on `replica2`. Drag **Time since the commit**: until 2 seconds have passed, the byte count stays the same while the data gets older.

![About 100 bytes behind can mean 2 seconds old](../images/ch19-held-commit.png)

*[Click here to play with this interaction](../assets/ch19-held-commit/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#bf054061-e109).*

Replay and long queries can also collide. When the WAL removes rows that a query on the replica still reads, Postgres holds replay for up to 30 seconds (`max_standby_streaming_delay`), so the replica falls behind. Then it cancels the query, with `canceling statement due to conflict with recovery`. Setting `hot_standby_feedback = on` asks the primary to keep such rows, at the price of more dead rows there.

If writes stop, every asynchronous replica catches up in the end, and all the copies agree. That promise, and nothing stronger, is called eventual consistency (Ref: DDIA: chapter 5 page 161-162). Nothing bounds how long it takes: usually a fraction of a second, but seconds or more under heavy writes or a network fault, as the table above shows. Lag shows up in an app in three ways, and each has a guarantee that rules it out. Reading your own writes promises that users always see what they submitted themselves, though not always what others did. Monotonic reads promise that one user's reads never go back in time. Consistent prefix reads promise that writes made in an order are read in that order (Ref: DDIA: chapter 5 page 161-167):

| Guarantee | Without it, the user can see | A fix |
| --- | --- | --- |
| Reading your own writes | You post a comment, the page reloads, and it's gone | Read your own recent writes from a replica that has them, or from the primary |
| Monotonic reads | A refresh shows a newer comment, the next refresh doesn't | Never read from a replica behind what you've already seen |
| Consistent prefix reads | An answer appears before its question | Apply related writes in order, which a single log does |

Postgres names every position in its WAL with a log sequence number, an LSN. It's a count of bytes from the start of the log, written as two hexadecimal numbers, like `0/5A3C10`. So a larger LSN is further along, and the difference of two is the bytes between them. The primary reports how far it has written with `pg_current_wal_lsn()`, and a replica how far it has replayed with `pg_last_wal_replay_lsn()`. That's all a router needs: not one for URLs, but the code that picks a server for each query. It remembers the LSN of each user's last write, and of the newest data the user has read. Then it sends each read to a replica that has replayed that far.

In a web app, those two positions have to travel with the user, in a cookie or in the session's row, because the next request may reach another copy of your server. A simpler fix for monotonic reads is a sticky session: every read of one user goes to the same replica, chosen by a hash of the user's ID. There are no positions to track. But that replica may still lack the user's own last write, and when it dies, the user moves to another, which may be further behind (Ref: DDIA: chapter 5 page 163-165).

In the picture, you write note A, someone else writes note N, and you reload three times. `maxWait` is how long a read waits for a replica to catch up before it goes to the primary. Press **Last write**: at reload 3, a note you had already seen is gone. Go **Back** to see why, then try **Last write and last seen**.

![Remember both positions, and no reload goes backwards](../images/ch19-read-router.png)

*[Click here to play with this interaction](../assets/ch19-read-router/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#bf054061-e109).*

## Failover

When the leader dies, a follower must become the leader, and the whole move is called failover. Something notices that the leader has stopped answering, usually by a timeout. It picks the most up-to-date follower and promotes it, so that follower stops replaying the old leader's log and starts taking writes. Then every client is moved to it. Postgres does the promoting, with `pg_promote()`, but leaves the rest to other tools: its docs say it "does not provide the system software required to identify a failure on the primary". Each of those steps can go wrong (Ref: DDIA: chapter 5 page 156-158):

- **Lost writes.** With asynchronous replication, the new leader may lack the old leader's last commits. When the old leader returns, its extra writes are usually thrown away, though their clients were told they had succeeded. A router's remembered positions go wrong too: the new leader's LSNs go on from an earlier point, so every session has to start afresh. In a GitHub incident in 2012, the promoted MySQL follower was behind, and so was its counter for new ids. So it gave new rows ids that the old leader had already used. A Redis store was looked up by those same ids, and still held the old rows' data, so some private data was shown to the wrong users (Ref: DDIA: chapter 5 page 157-158).
- **Split brain.** Two nodes both believe they lead, both take writes, and the writes conflict. There are two usual defenses: let a majority of the nodes choose the leader, as in Chapter 23, and cut the old leader off before the new one starts, which is called fencing. In 2018, GitHub lost connectivity to its main East Coast data center for 43 seconds. Its failover tool promoted primaries on the West Coast, writes landed on both sides, and the site was degraded for 24 hours and 11 minutes while databases were restored and caught up. Reconciling the East Coast writes that never reached the West Coast took longer still: one busy cluster alone had 954.
- **The wrong timeout.** Too short, and a slow moment causes a failover that a busy system can't afford. Too long, and the outage lasts longer. Chapter 22 is about why "slow" and "dead" look the same over a network.

## Many leaders, or none

Two other designs drop the single leader:

|  | Single leader | Multi-leader | Leaderless |
| --- | --- | --- | --- |
| Who takes writes | One node | One leader per region, or per device | Any replica; the client, or a node acting for it, sends to several |
| Good for | Most apps: one order for all writes | Several regions, offline clients, collaborative editing | Staying writable through node failures |
| The hard part | Failover | Two leaders change the same data: conflicts | Reads that see an old value |
| Examples | Postgres, MySQL, MongoDB | Clients that sync, such as a calendar; multi-region setups | Amazon's Dynamo, from its 2007 paper; Cassandra from Chapter 17; Riak |

With several leaders, each takes the writes of its own users, and sends them to the other leaders afterwards. So a write returns without crossing an ocean, and a region cut off from the others keeps working (Ref: DDIA: chapter 5 page 168-170). A calendar app is the same design with one leader per device: your phone accepts changes offline, and syncs them later. Conflicts are the price. Say you rename a note in Europe while a colleague renames it in the US. Both leaders have already said yes, and the replicas must still end up agreeing.

The first choice is to avoid conflicts: send every write to one note through the same leader, for as long as that leader is up (Ref: DDIA: chapter 5 page 172). When they do happen, the simplest rule, last write wins, stamps each write with a time and keeps the latest. It silently drops the others, though each was reported to its client as a success, and with clocks that drift, the "latest" may not be the last write at all (Ref: DDIA: chapter 5 page 173 and 186). That's fine for a cache entry, and not for a note someone wrote. The store can instead keep both values, and let your code or the user merge them: nothing is lost, but the merge is yours to write. CRDTs, or conflict-free replicated data types, bring the merge with them. A like counter, for example, can keep one count per replica and show their sum, so likes added on two replicas both survive. CRDTs fit only data that has such a merge, and they store extra data to do it. Some collaborative editors use them, which Chapter 31 returns to (Ref: DDIA: chapter 5 page 174).

A leaderless store needs no failover, because no replica is special. The client sends a write to all `n` replicas of the data, or to a coordinator, a node that does it for the client. The write counts as done when `w` replicas confirm it, and a read waits for `r` answers. Such a number of answers is called a quorum: enough of them for the result to count. If `w + r > n`, every read overlaps every write in at least one replica, so a read can see the latest value: with `n = 3`, `w = 2` and `r = 2` tolerate one node down (Ref: DDIA: chapter 5 page 177-181). The answers may still differ, so each value carries a version, and the reader keeps the newest. You choose the numbers: `w = n` and `r = 1` make reads fast, but then one dead replica stops every write.

In the picture, `n` is 5. Drag **w** or **r** down until the read misses the write, and watch how many replicas may be down.

![With w + r > n, even the unluckiest read meets the new value](../images/ch19-quorum-overlap.png)

*[Click here to play with this interaction](../assets/ch19-quorum-overlap/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#bf054061-e109).*

Replicas that missed a write catch up by read repair, when a read finds a stale copy, and by anti-entropy, a background process that compares replicas (Ref: DDIA: chapter 5 page 178-179), often with Merkle trees. A Merkle tree is a tree of hashes in which each parent hashes its children, so two replicas compare their roots and descend only into the key ranges that differ.

Even with `w + r > n`, a read can surprise you at the edges. It can run while a write is still spreading, and get either value. A write that reaches fewer than `w` replicas is reported as failed, but the replicas it reached keep it, so a later read may find it. Two writes can be concurrent, so neither is the latest. And some stores use a sloppy quorum: when too few of a value's own `n` nodes can be reached, other nodes take the write for them, and hand it over later. Writes keep going through a network fault, but until the handover, a read of the usual nodes can miss them (Ref: DDIA: chapter 5 page 181-184). Two writes are concurrent when neither knew of the other when it was made, so no order says which should win (Ref: DDIA: chapter 5 page 186-187). A store can find that out with a version vector: beside each value, it keeps a counter per replica of the writes that value includes. If every counter of one value is at least the other's, that value is newer and replaces it. If each is ahead on some counter, the writes were concurrent, and the store keeps both to be merged (Ref: DDIA: chapter 5 page 187-191). Chapter 24 shows this on a shopping cart. Hard problem 2 has you see why `w + r > n` matters in the first place.

## Read alongside

**Core, this week:**

- **DDIA** the introduction to Part II, "Distributed Data", page 145-148: sections "Scaling to Higher Load", with "Shared-Nothing Architectures", and "Replication Versus Partitioning". Then chapter 5, sections "Leaders and Followers", page 152-161, and "Problems with Replication Lag", page 161-167.
- **Jordan has no life** (YouTube): [Intro to Replication](https://www.youtube.com/watch?v=FIPCDRRBGz4), [Single Leader Replication](https://www.youtube.com/watch?v=8h-a7TsXw28) and [Dealing with Stale Reads](https://www.youtube.com/watch?v=Y29yuEoBmjM).
- **AlgoMaster** System Design: [Replication](https://algomaster.io/learn/system-design/database-replication) and [Consistency Models](https://algomaster.io/learn/system-design/consistency-models). System Design Interviews: [Scaling Read Traffic](https://algomaster.io/learn/system-design-interviews/high-read-traffic). Newsletter: [Strong vs. Eventual Consistency](https://blog.algomaster.io/p/strong-vs-eventual-consistency).
- **Free:** Postgres's [Log-Shipping Standby Servers](https://www.postgresql.org/docs/16/warm-standby.html), [Hot Standby](https://www.postgresql.org/docs/16/hot-standby.html) and the [`pg_stat_replication` view](https://www.postgresql.org/docs/16/monitoring-stats.html). Jepsen's pages on [read your writes](https://jepsen.io/consistency/models/read-your-writes) and [monotonic reads](https://jepsen.io/consistency/models/monotonic-reads).

**Go deeper:**

- **DDIA** chapter 5, sections "Multi-Leader Replication", page 168-177, and "Leaderless Replication", page 177-191.
- **Jordan has no life**: [Multi Leader Replication](https://www.youtube.com/watch?v=tffuvQtiTwY), [Dealing with Write Conflicts](https://www.youtube.com/watch?v=sa4BJAFT8sU), [CRDTs](https://www.youtube.com/watch?v=FG5Varj1Ows), [Leaderless Replication Introduction](https://www.youtube.com/watch?v=Jy4Cm2WEZVg), [Quorums](https://www.youtube.com/watch?v=DAONthD50g0) and [Replication Summarized in 9 Minutes](https://www.youtube.com/watch?v=uvRcYQ8fdMs). From the channel's Deep Dives, [Amazon Aurora](https://www.youtube.com/watch?v=AeZcCcc9bis). From the channel's older series, [Chain Replication](https://www.youtube.com/watch?v=fQvSKpeABxQ) and [Merkle Trees](https://www.youtube.com/watch?v=FaTB91EQGzM).
- **AlgoMaster** System Design: [Leader Election](https://algomaster.io/learn/system-design/leader-election), [Split Brain Problem](https://algomaster.io/learn/system-design/split-brain-problem), [Heartbeats](https://algomaster.io/learn/system-design/heartbeats), [Handling Failures in Distributed Systems](https://algomaster.io/learn/system-design/handling-failures-in-distributed-systems), [CRDTs](https://algomaster.io/learn/system-design/crdts), [Merkle Trees](https://algomaster.io/learn/system-design/merkle-trees), [Gossip Protocol](https://algomaster.io/learn/system-design/gossip-protocol), [Vector Clocks](https://algomaster.io/learn/system-design/vector-clocks), [CAP Theorem](https://algomaster.io/learn/system-design/cap-theorem) and [Change Data Capture (CDC)](https://algomaster.io/learn/system-design/change-data-capture-cdc). System Design Interviews: [PostgreSQL](https://algomaster.io/learn/system-design-interviews/postgresql), [Keeping Data in Sync](https://algomaster.io/learn/system-design-interviews/keeping-data-in-sync), [Running Across Multiple Regions](https://algomaster.io/learn/system-design-interviews/multi-region-architecture) and [Surviving Component Failures](https://algomaster.io/learn/system-design-interviews/surviving-component-failures). Kafka: [Partition Leaders and Followers](https://algomaster.io/learn/kafka/partition-leaders-and-followers), [Replication Factor](https://algomaster.io/learn/kafka/replication-factor) and [In-Sync Replicas](https://algomaster.io/learn/kafka/in-sync-replicas). Computer Networks: [Failure Modes: Timeouts, Partial Failures, Partitions](https://algomaster.io/learn/computer-networks/failure-modes-and-partitions). Newsletter: [CAP Theorem Explained](https://blog.algomaster.io/p/cap-theorem-explained), [System Design: How to Scale a Database](https://blog.algomaster.io/p/system-design-how-to-scale-a-database) and [How PostgreSQL Works: Internal Architecture Explained](https://blog.algomaster.io/p/postgresql-internal-architecture).
- **Free:** Postgres on [replication settings](https://www.postgresql.org/docs/16/runtime-config-replication.html), [`synchronous_commit`](https://www.postgresql.org/docs/16/runtime-config-wal.html), [failover](https://www.postgresql.org/docs/16/warm-standby-failover.html), [`pg_basebackup`](https://www.postgresql.org/docs/16/app-pgbasebackup.html), the [WAL functions](https://www.postgresql.org/docs/16/functions-admin.html) and [logical replication](https://www.postgresql.org/docs/16/logical-replication.html). GitHub's [October 21 post-incident analysis](https://github.blog/news-insights/company-news/oct21-post-incident-analysis/). The [Amazon Aurora paper](https://www.amazon.science/publications/amazon-aurora-design-considerations-for-high-throughput-cloud-native-relational-databases) and the [Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf). Fly.io's [Gossip Glomers](https://fly.io/dist-sys/), for Hard problem 3.

## Lab

This lab stands alone, in Go, and runs three Postgres servers on your machine, from the Postgres 16 you installed in Chapter 4. From the repo root:

```bash
cd labs/ch19-replication
./cluster.sh up
go test ./...
```

`cluster.sh` makes a primary on port 5433 and, with `pg_basebackup`, two replicas on ports 5434 and 5435, all in the folder `cluster/`. It asks `pg_config` where Postgres's programs are, such as `initdb`, or looks in Homebrew's `postgresql@16`. If it can't find them, set `PGBIN` to their folder. The first `up` takes a few seconds. If it fails, say because a port is taken, fix the cause and run it again. `./cluster.sh down` stops all three, `./cluster.sh status` shows what runs, and `./cluster.sh stop replica1` and `start replica1` stop or start one. The folder is a Go module, `replication`:

- `cluster.sh`, which runs the cluster, and `lsn.go`, which parses LSNs; both complete
- `lag.go` and `router.go`, the starters
- `helpers_test.go`, `lag_test.go` and `router_test.go`, the 11 tests
- `cmd/lagmeter`, which writes to the primary and prints each replica's lag

All 11 tests fail. Each run makes its own database on the primary, `ch19_test_` and a number, and waits for both replicas to have it; `replica2` takes 2 seconds. The tests take about 20 seconds, because some wait out `replica2`'s delay on purpose. Start one run at a time: each begins by dropping the databases that earlier runs left behind.

### Step 1: lag, as the primary sees it

Write `Lag` in `lag.go`: one query on `pg_stat_replication`, which has a row per connected replica. Run `go test -run TestLag ./...`. Then connect to the primary with `psql -h 127.0.0.1 -p 5433 -U postgres` and run the same query yourself while you insert rows.

### Step 2: lag, as a user feels it

Write `MeasureLag`: insert a heartbeat row on the primary, then look for it on the replica every millisecond. Run `go test -run TestMeasureLag ./...`, then the lag meter:

```bash
go run ./cmd/lagmeter
go run ./cmd/lagmeter -rate 0 -batch 200000 -seconds 15
```

The first run inserts 100 single rows a second. The second turns those off with `-rate 0`, and inserts 200,000 rows at once every second, for 15 seconds. Compare your numbers with the table in this chapter.

### Step 3: the router

Write `Exec` and `Read` in `router.go`. Both belong to a `Session`, one user's view of the database, which keeps the two positions in `s.lastWrite` and `s.lastSeen`. `Exec` sends a write to the primary, and `Read` sends a read to the right server. This is the starter's `Read`:

```go
// Read runs f on a replica that has replayed this session's last write and everything it has read
// before. If no replica has, it checks again every few milliseconds, and after maxWait it uses the
// primary. Afterwards it records how far the chosen server had got.
//
// TODO: write it.
//  1. The position the replica must have reached is the larger of s.lastWrite and s.lastSeen.
//  2. Ask each replica, in order, for pg_last_wal_replay_lsn(), and use the first that has reached it.
//     A replica that fails, or doesn't answer within askTimeout, hasn't.
//  3. If none has, wait 5ms and ask again, until maxWait has passed; then use the primary. Stop at
//     once with ctx.Err() if ctx ends.
//  4. Acquire a connection from the chosen pool, run f on it, and release it, whatever happens.
//  5. After f, ask that connection for its position again, and keep the larger of it and s.lastSeen.
//     Why after, not before? Hint 3 explains. On the primary, ask for pg_current_wal_insert_lsn():
//     with synchronous_commit off, a commit is visible there before its WAL is written.
//  6. Do step 5 even when f returned an error, then return f's error. It may be pgx.ErrNoRows, and a
//     user who has seen that a note is gone must not see it come back.
func (s *Session) Read(ctx context.Context, f func(q Querier) error) error {
	return errNotWritten
}
```

The tests check each rule. A session that never wrote reads from replicas, and a session reads its own writes, mostly from `replica1`. With only `replica2`, which runs late, it falls back to the primary after `maxWait`. A replica that is down, or says nothing for 100 ms, is skipped. (A hung one still costs every read those 100 ms, which is what Chapter 38's circuit breaker is for.) And a read never shows less than an earlier read did, even when that one came from the primary, or found that a note was gone.

### Step 4: everything

```bash
go vet ./...
go test -race ./...
./cluster.sh down
```

All 11 tests pass. To start over from nothing, run `./cluster.sh down`, then delete the `cluster/` folder.

<details><summary>Hint 1: bytes and seconds from one query</summary>

`pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)` is how many bytes of WAL a replica hasn't replayed yet. `extract(epoch FROM replay_lag)` turns the interval into seconds, and `coalesce(..., 0)` covers the `NULL` that `pg_stat_replication` shows when there's nothing recent to time. A row whose `replay_lsn` is `NULL` isn't a replica that serves reads, but something like a backup in progress: leave it out. `ORDER BY application_name` sorts the replicas by name.

</details>

<details><summary>Hint 2: comparing LSNs</summary>

Read an LSN as text, `SELECT pg_last_wal_replay_lsn()::text`, and turn it into a number with `ParseLSN`. LSNs only grow, so a larger number is further along, and `max` keeps the further of two. The starter's `walPosition` runs such a query on any `Querier`.

</details>

<details><summary>Hint 3: why record the position after the read</summary>

Between checking a replica's LSN and running your query, the replica keeps replaying, so the query may see newer data than the LSN you checked. If you remembered the earlier LSN, a later read could pick a replica that's between the two, and miss what the first read showed. The LSN read after the query is at least as new as anything the query saw, so insisting on it keeps time from going backwards. (Nearly: a replica shows a commit some microseconds before its LSN passes it, or longer if that commit also drops tables. The trip between the two queries normally covers that.)

</details>

## Break it

1. **Read from any replica.** In `Read`, use the first replica that answers, without comparing its LSN. `TestReadYourWrites` fails at once: `write 0: the session wrote note TestReadYourWrites-1797474650005430402, then read from port 5435 and didn't find it`. Port 5435 is `replica2`, still 2 seconds behind; your number will differ.
2. **Forget what you've seen.** Compute the position a replica needs from `s.lastWrite` alone. Read-your-writes still passes, but `TestMonotonicReads` and `TestMonotonicReadsAfterThePrimary` fail, the first with `read 0, from port 5435, didn't find N, which an earlier read had found: time went backwards`. `replica2` had the session's own write, but not a newer note the session had already read on `replica1`.
3. **A synchronous standby that's down.** With the cluster up, create a table on the primary, then make `replica1` synchronous and stop it. `ALTER SYSTEM` saves a server setting, and `pg_reload_conf()` makes the running server read its settings again:

   ```bash
   psql -h 127.0.0.1 -p 5433 -U postgres -c "CREATE TABLE orders (id int PRIMARY KEY)"
   psql -h 127.0.0.1 -p 5433 -U postgres -c "ALTER SYSTEM SET synchronous_standby_names = 'replica1'" -c "SELECT pg_reload_conf()"
   ./cluster.sh stop replica1
   psql -h 127.0.0.1 -p 5433 -U postgres -c "INSERT INTO orders VALUES (1)"
   ```

   The insert hangs. `SET statement_timeout`, which cancels a statement that runs too long, doesn't help, because Postgres turns the timeout off before a commit. Cancel it with Ctrl-C, and Postgres answers `WARNING:  canceling wait for synchronous replication due to user request`, then `DETAIL:  The transaction has already committed locally, but might not have been replicated to the standby.`, then `INSERT 0 1`. The row is now on the primary and on `replica2`, and `replica1` gets it when it starts again. Before the cancel, `replica2`, which is asynchronous, already showed the row, while other sessions on the primary didn't. The primary shows a commit to others only once its wait is over, and an asynchronous replica shows it as soon as it's replayed. In this book's sandbox the cancel was sent with `pg_cancel_backend`, which is what Ctrl-C asks for. Undo it with `ALTER SYSTEM RESET synchronous_standby_names`, `SELECT pg_reload_conf()` and `./cluster.sh start replica1`.
4. **A slot that keeps WAL.** By default, the primary soon deletes WAL it no longer needs itself, and a replica that was away for longer must be copied again from scratch. A replication slot prevents that: it's the primary's note of how far one replica has got, and the primary keeps all the WAL after that point. Each replica here has one. Run `./cluster.sh stop replica2`, then write 2,000,000 rows of 100 bytes on the primary, and ask it what its slots hold. `restart_lsn` is the oldest position a slot still needs:

   ```sql
   CREATE TABLE big (payload text NOT NULL);
   INSERT INTO big SELECT repeat('x', 100) FROM generate_series(1, 2000000);
   SELECT slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn))
   FROM pg_replication_slots;
   ```

   In this book's sandbox, `replica2`'s slot was inactive and held 306 MB, and `replica1`'s, still catching up, showed 279 MB for a moment. With `max_slot_wal_keep_size` at its default, -1, there's no limit: a replica that stays down fills the primary's disk. `./cluster.sh start replica2` lets it catch up, and the slot holds 0 bytes again within seconds.

## Check

**1. `replica2`'s data was 2 seconds old while the primary showed it only about 100 bytes behind. How can both be true?**

<details><summary>Answer</summary>

Bytes behind counts WAL the replica hasn't replayed, and `recovery_min_apply_delay` holds back only commit records. Everything before a commit is replayed at once, but stays invisible until its commit is applied, 2 seconds later. So a few bytes can hide seconds of staleness. Users feel time, so alert on a heartbeat, which measures what they see; `replay_lag` only approximates it and can understate it. Bytes are for disk and network planning.

</details>

**2. With `synchronous_commit = on` and one synchronous standby, what does a commit wait for, and what happens to writes when that standby dies?**

<details><summary>Answer</summary>

It waits until the standby has flushed the commit's WAL to its own disk. When the standby dies, every commit waits, possibly forever, so the database stops accepting writes: you traded availability, being able to take writes, for durability, never losing one. Naming several standbys, such as `ANY 1 (replica1, replica2)`, lets any one of them confirm, so one failure doesn't stop writes.

</details>

**3. The router sends a user's reads to the primary when no replica has caught up. Why not send every read that follows a write to the primary?**

<details><summary>Answer</summary>

It works, and it's a common technique: read from the leader for a minute after a user's last write (Ref: DDIA: chapter 5 page 163). But the primary already takes every write, and reads are why you added replicas. Tracking LSNs sends a read to the primary only when no replica has the data yet, which here was almost never: `replica1` caught up within milliseconds.

</details>

**4. Failover is automatic in many systems. Why is it still risky with asynchronous replication?**

<details><summary>Answer</summary>

The promoted replica may lack the old leader's last commits, which are then lost, or come back later and conflict. If the old leader isn't really dead, as in GitHub's 2018 incident, both take writes: split brain. And the failure detector itself is a guess, made with a timeout, about a machine it can't see. Each of these has caused real outages.

</details>

**5. Chapter 17's Cassandra is leaderless. With `n = 3`, can a read with `r = 1` miss a write made with `w = 1`? What about `w = 2` and `r = 2`?**

<details><summary>Answer</summary>

With `w = 1` and `r = 1`, yes: the write may have reached one replica and the read asked another. With `w = 2` and `r = 2`, `w + r > n`, so the replicas read and the replicas written overlap in at least one, which holds the new value. Even that fails at the edges, such as concurrent writes, a write that failed on some replicas and wasn't rolled back, or a sloppy quorum (Ref: DDIA: chapter 5 page 181-183).

</details>

## Hard problems

**1. Fail over by hand.** Promote `replica1` with `SELECT pg_promote()` while the old primary still runs, write to both, then bring the old primary back as a replica of the new one. That takes `pg_rewind`, which rewinds a server to the point where its history split from another's. It needs `wal_log_hints = on` or data checksums, two settings that make the WAL show every page that changed, and the WAL back to the last checkpoint the two servers share. So first add `wal_log_hints = on` and `wal_keep_size = '512MB'` to the primary's settings in `cluster.sh`, and make a new cluster. `pg_rewind` also copies the new primary's configuration files, so set the rewound server's `port` and `cluster_name` back afterwards. Give it a `standby.signal` file, a `primary_conninfo` for the new primary, and a slot of its own there, because slots aren't copied. Then point `replica2` at the new primary. If it had already received the old primary's extra rows, its log says why it can't follow, and it needs a rewind too. Done when a script runs the whole failover, all three servers show the same rows, and your write-up says what happened to the rows written to the old primary after the promotion.

**2. A leaderless store.** In Go, build a key-value store over 3 in-memory replicas, behind a fake network that delays and drops messages. Writes carry a version and go to `w` replicas; reads ask `r` and return the newest version, with read repair. Run operations one at a time, and call a value stale if it's older than the last write that reached `w` replicas. Done when a test with one replica down at a time runs 10,000 random operations and never reads a stale value with `w = 2, r = 2`, does read stale values with `w = 1, r = 1`, and shows read repair updating a stale replica.

**3. Gossip Glomers: echo and broadcast.** Fly.io's Gossip Glomers are distributed systems challenges, checked by Maelstrom, which runs your nodes over a simulated network. Install Java 21, Graphviz and gnuplot, as Start here's Lab setup lists, download Maelstrom from its GitHub releases, and solve challenges 1 (Echo), 3a and 3b (Broadcast) in Go, with Maelstrom's Go library. Broadcast is replication by gossip, in which nodes pass on what they hear: every node must end up with every value, and no node leads. Done when `./maelstrom test -w echo --bin <your binary> --node-count 1 --time-limit 10`, then `./maelstrom test -w broadcast --bin <your binary> --node-count 1 --time-limit 20 --rate 10` (3a), and `./maelstrom test -w broadcast --bin <your binary> --node-count 5 --time-limit 20 --rate 10` (3b) each print `Everything looks good!`. Chapter 22 continues with 3c, under network partitions, when some nodes can't reach others, and with 3d and 3e, which make broadcast efficient.

**4. Questions and answers.** Consistent prefix reads rule out seeing writes out of order, such as an answer that arrives before its question (Ref: DDIA: chapter 5 page 165-167). In this chapter's cluster, can a reader of one replica see an answer before the question it answers, if the question was written first? Can a reader who switches between replicas? Done when your write-up answers both questions for this cluster, with the reason for each.

<details><summary>Answer</summary>

One query never can, on any replica. Postgres has one WAL, each replica applies it in order, and a query sees one snapshot, so whatever has the answer has the question. A page that asks twice can. Say it reads the questions first, on a replica that is behind, and then the answers, from another replica or from the same one a moment later. It can find an answer whose question it missed.

So read both in one query, or in one transaction at Repeatable Read, whose queries share a snapshot. Or use this chapter's session and read the answers first: the questions then come from a server at least as far along. Writes that go through different logs, such as partitions with their own leaders, which Chapter 20 introduces, break the order even for one query.

</details>

**5. Logical replication.** Logical replication needs `wal_level = logical` on the primary: set it with `ALTER SYSTEM`, then restart the primary with `./cluster.sh stop primary` and `start primary`. Create a `notes` table there, and publish it to a fourth Postgres server, made with `initdb` on port 5436, with `CREATE PUBLICATION`, which names the tables to send, and `CREATE SUBSCRIPTION`, which receives them on the other server. Then add a column to `notes` on the primary, and insert a row that uses it. Done when your write-up explains what logical replication copies and what it doesn't, what happened after the new column, and how you would change a replicated table's schema without stopping replication. Drop the subscription afterwards: while it's connected, the tests see a third replica.

## Write-up

In `notes/ch19.md`, draw your cluster: the primary, the two replicas, the WAL stream, the slots and your router. Put in your lag meter's numbers, and explain why bytes behind and time behind disagree. Then explain your router's two rules, read-your-writes and monotonic reads, with the LSNs that enforce each.

## At work

For a database your team uses:

1. Find how it replicates: how many copies, where they are, and whether commits wait for them.
2. Find whether reads go to replicas, and what the code does about lag: nothing, a sticky session, reading from the primary, or tracking positions.
3. Find how failover works: who decides, how long it takes, and what happens to writes in flight.
4. Ask its owners about the last failover, planned or not, and what users noticed.

Log what you found, without system names.
