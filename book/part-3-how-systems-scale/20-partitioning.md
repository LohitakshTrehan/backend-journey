# 20 · Partitioning and consistent hashing

Partitioning splits a dataset so each node holds only part of it, and the hard part is deciding which node holds which key without moving most of the data whenever a node joins. You'll build three ways to place keys that beat the obvious one, spread notes across Postgres databases, find notes by tag two ways, and move them onto a new database.

## Why split the data

You've partitioned users before if you've run an A/B test. A test framework usually puts a user in a bucket by hashing their ID, such as `hash(userId) % 100`, so the same user always lands in the same bucket. Change 100 to 120, and most users jump to a different bucket, which ruins the experiment. A partitioned database has the same problem with data instead of users, and moving data costs far more than moving users.

Chapter 19's replication copies the whole dataset to every node. That adds read capacity, but every node still stores everything, and every node still has to apply every write. Partitioning, also called sharding, gives each node a part of the data instead, so storage and writes spread too (Ref: DDIA: chapter 6 page 199-200). Each system names the part differently: a shard in MongoDB and Elasticsearch, a region in HBase, a tablet in Bigtable and a vnode in Cassandra. Cassandra's own word partition, as Chapter 17 used it, means something smaller: the rows that share one partition key. One vnode holds many of those. Most systems replicate their data too: each partition has copies, so in a leader-based system it has a leader on one node and followers on others, and each node leads some partitions and follows others (Ref: DDIA: chapter 6 page 200-201).

The goal is to spread data and load evenly. When the spread is unfair, the partitioning is skewed. A partition with far more load than the others is a hot spot, and it limits the whole system, because adding nodes doesn't help the one that's overloaded (Ref: DDIA: chapter 6 page 201).

## Key ranges or hashes

There are two ways to turn a key into a partition (Ref: DDIA: chapter 6 page 202-205):

|  | Key-range partitioning | Hash partitioning |
| --- | --- | --- |
| A partition holds | Every key from its start up to the next partition's start, like the volumes of an encyclopedia | Every key whose hash falls in its range of hash values, or whose hash leaves its number as the remainder, as with Redis Cluster's slots |
| Range scans, such as "notes from note-0200 to note-0300" | Ask only the partitions that overlap the range | Ask every partition: neighboring keys are scattered |
| Hot spots | Keys that arrive in order all land in one partition: with timestamps as keys, every write goes to today's | A good hash spreads even similar keys evenly |
| Used by | Bigtable, HBase, and MongoDB's ranged sharding | Cassandra, DynamoDB, Redis Cluster, and MongoDB's hashed sharding |

A sensor database shows the trade. If the key is the timestamp, all of today's writes hit one partition while the others sit idle. If the key starts with the sensor's name, writes spread across partitions, but a query for one time range must now ask once per sensor (Ref: DDIA: chapter 6 page 203). Cassandra mixes the two, as Chapter 17 used: the first part of the primary key, the partition key, is hashed to pick the nodes that hold the row. The rest, the clustering columns, keeps rows with the same partition key together and sorted. So one tag's newest notes are a single sorted read, while different tags spread over the nodes (Ref: DDIA: chapter 6 page 204-205).

The hash function matters. It doesn't need to be cryptographic, which means built to be hard to reverse or forge, as Chapter 6's SHA-256 is. But it must give the same answer in every process, because every client and node has to work out the same place for a key. Java's `Object.hashCode()`, for example, may give a different number each time the program runs (Ref: DDIA: chapter 6 page 203). It must also spread similar keys far apart, which this lab's Break it 1 shows a plain hash failing to do.

## Rebalancing: mod N, the ring and fixed slots

Data grows, nodes fail and machines are added, so the assignment of keys to nodes has to change. Moving partitions from one node to another is called rebalancing. It should move no more data than it must, spread the load fairly afterward, and keep the database answering while it runs (Ref: DDIA: chapter 6 page 209). While a partition moves, the old assignment keeps serving its reads and writes, until the copy is done (Ref: DDIA: chapter 6 page 210).

`hash(key) % N` fails the first rule. When N goes from 4 to 5, a key stays put only if both remainders agree, which happens for about 1 key in 5, so about 80% of keys move (Ref: DDIA: chapter 6 page 210). Three better strategies exist, and this lab builds all three.

**A ring of virtual nodes.** Picture the hash values, from 0 to 2^64 − 1, bent into a circle. Each node is placed at many points on it, by hashing names such as `n0#0`, `n0#1` and `n0#2`; each point is a virtual node. A key belongs to the first point at or after its own hash, going clockwise and wrapping past the top back to 0. When a node joins, its points land between existing points, and it takes over only the keys just before each of them. Every other key stays where it was. When a node leaves, its points go, and the keys before each one fall to the next point clockwise. With many points, that shares its load among many nodes instead of handing it all to one neighbor.

The picture is the lab's own ring, and its bars count the same 100,000 keys as the table below it. Compare **1 point each** with **100 points each**, then press **Remove n4** and **Add n4** to see whose keys it takes.

![One point per node gives n1 most of the ring; many points even it out](../images/ch20-ring.png)

*[Click here to play with this interaction](../assets/ch20-ring/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#06afa76c-4f28).*

Many points per node matter as much as the ring. With one point each, the gaps between points are uneven, and so is the load. The lab's `cmd/moves` placed 100,000 keys on four nodes, then added a fifth:

| Partitioner | Keys moved | Busiest node's load / average, with 4 nodes | With 5 nodes |
| --- | --- | --- | --- |
| hash mod N | 80.1% | 1.01 | 1.01 |
| Ring, 1 virtual node each | 6.8% | 2.49 | 3.11 |
| Ring, 10 virtual nodes each | 8.6% | 1.30 | 1.49 |
| Ring, 100 virtual nodes each | 20.1% | 1.05 | 1.10 |
| Ring, 256 virtual nodes each | 21.7% | 1.09 | 1.09 |
| 1,024 slots | 20.1% | 1.01 | 1.01 |

The fair share for a fifth node is 20%. With one point, the new node landed in a short gap and took only 6.8%, while the busiest node carried 3.11 times its share. With 100 points per node, both numbers are close to fair. Cassandra now places each node at 16 points by default, and chooses them with an algorithm that keeps the load even; before version 4.0, it placed 256 at random. More points have a price: with replication, each point gives a node more neighbors that hold copies of its data, so more pairs of failed nodes can leave some range without enough copies.

The name needs a warning. Consistent hashing was defined by Karger and others in 1997, for spreading load across web caches without central control. Their "consistent" means that the answer changes as little as possible when nodes come or go. So two machines with slightly different lists of the nodes still agree about most keys. It has nothing to do with the consistency of Chapters 19 and 21. The ring with many random points per node, Cassandra's scheme before version 4.0, is close to that original idea. Many other databases that say "consistent hashing" mean hash partitioning in general (Ref: DDIA: chapter 6 page 204, 212-213).

**A fixed number of partitions.** Create many more partitions than nodes, once, and give each node several whole partitions. A key's partition never changes: `hash(key) % 1024`, say. When a node joins, it takes whole partitions from the others until every node holds a fair number. Only those partitions move, and the table above shows it moves the fair 20%. Redis Cluster works this way with 16,384 slots, and so do Riak, Elasticsearch and Couchbase. The catch is choosing the number. It caps how many nodes you can ever have, because each node needs at least one whole partition. And each partition grows with the data: over 1,024 partitions, 10 GB is about 10 MB each, but 100 TB is about 100 GB each. Moving one that big takes about 16 minutes at 100 MB a second. Starting with far too many instead costs files and bookkeeping for partitions that hold almost nothing. So a number fit for today's data may be wrong in five years (Ref: DDIA: chapter 6 page 210-211). Amazon's Dynamo began with random points on a ring and moved to fixed, equal partitions, its paper reports, because they balanced load better and were simpler to move and back up. While Redis Cluster moves a slot, a client that asks the old node for a key that has already left it gets an `ASK` redirect to the new node, for that one request.

Go from **4 nodes** to **5 nodes** with **hash mod N**, then with **20 fixed slots**, and count the blue boxes. Each slot here holds one key; a real slot holds many.

![A fifth node: hash mod N moves 16 of 20 keys, fixed slots move 4](../images/ch20-fixed-slots.png)

*[Click here to play with this interaction](../assets/ch20-fixed-slots/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#06afa76c-4f28).*

**Dynamic partitioning.** Key-range databases split a partition in two when it grows past a size limit, and merge small neighbors, much as a B-tree splits a page with no room left into two half-full ones. HBase splits a region when it outgrows a size limit, up to 10 GB by default (Ref: DDIA: chapter 6 page 212). MongoDB did the same for years; today it [splits a range](https://www.mongodb.com/docs/manual/core/sharding-balancer-administration/) only when it has to move part of it to another shard. The number of partitions then follows the data, but an empty database starts with one partition, so every write goes to one node until the first split. If you know roughly how your keys will be spread, you can pre-split: create an HBase table with its boundaries already chosen, and it starts with many partitions on many nodes.

| Strategy | Partitions | A new node | Used by |
| --- | --- | --- | --- |
| A ring of virtual nodes | A fixed number per node | Adds its points, and takes a slice from many nodes | Cassandra, Amazon's original Dynamo, and Ketama, a library that memcached clients use |
| A fixed number of partitions | Fixed for the life of the database | Takes whole partitions from the others | Redis Cluster, Riak, Elasticsearch, Couchbase, and Dynamo later |
| Dynamic partitioning | Grows with the data | Receives some of the partitions that splits create | HBase, Bigtable, MongoDB |

Whichever strategy, deciding when to rebalance is risky. Moving partitions copies a lot of data. An automatic rebalance needs nobody awake at night, but it can start for the wrong reason. Suppose one node is overloaded and answers slowly, so the others take it for dead and move its partitions away. The copying adds load to that node, to the nodes receiving the data and to the network between them, so more nodes slow down and look dead too. That's why many systems propose a new assignment and wait for an operator, a person who runs the database, to approve it (Ref: DDIA: chapter 6 page 213-214).

## Hot keys

A hash spreads different keys, but it can't split one key. When a celebrity posts, millions of likes may land on one post's counter, and every one goes to the same partition (Ref: DDIA: chapter 6 page 205). Chapter 17 met the same problem: its Cassandra tag counters all sit in one partition, so every new note writes to the same machines.

Most databases leave the fix to you. One fix is to add a small random number to the hot key: writes to `likes:post42` go to `likes:post42:00` through `likes:post42:99`, which hash to different partitions. Reads now have to fetch all 100 keys and add them up, and you have to track which keys are split, because splitting every key would make every read 100 times more expensive (Ref: DDIA: chapter 6 page 205). Chapter 8's hard problem took the read side's load off a hot key with a small in-process cache; Hard problem 1 here splits the writes.

## Finding data by something other than its key

The lab splits notes by ID. A query by tag can't use the partitioning, because notes with one tag can be on any partition. It needs a secondary index, one on something other than the key, and that index has to be split across the nodes too. There are two ways to do it. Their names come from search engines: a document is the thing stored, here a note, and a term is what you look it up by, here a tag (Ref: DDIA: chapter 6 page 206-209):

|  | Local index, partitioned by document | Global index, partitioned by term |
| --- | --- | --- |
| Where an index entry lives | On the same partition as its note | On the partition that owns the tag |
| A write | Touches one partition | Touches the note's partition and one per tag |
| A query by tag | Asks every partition and merges the answers: scatter/gather | Asks one partition |
| Used by | MongoDB, Cassandra, Elasticsearch | DynamoDB's global secondary indexes |

Compare **Find go** and **Save note-003** under each index: the work moves from the read to the write. The notes and tags are on the shards where the lab's ring puts them.

![The index decides who pays: the search or the save](../images/ch20-tag-index.png)

*[Click here to play with this interaction](../assets/ch20-tag-index/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#06afa76c-4f28).*

Scatter/gather is the same pattern as a `Promise.all` over many fetches: the query is as slow as its slowest partition, so one slow node slows every query. That effect is called tail latency amplification, and it grows with the number of partitions. Chapter 8 worked it out for a page: if each call has a 1% chance of being slow, 100 calls at once include a slow one 63% of the time (Ref: DDIA: chapter 6 page 207). A global index answers from one partition, but a write must now update several partitions, which would need a transaction across nodes, a distributed transaction, to stay atomic; Chapter 23 explains why that's costly. So global indexes are usually updated asynchronously: the write is confirmed first, and the index catches up a moment later. A search just after a write can miss it. DynamoDB states its global indexes update within a fraction of a second in normal circumstances (Ref: DDIA: chapter 6 page 209). The lab's `Put` updates the global index on other shards outside the note's own transaction, though while that transaction still holds the note's row lock. As Chapter 4 said, Postgres locks a row that a transaction changes until the transaction ends, and any other write to that row waits. So two writes to one note can't interleave, and leave one's tags on the note and the other's in the index. A new note has no row to lock yet, so `Put` creates its row first and locks that; Chapter 21 shows why rows that don't exist yet are the hard case. A crash, or an error from one tag's shard, can still leave the global index wrong until something repairs it, because rows already written on other shards don't roll back with the note. So `Put` writes the new tags' rows before it deletes the old ones. What can be left over is an extra row, which a reader can check against the note, and never a note missing from its own tag.

A global index usually answers with IDs. To show the notes, you then ask each note's own partition, unless the index also stores a copy of what the page needs. Take that further and you have a third way, Chapter 17's: store each note again under each of its tags, partitioned by tag. One partition then answers the whole query, but every change to a note must reach all its copies.

## Request routing

With data spread across nodes, a client needs to know which node to ask. There are three answers (Ref: DDIA: chapter 6 page 214-216):

- **Any node.** The client asks any node, which answers or forwards the request. Cassandra works this way, and its nodes learn the partition map from each other by gossip: each node passes what it knows to a few others, until every node has heard it. Clients stay simple, but a request that lands on the wrong node takes an extra hop.
- **A routing tier.** A router that knows the map forwards each request. MongoDB's `mongos` routers work this way. They get the map from the config servers, a few servers that hold only facts about the cluster, such as which shard has which keys. Clients stay simple here too, but every request takes an extra hop, and the routers are one more thing to run and keep up.
- **A partition-aware client.** The client holds the map and goes straight to the right node. A Redis Cluster client does: if it asks the wrong node, the node answers with a `MOVED` error naming the right one, and the client updates its map. HBase and Kafka clients hold a map too, which they fetch from the cluster. There's no extra hop, but each language needs a client library that keeps the map current. HBase finds its map through ZooKeeper, a small replicated store for facts that a whole cluster must agree on. Kafka used ZooKeeper too, until it got a consensus protocol of its own, a way for nodes to agree on one answer even when some of them fail; version 4.0 removed ZooKeeper. Chapter 23 explains both.

The lab's `Cluster` is a partition-aware client: it holds the partitioner and computes the shard itself.

## Partitions and order

Chapter 19's cluster had one log, so every replica saw writes in the same order. Each partition has its own leader and its own log, and there is no order across partitions. Suppose a question is written to partition A and its answer, a moment later, to partition B. A reader of B's follower can see the answer while A's follower hasn't received the question yet: the consistent-prefix anomaly that Chapter 19 left for this chapter (Ref: DDIA: chapter 5 page 165-167). The usual fix is to put writes that depend on each other in the same partition, by choosing the key: partition by conversation, not by message. Redis Cluster lets you do this inside a key: only the part between braces, called a hash tag, is hashed, so `{thread42}:question` and `{thread42}:answer` share a slot. Hard problem 2 has you see the anomaly happen.

The picture opens at step 3, when a reader has the answer and no question. Switch to **Key: the conversation**, then press **Back** and **Next** to watch the same four steps with one log.

![Two logs share no order, so an answer can show up before its question](../images/ch20-two-logs.png)

*[Click here to play with this interaction](../assets/ch20-two-logs/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#06afa76c-4f28).*

## Read alongside

**Core, this week:**

- **DDIA** chapter 6, sections "Partitioning and Replication", page 200-201, "Partitioning of Key-Value Data", page 201-205, and "Rebalancing Partitions", page 209-214.
- **Jordan has no life** (YouTube): [Introduction to Partitioning](https://www.youtube.com/watch?v=Bt8ZMC_Yuys) and [Consistent Hashing - Rebalancing Partitions](https://www.youtube.com/watch?v=z-xxLoJAfmY).
- **AlgoMaster** System Design: [Partitioning](https://algomaster.io/learn/system-design/database-partitioning), [Sharding](https://algomaster.io/learn/system-design/sharding) and [Consistent Hashing](https://algomaster.io/learn/system-design/consistent-hashing). Newsletter: [Consistent Hashing Explained](https://blog.algomaster.io/p/consistent-hashing-explained).
- **Free:** the [Redis cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/), sections "Key distribution model" and "Hash tags".

**Go deeper:**

- **DDIA** chapter 6, sections "Partitioning and Secondary Indexes", page 206-209, and "Request Routing", page 214-216.
- **Jordan has no life**: [PostgreSQL Scaling - Citus](https://www.youtube.com/watch?v=Fcb9bJnA9_c), from the channel's Deep Dives.
- **AlgoMaster** System Design Interviews: [Handling Hot Keys](https://algomaster.io/learn/system-design-interviews/hot-keys), [Counting at Scale](https://algomaster.io/learn/system-design-interviews/distributed-counting) and [Scaling Write Traffic](https://algomaster.io/learn/system-design-interviews/high-write-traffic). Kafka: [Record Keys and Partitioning](https://algomaster.io/learn/kafka/record-keys-and-partitioning) and [Reassigning Partitions and Scaling Clusters](https://algomaster.io/learn/kafka/reassigning-partitions-and-scaling-clusters). Newsletter: [What is Database Sharding?](https://blog.algomaster.io/p/what-is-database-sharding), [Sharding vs. Partitioning](https://blog.algomaster.io/p/sharding-vs-partitioning), [How Indexing Works in Distributed Databases](https://blog.algomaster.io/p/indexing-in-distributed-databases) and [Designing a Distributed Key-Value Store](https://blog.algomaster.io/p/designing-a-distributed-key-value-store).
- **Free:** Karger and others, [Consistent Hashing and Random Trees](https://www.cs.princeton.edu/courses/archive/fall09/cos518/papers/chash.pdf), the 1997 paper. Lamping and Veach, [A Fast, Minimal Memory, Consistent Hash Algorithm](https://arxiv.org/abs/1406.2294), for Hard problem 3. The [Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), sections 4.2 on partitioning and 6.2, whose Strategy 3 moved to equal-sized partitions. Cassandra's [Dynamo architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html) page. Postgres's [table partitioning](https://www.postgresql.org/docs/16/ddl-partitioning.html), for Hard problem 4.

## Lab

This lab stands alone, in Go, and spreads notes across four Postgres databases on the server you installed in Chapter 4. From the repo root:

```bash
cd labs/ch20-partitioning
go test ./...
```

The tests make four databases, `notes_test_ch20_s0` to `notes_test_ch20_s3`, named after `TEST_DATABASE_URL`'s database, which is `postgres://localhost/notes_test` unless you set it. Each database is a shard. Every test needs Postgres running, even the ones that never touch a shard, because the test program makes the shards first. The folder is a Go module, `partitioning`:

- `partitioner.go`, with the `Partitioner` interface, `Hash`, `ModN`, `Load` and `Skew`, complete
- `measure.go`, `ring.go`, `slots.go`, `ranges.go` and `cluster.go`, the starters
- `partition_test.go` and `cluster_test.go`, the 18 tests, and `helpers_test.go`, which makes the shards
- `cmd/moves`, which prints this chapter's table of keys moved

All 18 tests fail. They take about 5 seconds.

### Step 1: measure, then a ring

Write `Moved` in `measure.go`, then `Add`, `Remove` and `Owner` in `ring.go`. This is the starter's `Owner`:

```go
// Owner returns the node of the first point at or after r.hash(key), going round to the first point
// when key hashes past the last one. An empty ring returns "".
//
// TODO: binary-search r.points for the first point whose hash is at least r.hash(key):
// slices.BinarySearchFunc returns that index, or len(r.points) if every point is smaller. Hint 1.
func (r *Ring) Owner(key string) string {
	return ""
}
```

Run `go test -run 'TestMoved|TestRing' ./...`. The tests check that a key at exactly a point's position belongs to that point, and that keys past the last point wrap to the first. They also check that adding a node moves keys only to it, and that 100 points per node keep the busiest node under 1.15 times its share. Then run `go run ./cmd/moves` and compare the ring's and mod N's rows with the table in this chapter; the slots row matches once Step 2 is done.

### Step 2: fixed slots

Write `Add` and `Remove` in `slots.go`. The fifth node's share is 1,024 / 5, or 204 rounded down. It takes them from the other four, and no slot moves anywhere else. Run `go test -run TestSlots ./...`.

### Step 3: key ranges

Write `Partition`, `Put` and `Scan` in `ranges.go`. Put 1,000 keys into partitions of at most 100, and every partition ends with 50 to 100 keys. A scan over a tenth of them asks only the few partitions that overlap it. Run `go test -run TestRanges ./...`.

### Step 4: a sharded store

`cluster.go` stores notes in shards. Each shard has a `notes` table, a `local_tags` table for its own notes and a `global_tags` table for the tags it owns. A tag gets its shard as a note does, by the same partitioner: the key for the tag go is `tag:go`, which `tagKey` builds, so a tag and a note with the same name are different keys. Write `Put` and `Get`, then `ByTagLocal` and `ByTagGlobal`. The tests count which shards each operation asks: `Get` asks one, `ByTagLocal` all four, and `ByTagGlobal` only the tag's shard. Keep the first lines of `Put`, which take one of the cluster's Put slots. These aren't Step 2's slots: they're a semaphore, as in Chapter 15, that limits how many `Put`s run at once. The limit prevents a deadlock. A `Put` holds a connection to its note's shard while it takes another to write the global index. With enough `Put`s at once, every connection of two pools could be held by `Put`s waiting for the other pool, and none could go on; the slots keep fewer `Put`s running than any pool has connections. `TestConcurrentPuts` pauses a `Put` of a new note just before its first global index write, and starts a second `Put` of the same note, which must wait for the first one's row lock. Next, it holds the lock of a note that exists until two `Put`s wait for it, so the second must read the tags the first one wrote. Then it runs more `Put`s than a pool has connections. Run `go test -run 'TestClusterPutGet|TestByTag|TestRetag|TestConcurrentPuts' ./...`.

### Step 5: rebalance

Write `Rebalance`, which copies, then switches, then deletes, after clearing away what a failed one may have left. `TestRebalance` stores 300 notes on three shards, adds the fourth, and moves the notes three times: with rings, with slots and with mod N. The ring moves 74 of the 300 notes, the slots 73 and mod N 214; `Hash` is the same everywhere, so your numbers match if your `Add` takes each node's lowest-numbered slot. It also runs one `Get` while the copies are made, which must answer at once, and one that began just before the switch, which must still find its note. `TestRebalanceFailure` makes a shard refuse one row, in four places: copying a note, copying an index row, deleting a note and deleting an index row. Each time it checks that every note can still be read, and edits the notes that were moving. Then it runs `Rebalance` again, once to finish and once to go back, and checks that no edit was lost and no old tag came back. `TestErrors` checks that every method returns the database's errors, including a global index row that the tag's shard refuses to write or delete, and one shard that can't be read. Run `go test -run 'TestRebalance|TestErrors' ./...`.

### Step 6: everything

```bash
go vet ./...
go test -race ./...
```

All 18 tests pass.

<details><summary>Hint 1: finding a point with a binary search</summary>

`slices.BinarySearchFunc(r.points, h, func(p point, h uint64) int { return cmp.Compare(p.hash, h) })` returns the index of the first point whose hash is at least `h`, which is the owner. If every point is smaller, it returns `len(r.points)`: wrap to index 0.

</details>

<details><summary>Hint 2: giving slots away one at a time</summary>

Recount after every move. `s.Counts()` gives each node's slots; pick the node with the fewest, other than the one you're removing, and give it one slot. A node that holds no slots isn't in `Counts`, so `Add` must count the new node as one more.

</details>

<details><summary>Hint 3: splitting a partition</summary>

After the insert, `keys[len(keys)/2]` is the new partition's start. Copy `keys[mid:]` into the new part and `keys[:mid]` back into the old one with `slices.Clone`: two slices of one array would overwrite each other on the next insert.

</details>

<details><summary>Hint 4: why copy, switch, delete</summary>

A note moves when `next.Owner(id)` isn't the shard it's on, and a global index row moves when `next.Owner(tagKey(tag))` isn't. If you deleted each note right after copying it, a note that had moved would vanish for `Get`, which still uses the old route, and a failure partway would leave it unreachable. Copying everything first keeps every note where the old route looks; switching makes the new copies the ones read; deleting last only removes extras. Nothing else must write while `Rebalance` runs: a `Put` to a note that was already copied would go to its old shard and be lost. Redis Cluster's `ASK` redirect is how a real system serves those writes during a move.

What a failed run leaves behind is a trap for the next one. A copy of a note is out of date as soon as somebody edits the note, so copy a note only from the shard that `c.route` says owns it. An index row on the wrong shard may name a note that has lost the tag since, so delete those rows before you copy anything.

Reads may go on, and that's what `c.mu` is for. A `Get` that picked the old shard just before the switch would find its note deleted a moment later, so take the lock to switch: it waits until such reads are done. The lab keeps the route in memory. A real cluster stores its map where a restart finds it, because a program that came back with the old route would look for the moved notes where they no longer are.

</details>

## Break it

1. **Drop the mix.** In `partitioner.go`, make `Hash` return `h.Sum64()` instead of `mix(h.Sum64())`. `TestRingBalance` fails: `with 100 virtual nodes each, the busiest of 5 nodes has 3.13 times the average load; it should be under 1.15`. `TestRingAdd` reports that adding a node moved 0.550 of the keys, `TestRingOwner` that `Hash` changed, `TestClusterPutGet` that `shard s1 holds no notes`, and `TestRebalanceFailure` that fewer than two notes move from s2 to s3. Without `mix`, `Hash` is plain [FNV-1a](https://www.rfc-editor.org/rfc/rfc9923.html), a short, fast hash that takes a key in one byte at a time and multiplies by a constant after each. The last byte gets only one multiplication, too few to scatter it. So `n0#1` and `n0#2` land less than a millionth of the ring apart, and a node's 100 points bunch up in a few spots. `mix`, the final step of a hash called MurmurHash3, scrambles the bits, so names that are almost the same land far apart.
2. **Strictly after.** In `Owner`, look for the first point whose hash is greater than the key's, not greater or equal. `TestRingWrapAround` fails with `Owner("k100"), at position 100, = "b", want "a"`: a key exactly at a point belongs to that point. Your messages may come in another order.
3. **Forget the old tags.** In `Put`, skip deleting the `global_tags` rows of tags a note no longer has. `TestRetag` fails: `ByTagGlobal("go") = [note-001 note-002 note-003 note-004 note-005 note-006] ... (7), want [note-100] (1)`. `TestRebalanceFailure`, `TestConcurrentPuts` and `TestErrors` fail with it. The local index stayed right, because it lives in the note's own transaction.
4. **Forget to switch.** In `Rebalance`, move everything but leave `c.route` as it was. `TestRebalance` fails with `after Rebalance, Get(note-005): note not found`, and `TestRebalanceFailure` fails too: the note moved, and the cluster still looks for it where it was.

## Check

**1. Adding a fifth node moved 80% of the keys with hash mod N and 20% with the ring. Why is 20% the least any scheme can move, if the new node is to get its fair share?**

<details><summary>Answer</summary>

After the change, a fair share for each of five nodes is a fifth of the keys. The new node starts with none, so at least a fifth of all keys must move to it. The ring, the slots and a perfect scheme all move about that much; mod N moves four times as much, because a key stays only if its remainders mod 4 and mod 5 happen to match. The 1-point ring moved less, 6.8%, only because its new node got far less than its share.

</details>

**2. Why does a ring need many virtual nodes per node, when one point each already moves few keys?**

<details><summary>Answer</summary>

With one point each, the gaps between points are random and uneven, so some nodes own far more of the ring than others: the busiest of five carried 3.11 times its share. A new node also takes keys from only one neighbor. Many points per node average out the gaps, so each node owns close to its share, and a new node takes a little from many nodes instead of a lot from one.

</details>

**3. Your notes are partitioned by ID. A page shows all notes with a tag, and it's slow. What are your options?**

<details><summary>Answer</summary>

A local index makes the query scatter/gather across every partition, so it's as slow as the slowest partition, and it gets slower as you add partitions. A global index, partitioned by tag, answers from one partition, but each write must update several partitions, usually asynchronously, so a new note can take a moment to appear under its tag. You could also partition by tag, if that's the main query, at the cost of the queries by ID. Which one fits depends on how often each query runs and how fresh it must be.

</details>

**4. Thousands of sensors each write a reading every second, keyed by timestamp, into a key-range-partitioned database. What goes wrong, and how would you fix it?**

<details><summary>Answer</summary>

Every write goes to the partition holding the newest timestamps, a hot spot, while the others sit idle. Prefix the key with the sensor's ID, so each sensor's readings stay in order within its own range and writes spread across partitions. A query for one time range across all sensors then has to ask once per sensor (Ref: DDIA: chapter 6 page 203).

</details>

**5. Chapter 17 kept a count of notes per tag in Cassandra. Why is that a hot spot, and what would you change?**

<details><summary>Answer</summary>

Chapter 17 kept every tag's counter in one partition, so that one query could read them all: every new note writes to that partition, whatever its tags. Spread the counters over several partitions, by tag or by a bucket number, so writes land on different nodes, and have the read ask each one. A single very popular tag is then still a hot key: split its counter into sub-counters with a random suffix, and add them up when reading. Do that only for the tags that need it, and track which ones they are, because every split makes reads more expensive.

</details>

## Hard problems

**1. Split a hot counter.** Add `Incr(ctx, tag)` and `Count(ctx, tag)` to `Cluster`, with a `counters` table on each shard. A tag listed as hot gets 64 sub-counters, `tag#0` to `tag#63`, each placed by the partitioner; `Incr` picks one at random, and `Count` adds all 64. Done when a test makes 10,000 concurrent increments of one hot tag on four shards and no shard takes 60% of the writes, where without splitting one takes them all. `Count` must return exactly 10,000, a tag not listed as hot must still cost one query to read, and your write-up says why one shard still takes well above 25%: 64 keys placed by hash are too few to spread evenly, and the ring's uneven arcs add to that.

**2. Questions and answers across partitions.** In Go, simulate two partitions, each a leader with a follower that applies its leader's writes in order, each after a random delay of 0 to 50 ms. Write a question to partition A, then its answer to partition B, and read both followers in a loop. Done when a test shows a reader that sees the answer without the question, and a second version, which partitions by conversation ID, never does in 10,000 tries.

<details><summary>Answer</summary>

Each follower is a prefix of its own leader's log, but nothing orders A's log against B's. The reader can see B's answer while A's follower is still behind on the question, so two causally related writes, one made because of the other, come out of order. Partitioning by conversation puts the question and the answer in the same log, which every follower applies in order. The other fix is to record, with each write, the writes it depends on, and to make a reader wait until it has them all, which is how causally consistent systems work.

</details>

**3. Jump consistent hash.** Lamping and Veach's jump consistent hash, from Google in 2014, maps a key to one of N buckets in a few lines of code, with no ring and no memory, and moves only the fair share of keys when N grows. Implement it as a `Partitioner` and add a row for it to `cmd/moves`. Done when your table shows its moves and its skew, and your write-up explains why it suits adding shards but can't remove an arbitrary one.

<details><summary>Answer</summary>

Jump hash numbers its buckets 0 to N−1, and a key can only move to the newest bucket when N grows, which is why moves are minimal and memory is zero. But the buckets are numbers, not names: removing bucket 2 of 5 would renumber the others, and most keys would move. It fits sharded storage that only grows, with replication handling failed machines, which is how its paper uses it.

</details>

**4. Partitioning inside one Postgres.** Postgres can partition a table on one server: create `notes` with `PARTITION BY HASH (id)` and four partitions, load 100,000 rows, and compare `EXPLAIN` for a lookup by ID with one by tag. Done when your write-up explains partition pruning, a section of the Postgres page in the reading, and what partitioning on one server gains and what it doesn't. It must also say how [Citus](https://docs.citusdata.com/en/stable/get_started/what_is_citus.html), an extension that makes several Postgres servers work as one sharded database, spreads a table's shards across them.

**5. Design drill: a key-value store.** Design a Dynamo-style key-value store on paper: a ring of virtual nodes, each key replicated to the next three distinct nodes clockwise, quorum reads and writes, which are Chapter 19's `w + r > n`, and a node that joins or fails. Done when your design answers, with numbers for 20 nodes: how much data moves when a node joins, what happens to writes while a node is down, and how a client finds the right node. Compare with AlgoMaster's [Designing a Distributed Key-Value Store](https://blog.algomaster.io/p/designing-a-distributed-key-value-store).

## Write-up

In `notes/ch20.md`, draw a ring with three nodes and two points each, place five keys on it, then add a fourth node and show which keys move. Put in your `cmd/moves` table and explain the 1-point and 100-point rows. Then compare your local and global indexes: what each asks, and when you'd choose each.

## At work

For a large dataset your team stores:

1. Find whether it's partitioned, by what key, and with which strategy: key ranges, hashes, a ring or fixed slots.
2. Find a query that doesn't use the partition key, and how it's answered: scatter/gather, a global index or a copy partitioned another way.
3. Ask its owners whether it has hot keys, how they found them, and what they did.
4. Find out how a new node or shard is added, and how long the last rebalance took.

Log what you found in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
