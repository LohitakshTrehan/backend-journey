# 23 · Consistency and consensus

Linearizability makes many copies of data behave like one, and consensus is how nodes agree on one answer while some of them fail. You'll build a counter and a Kafka-style log on Maelstrom's shared stores, then a lock service on Raft, a consensus algorithm, whose log supplies Chapter 22's fencing tokens.

## One copy, as far as anyone can tell

You know this bug from the frontend. A user saves their profile, the app goes to the profile page, and the page shows the old name: the read went to a replica, or a cache, that hadn't caught up. Chapter 19 called that replication lag, and fixed two cases of it, read-your-writes and monotonic reads, for one user at a time. Most replicated databases promise only eventual consistency: if writes stop, the replicas converge, after some time nobody bounds. Until then, a read may return an old value, or find nothing (Ref: DDIA: chapter 9 page 322-323).

Linearizability fixes every case at once, and for everybody. The system behaves as if there were a single copy of the data, and each operation on it takes effect at one instant, somewhere between its request and its response. That gives two rules you can test (Ref: DDIA: chapter 9 page 324-327):

- Once a write has completed, every read that starts later returns that value or a newer one.
- Once any read has returned a new value, no read that starts later returns the old one, even while the write is still in progress.

The classic failure: Alice reloads a sports site and sees the final score, then tells Bob, who reloads and sees the game still running. Bob's request started after Alice's finished, so his older answer breaks linearizability (Ref: DDIA: chapter 9 page 324-325). It's a promise about recency, across every client, in real time.

Each bar below is one operation. Change what **Bob got** and when **Bob asks**, and predict the verdict before you look. When the answers are allowed, numbers show an order that explains them.

![Once Alice has the final score, nobody who asks later may be told the old one](../images/ch23-linearizable.png)

*[Click here to play with this interaction](../assets/ch23-linearizable/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1f54da93-5635).*

It isn't serializability, from Chapter 21, though the names sound alike:

|  | Serializability (Chapter 21) | Linearizability |
| --- | --- | --- |
| About | Transactions, each reading and writing many objects | Single reads and writes of one object |
| Promises | The result is as if the transactions ran one at a time, in some order | Each operation sees every write that completed before it started |
| Must that order match real time? | No | Yes |

A database can give both, which is called strict serializability. Two-phase locking and serial execution usually do. Serializable snapshot isolation doesn't: it reads from a snapshot, which by design leaves out writes newer than the snapshot (Ref: DDIA: chapter 9 page 329).

You need linearizability when nodes must agree on one fact right now (Ref: DDIA: chapter 9 page 330-332):

- **A lock or a leader.** Every node must see the same holder, or two nodes act as leader.
- **A uniqueness rule.** Two users claim one username, or two buyers the last seat: exactly one may win, and both must learn the same answer.
- **Two channels.** A web server saves an uploaded photo, then puts a message on a queue for a worker that makes a thumbnail. If the message travels faster than the photo store's replication, the worker reads the old photo, or none. You've seen the same race when a WebSocket push arrives before the data it refers to.

## Weaker promises, and what they cost

Of Chapter 19's replication methods, only some can be linearizable (Ref: DDIA: chapter 9 page 332-335):

| Replication | Linearizable? |
| --- | --- |
| Single leader | Possibly, if reads go to the leader. But a node that wrongly believes it's still the leader serves stale reads |
| Consensus, later in this chapter | Yes: it's built to prevent two leaders and stale replicas. etcd, a small replicated key-value store, works this way; ZooKeeper, Chapter 20's coordination service, does for writes, but serves reads from any replica, stale unless the client calls `sync()` first |
| Multi-leader | No: several nodes accept writes and merge them later |
| Leaderless, with quorums | Probably not: with variable network delays, a read can return the old value after another read returned the new one, even with w + r > n, Chapter 19's rule that every read overlaps every write in at least one replica |

Linearizability has two costs. The first shows during a network partition. A replica cut off from the others can refuse requests, and stay linearizable but unavailable, or answer from its own copy, and stay available but not linearizable. That's the CAP theorem. Its C, consistency, means linearizability, which isn't the C of ACID. Its A, availability, means that every node that's still running answers every request, however cut off it is. The theorem is often read as "pick two of consistency, availability and partition tolerance", but partitions happen whether you pick them or not, so it's really a choice for when one does. It says nothing about delays or dead nodes, so it helps little in designing a system (Ref: DDIA: chapter 9 page 335-338).

The second cost is there all the time. A node can't tell whether a newer write is still on its way, so before it answers it has to wait, or ask the others. Attiya and Welch proved that no design escapes this: a linearizable read or write takes at least time proportional to the uncertainty of network delays, the gap between a fast message and a slow one. In real networks that gap is wide, so linearizable operations are slow. That's why many databases skip it: for speed, not for fault tolerance. Even the RAM in a multi-core CPU isn't linearizable: each core works from its own cache, so for a moment another core can read an older value. A memory barrier, an instruction that makes a core's earlier writes visible to the others before it goes on, prevents that, and Chapter 15's mutex takes care of it for you (Ref: DDIA: chapter 9 page 338).

Between eventual and linearizable sit other models. The lab uses two key-value stores that come with Maelstrom, `seq-kv` (sequential) and `lin-kv` (linearizable). Each is one more node in the run, which all of yours reach by sending it messages, as your app reaches Redis:

| Model | What it promises | In this chapter |
| --- | --- | --- |
| Eventual | Replicas converge once writes stop | Chapter 22's broadcast |
| Causal | Every client sees related operations in order, a question before its answer; unrelated ones may come in any order | The next section |
| Sequential | All operations happen in one order that every client agrees on, and each client sees its own operations in order. But a client may act on an old state | Maelstrom's `seq-kv`: the counter |
| Linearizable | One order, which matches real time: an operation sees every operation that finished before it began | Maelstrom's `lin-kv`: the Kafka-style log. Raft: the lock |

Alice and Bob show the difference. Sequential consistency allows their story: put Bob's read first, then the write, then Alice's read, and neither of them ever sees the score go back. Linearizability forbids it, because Bob asked after Alice had her answer.

Both stores offer compare-and-set, or CAS, which the Go library calls `CompareAndSwap`: change a key only if it still holds the value you read. If another node changed it in between, the CAS fails, and you read again and retry. It's Chapter 21's optimistic `Edit`, on a key-value store.

Sequential consistency lets a read be stale in a precise way. Think of the store's history as a list of states, where every change adds one. Maelstrom's `seq-kv` remembers the last 32. An operation that changes nothing, such as a read or a failed CAS, may run on any of those that this node hasn't already moved past. An operation that changes the store runs on the newest state, and moves the node there. Writing the value a key already holds changes nothing, so it doesn't count. (The lab's version of Maelstrom, v0.2.4, has a bug in how it remembers those 32. A node more than 31 states behind can even be shown an older state again, but a busy node rarely falls that far.)

In two runs here, a counter that read `seq-kv` directly ended with its three nodes' last reads at 1330, 1325 and 1329 when 1330 had been added, and at 1290, 1291 and 1290 for 1291. The lab shows how to make those reads current.

The strip below is such a window of 32 states, with every add a 1. n2 is the node that stopped at 1325. Press **n2 reads** a few times: it can stand still or jump ahead, never go back. Then press **5 adds by others**, or switch to **lin-kv**.

![seq-kv may give a node an old total, but never one older than its last](../images/ch23-stale-read.png)

*[Click here to play with this interaction](../assets/ch23-stale-read/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1f54da93-5635).*

## Order, causality and Lamport clocks

Linearizability puts every operation in one order. Many systems need less: causal order. A question comes before its answer; a row is created before it's updated. Chapter 19's consistent prefix reads protected exactly that. But two operations that couldn't have influenced each other are concurrent, and neither comes first. So causal order is partial, like a Git history with branches, while linearizability is total, like a single line of commits (Ref: DDIA: chapter 9 page 339-342). Causal consistency is the strongest model that doesn't slow down with network delays, and stays available during a partition (Ref: DDIA: chapter 9 page 342).

To order events, systems hand out sequence numbers. A single leader's counter gives an order consistent with causality. Without one, the obvious schemes don't. Say one node hands out odd numbers and another even ones. The odd node is busier, so it has reached 99 while the even one is at 10. A client reads write 99, then makes a write because of it on the even node, which numbers it 12: the effect comes before its cause. Blocks of numbers given to each node fail the same way, and so do timestamps from clocks that disagree (Ref: DDIA: chapter 9 page 343-345).

Lamport timestamps fix that, which is what Chapter 22's Hard problem 4 used. Each node keeps a counter, and a timestamp is the pair (counter, node ID). The higher counter is the later timestamp. When two counters are equal, the higher node ID is, so no two timestamps ever tie. Every node and client carries the largest counter it has seen. When a node gets a request with a larger one, it jumps its own counter to it, then adds one for its next event. If a client reads from node 2 at counter 5 and then writes to node 1, whose counter is 1, node 1 jumps to 5 and stamps the write 6. So an effect always gets a larger timestamp than its cause (Ref: DDIA: chapter 9 page 345-346). The reverse isn't true: a larger timestamp doesn't prove that its node knew about the other event. Chapter 24's vector clocks can tell.

Lamport timestamps still aren't enough for a uniqueness rule. Afterward, you can say the lower timestamp claimed the username first. But when a request arrives, a node can't know whether another node is, at that moment, handing out a lower timestamp for the same name, unless it asks every node, and it can't decide at all if one of them is down. You need to know when the order is final (Ref: DDIA: chapter 9 page 347-348).

## A log that everyone agrees on

Total order broadcast is the tool for a final order. It's also called atomic broadcast. To deliver a message means to hand it to the application, which can be some time after it arrived. Total order broadcast promises two things: a message delivered to one node is delivered to every node, and every node delivers the messages in the same order. A message's place is fixed once it's delivered, and nothing can be inserted before it later. In other words, it's a log that every node reads in the same order (Ref: DDIA: chapter 9 page 348-349).

It does a lot of work (Ref: DDIA: chapter 9 page 349-352):

- **State machine replication.** You know a state machine from Redux: a reducer takes the state and an action, and returns the next state. Give two copies of a reducer the same actions in the same order, and they end up in the same state. Replicas work the same way when every message is a command. Each command must be deterministic: its result depends only on the state and the command, never on a clock or a random number. The lab's lock works this way.
- **Fencing tokens.** If every lock request is a message, its position in the log only grows, so it can serve as the fencing token from Chapter 22. ZooKeeper calls that number the zxid, for ZooKeeper transaction ID.
- **A linearizable compare-and-set.** To claim a username, append a claim to the log, read the log back, and win if the first claim for that name is yours. Reads must go through the log too, or wait until they've seen its latest position; otherwise a node reads its own stale copy. etcd's quorum reads and ZooKeeper's `sync()` do this, and so does the lab's `Holder`.
- **The other way around.** A register is one value that clients can read, overwrite and, here, compare-and-set. From a linearizable one you can build total order broadcast: take the next number with a CAS, and attach it to your message. The numbers have no gaps, so a node knows when it has every message before one. The lab's Kafka-style log hands out offsets, each message's place in its log, exactly this way, with one weakness: a sender that dies after taking a number, before writing its message, leaves a hole that every reader waits on.

Linearizable compare-and-set, total order broadcast and consensus turn out to be equivalent problems: solve one and you can build the others (Ref: DDIA: chapter 9 page 350-352). The link to consensus is that each place in the log is one decision: which message comes next. So a log is consensus, run again for every entry.

## Atomic commit and two-phase commit

Chapter 20 promised to explain why a transaction across partitions is costly. On one database, atomicity is simple: the commit record reaches the disk or it doesn't. Across nodes, sending "commit" to each one isn't enough: one may fail a constraint or crash, while the others have already committed, and a committed transaction can't be taken back, because others may already have read what it wrote and acted on it (Ref: DDIA: chapter 9 page 352-355).

Two-phase commit, or 2PC, adds a coordinator (Ref: DDIA: chapter 9 page 355-358). It's often a library inside the application that started the transaction, and sometimes a service of its own. The participants are the databases or shards that the transaction changed. Despite the name, 2PC has nothing to do with Chapter 21's two-phase locking, 2PL, which isolates transactions from each other. Think of a group trip:

1. **Prepare.** The coordinator asks each participant whether it can commit. A participant that says yes has written the changes durably and checked its constraints, and promises to commit if asked, even after a crash. Like a friend who puts down a hold on the hotel: that money is now promised.
2. **Commit.** If every participant said yes, the coordinator writes "commit" to its own log. That write is the commit point. Then it tells every participant, and keeps retrying until each one has heard. If any participant said no, or didn't answer, it aborts everywhere.

The weak spot is the coordinator. If it crashes after the participants voted yes, they're in doubt: they can't commit, in case someone voted no, and can't abort, in case the coordinator already committed. They wait for it to recover, holding their row locks the whole time, so other transactions on those rows wait too. 2PC is a blocking protocol. Three-phase commit adds a round in the middle: before anyone commits, every participant learns that all of them voted yes. If the coordinator then dies, the others can finish without it. But that's safe only with a perfect failure detector, one that always tells a crashed node from a slow one, which real networks can't provide (Ref: DDIA: chapter 9 page 358-359).

Below, two shards take part in one transaction. Compare Shard A's side of the two panels, then choose **It doesn't** to see the message it was missing.

![After its yes, Shard A can't tell these two worlds apart on its own](../images/ch23-in-doubt.png)

*[Click here to play with this interaction](../assets/ch23-in-doubt/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1f54da93-5635).*

In practice it's slow, too: the extra disk syncs and round trips made distributed transactions in MySQL more than ten times slower than single-node ones, by one report. When the coordinator's log is lost, in-doubt transactions can sit forever, holding locks, until an administrator decides them by hand, a heuristic decision that can break atomicity (Ref: DDIA: chapter 9 page 360-364). That's why Chapter 20's global index is updated outside the note's transaction: inside it, every note write would wait for 2PC across shards. Services that need to change two systems usually avoid 2PC as well. An outbox, from Chapter 9, saves the change and a message about it in one database's transaction, and delivers the message afterward. A saga is a chain of ordinary transactions, each with another that undoes it if a later step fails, such as canceling the hotel when the flight can't be booked. Neither blocks, but for a while others can see the work half done. Postgres can take part in 2PC, with `PREPARE TRANSACTION`, which Hard problem 3 uses.

## Consensus

Consensus means several nodes propose values and all decide on one. A correct algorithm promises four things (Ref: DDIA: chapter 9 page 364-365):

- **Uniform agreement.** No two nodes decide differently.
- **Integrity.** No node decides twice.
- **Validity.** The decided value was proposed by some node.
- **Termination.** Every node that doesn't crash eventually decides.

In Chapter 22's words, the first three are safety, and termination is liveness. 2PC breaks termination: when its coordinator dies, nobody decides. Consensus algorithms keep deciding as long as a majority of nodes are up and connected, and stay safe even when they aren't (Ref: DDIA: chapter 9 page 365-366). Viewstamped Replication, Multi-Paxos (Paxos run once for each value), Raft and ZooKeeper's Zab all decide a sequence of values, not just one, so each is a total order broadcast (Ref: DDIA: chapter 9 page 366-367).

Paxos is the best-known name, and on its own it decides one value, in two rounds. A node that wants to propose picks a ballot number, higher than any it has seen, and asks a majority to promise to ignore lower ballots. Each one that promises also reports the last value it accepted, if any. Then the proposer asks them to accept a value: the reported one with the highest ballot, or its own if there was none. Once a majority accepts, the value is decided: two majorities share a node, so any later proposer hears of it and proposes it again. Multi-Paxos keeps one leader for many values, so it runs the first round only once. Raft was designed to give the same guarantees and be easier to understand.

They all have a leader, and they all handle a leader that isn't really dead. Each leader is elected for an epoch: Raft calls it a term, Paxos a ballot, Viewstamped Replication a view. Epochs only grow, and each has at most one leader. A leader can't act on its own belief: to decide anything, it must get votes from a quorum, and a node votes for a proposal only if it hasn't seen a higher epoch. Every two majorities share a node, so a decision made in one epoch is seen by the next election (Ref: DDIA: chapter 9 page 368).

Raft, the algorithm in the lab, in a few steps:

1. A follower waits for heartbeats from the leader. If none come before its election timeout, which is random so nodes rarely tie, it becomes a candidate: it starts a new term and asks the others for their votes.
2. Each node votes once per term, and only for a candidate whose log is at least as up to date as its own: its last entry has a later term, or the same term and the log is at least as long. A committed entry is on a majority, so any majority of voters includes a node that has it, and that node refuses a candidate that's behind. A candidate with votes from a majority becomes the leader.
3. The leader appends each command to its log and sends it to the followers. Once a majority has stored an entry from the leader's own term, it's committed, with every entry before it, and every node applies them to its state machine, in log order.
4. A leader cut off from the majority can still append entries, but can never commit them. When it hears from a higher term, it steps down, and the new leader's log replaces its uncommitted entries.

The lab's lock runs on hashicorp/raft, the Go library inside HashiCorp's Consul, a coordination service like those described below. As the Raft paper advises, a new leader first appends an empty entry, a no-op. Step 3 is why: entries left from an earlier term commit only along with one from the leader's own. Without the no-op, they would wait until a client happened to send something new.

A log that only grows would fill the disk, and a new node would have to replay all of it. So now and then each node saves a snapshot, a copy of its state as of one log entry, and deletes the entries up to there. For the lock, the state is the current leases. A node that is new, or too far behind, gets the leader's snapshot first and then the entries after it, much as a new Postgres replica does in Chapter 19.

Below, clients a, b and c all ask for the same lock, named job. Go **Back** to see how n1 came to hold an entry nobody will apply, and **Next** to see it replaced.

![Only an entry a majority stores becomes a grant](../images/ch23-raft-lock.png)

*[Click here to play with this interaction](../assets/ch23-raft-lock/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#1f54da93-5635).*

Consensus has limits (Ref: DDIA: chapter 9 page 369). Every decision waits for a majority to answer, as synchronous replication does. A majority means three nodes survive one failure, and five survive two; during a partition, the minority side stops. Most algorithms assume a fixed set of nodes. Changing it is harder: while some nodes count the old set and others the new one, two majorities might not share a node. And elections are triggered by timeouts, so a slow network can cause one election after another, during which nothing is decided. Cassandra's `IF NOT EXISTS`, from Chapter 17, runs a round of Paxos among the key's replicas before writing, which is why it costs extra round trips.

## Coordination services

Few teams run consensus inside their own service. They use a coordination service, such as ZooKeeper, etcd or Consul: a small key-value store, on three or five nodes, that runs consensus and offers what applications need (Ref: DDIA: chapter 9 page 370-372):

| Feature | What it gives you |
| --- | --- |
| Linearizable compare-and-set | Locks and leader election |
| A total order of operations | A number that only grows (ZooKeeper's zxid, etcd's revision): fencing tokens |
| Failure detection | Sessions kept alive by heartbeats; keys tied to a session vanish when it ends (ZooKeeper's ephemeral nodes, etcd's leases) |
| Change notifications | Watches: a client learns at once when a key changes |

The three differ mostly in shape. etcd is a flat key-value store, with linearizable reads by default, and Kubernetes keeps its state in it. ZooKeeper, the oldest, is a tree of small nodes, where a read may be stale unless the client calls `sync()` first. Consul adds service discovery and health checks to a key-value store. If your platform already runs one of them, that's usually the one to use.

Consensus provides the first two. The other two make them practical: a lock disappears when its holder's session times out, and the waiting nodes hear about it instead of polling. Thousands of application nodes can rely on a five-node service instead of voting among themselves (Ref: DDIA: chapter 9 page 371-372). Typical uses are electing a leader, assigning partitions to nodes and finding them, as HBase does through ZooKeeper in Chapter 20, and service discovery (Ref: DDIA: chapter 9 page 371-373).

Chapter 20 also mentioned Kafka's move off ZooKeeper. Kafka kept its cluster metadata in ZooKeeper: which partitions exist, and which server leads each one. It also used ZooKeeper to elect its controller, the one server that tells the others about new leaders. KRaft, for Kafka Raft, was proposed in KIP-500 (KIPs are Kafka Improvement Proposals, its RFCs). It replaced that with a quorum of Kafka's own controller nodes, which agree on a metadata log with a protocol based on Raft, and Kafka 4.0 dropped ZooKeeper. Google's own lock service, Chubby, is one of Chapter 24's papers.

The lab's lock service is a small coordination service. Each acquire is a log entry, and its log index is the fencing token, as with the zxid. The leader stamps each command with its own clock, so every replica decides whether a lease has expired in the same way. Reads go through the log, so a deposed leader can't answer from its stale copy. Chapter 8's stampede guard across processes could use such a lock, but a cache doesn't need one: as Chapter 22 noted, a stale entry ends with its TTL. A lock on consensus earns its cost where acting twice does lasting harm: a payment, a file, or a cron job that must run once, Chapter 22's Hard problem 5, which Hard problem 2 here builds.

## Read alongside

**Core, this week:**

- **DDIA** chapter 9: in week 24, "Consistency Guarantees", page 322-323, "Linearizability", page 324-338, and "Ordering Guarantees", page 339-352; in week 25, "Distributed Transactions and Consensus", page 352-373.
- **Jordan has no life** (YouTube): [Linearizable Databases](https://www.youtube.com/watch?v=C_XLEeWUq3M), [Distributed Consensus - Raft Leader Election](https://www.youtube.com/watch?v=Al2JNJBGG30), [Distributed Consensus - Raft Writes](https://www.youtube.com/watch?v=FByzF2D_-KU), [Two Phase Commit - Distributed Transactions](https://www.youtube.com/watch?v=7DoT2sTGulc) and [What is ZooKeeper? - Coordination Services](https://www.youtube.com/watch?v=F06tdYgcz_A).
- **AlgoMaster** System Design: [Consistency Models](https://algomaster.io/learn/system-design/consistency-models), [Lamport Timestamps](https://algomaster.io/learn/system-design/lamport-timestamps), [Consensus Algorithms](https://algomaster.io/learn/system-design/consensus-algorithms), [Raft Algorithm](https://algomaster.io/learn/system-design/raft-algorithm) and [Two-Phase Commit (2PC)](https://algomaster.io/learn/system-design/two-phase-commit-protocol). System Design Interviews: [ZooKeeper](https://algomaster.io/learn/system-design-interviews/zookeeper).
- **Free:** Fly.io's Gossip Glomers challenges [4](https://fly.io/dist-sys/4/), [5a](https://fly.io/dist-sys/5a/) and [5b](https://fly.io/dist-sys/5b/). The [Raft site](https://raft.github.io/), whose animation shows an election and log replication, and the Raft paper, [In Search of an Understandable Consensus Algorithm](https://raft.github.io/raft.pdf), sections 5.1 to 5.4.

**Go deeper:**

- **Jordan has no life**: [ZooKeeper - Better Than Chubby?](https://www.youtube.com/watch?v=3S51y5OwbRQ), [Kafka Raft (KRaft) - When ZooKeeper Fails](https://www.youtube.com/watch?v=xP7YUk3lP7g), [Percolator - Two Phase Commit In Practice](https://www.youtube.com/watch?v=UkL1qYif6hE), [Megastore - Paxos ... But Better?](https://www.youtube.com/watch?v=bx-wLCfnkNY), [Is Google Spanner the BEST Database?](https://www.youtube.com/watch?v=YIaYoxqpE7E) and, from Systems Design Interview Questions, [21: Distributed Locking](https://www.youtube.com/watch?v=Lp8oITg0MiI).
- **AlgoMaster** System Design: [Paxos Algorithm](https://algomaster.io/learn/system-design/paxos-algorithm), [The Problem with Distributed Transactions](https://algomaster.io/learn/system-design/distributed-transactions-problems) and [SAGA Pattern](https://algomaster.io/learn/system-design/saga-pattern), with the [Distributed System Fundamentals](https://algomaster.io/learn/system-design/distributed-system-concepts-exercises) and [Distributed Transactions](https://algomaster.io/learn/system-design/distributed-transactions-exercises) exercises. System Design Interviews: [Coordinating Transactions Across Services](https://algomaster.io/learn/system-design-interviews/distributed-transactions). Kafka: [Why Kafka Moved Away from ZooKeeper](https://algomaster.io/learn/kafka/why-kafka-moved-away-from-zookeeper) and [Understanding KRaft](https://algomaster.io/learn/kafka/understanding-kraft).
- **Free:** Jepsen's map of [Consistency Models](https://jepsen.io/consistency/models). Martin Kleppmann's [Please stop calling databases CP or AP](https://martin.kleppmann.com/2015/05/11/please-stop-calling-databases-cp-or-ap.html). Leslie Lamport's 1978 paper, [Time, Clocks, and the Ordering of Events in a Distributed System](https://lamport.azurewebsites.net/pubs/time-clocks.pdf). etcd's [API guarantees](https://etcd.io/docs/v3.6/learning/api_guarantees/). The [hashicorp/raft package docs](https://pkg.go.dev/github.com/hashicorp/raft). [KIP-500](https://cwiki.apache.org/confluence/display/KAFKA/KIP-500%3A+Replace+ZooKeeper+with+a+Self-Managed+Metadata+Quorum), Kafka's plan to replace ZooKeeper. Maelstrom's [services](https://github.com/jepsen-io/maelstrom/blob/main/doc/services.md), which defines `seq-kv` and `lin-kv`.

## Lab

This lab stands alone, in Go, in two parts. Part 1 runs Maelstrom, like Chapter 22's, which needs Java 21, Graphviz and gnuplot from Start here's Lab setup. If `java -version` can't find Java, add Homebrew's `openjdk@21` to your PATH:

```bash
echo 'export PATH="$(brew --prefix openjdk@21)/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
java -version
```

Then download Maelstrom into the lab's folder, from the repo root:

```bash
cd labs/ch23-consensus
curl -LO https://github.com/jepsen-io/maelstrom/releases/download/v0.2.4/maelstrom.tar.bz2
tar xjf maelstrom.tar.bz2
go test ./...
```

Git ignores `maelstrom/`, the archive and `runs/`, where each test keeps its run. If Chapter 22's folder already has Maelstrom, point at it instead of downloading it again:

```bash
export MAELSTROM="$PWD/../ch22-faults/maelstrom/maelstrom"
```

Part 2 needs nothing else: its tests run three Raft nodes inside the test program, joined by an in-memory network the tests can cut.

The folder is a Go module, `consensus`, with Maelstrom's Go library and hashicorp/raft:

- `cmd/counter` and `cmd/kafka`, which start one Maelstrom node each, complete
- `counter.go`, a counter kept in each node's memory, and `kafka.go`, a log kept in memory, which solves challenge 5a on one node: the starters for Part 1
- `lock.go`, the lock service's types, with its state machine and service not written yet: the starter for Part 2
- `cluster.go`, which runs Raft nodes in one process and can stop or isolate any of them, `clock.go`, a fake clock the tests move, and `store.go`, a store that checks fencing tokens, as in Chapter 22's Hard problem 1, all complete
- `inprocess_test.go`, 2 tests that run your Part 1 nodes inside the test program, on a store the test plays; `maelstrom_test.go`, 2 that run Maelstrom exactly as Fly.io's challenges do; and `lock_test.go`, 10 tests of the lock
- `helpers_test.go` and `edn_test.go`, which run Maelstrom and read its results

All 14 tests fail. The two Maelstrom runs take about 40 seconds and 75 to 100 seconds, so the suite takes about 2 minutes; the lock's tests take about 2 seconds in all. Run one step at a time with `-run`.

### Step 1: a counter on a shared store

Challenge 4: three nodes add to one counter, a hundred operations a second, while Maelstrom cuts the network between them. Once it heals, each node's last read must return the total. This is the starter:

```go
// Counter is a grow-only counter for challenge 4.
//
// This starter keeps the count in the node's own memory. That works with one node. With three, each
// node counts only the adds sent to it, so each node's last read returns a different, smaller total.
//
// TODO: keep the total in Maelstrom's seq-kv service, which every node shares, under one key, and
// keep nothing in the node. Make kv a maelstrom.NewSeqKV(n), and give every call a context with a
// timeout (context.WithTimeout), so a slow or lost reply can't hang the handler.
//  1. add: read the key (an error whose maelstrom.ErrorCode is KeyDoesNotExist means 0), then
//     CompareAndSwap it from what you read to that plus delta, with createIfNotExists true. If
//     another node changed the total in between, the swap fails with PreconditionFailed: read again
//     and retry. Return any other error, such as a timeout: the swap may have counted, and a retry
//     could add twice.
//  2. read: return the key's value. seq-kv is only sequentially consistent, and the lesson shows what
//     that lets a read return. If the last reads still differ, see the Lab section's Hint 1.
type Counter struct {
	n  *maelstrom.Node
	kv *maelstrom.KV

	mu    sync.Mutex
	total int
}
```

Run `go test -run TestCounter ./...`, which runs two tests. `TestCounterInProcess` runs three nodes inside the test, in about a second and a half, on a `seq-kv` that always answers a read from the oldest state it may, so a stale read fails on every run. It also loses the reply to one change, which must count once. Then `TestCounter` runs Maelstrom. On the starter, `TestCounter` fails with `the nodes' last reads were [308 335 604], and the total of the adds was [[1247 1247]]`, with your own numbers: each node counted only its own adds. The total is a list of ranges, each a lowest and a highest value, because an add whose reply never came may or may not have counted.

### Step 2: a Kafka-style log

Challenge 5b: two nodes serve a Kafka-style log, with four clients sending, polling and committing a thousand operations a second. A log here is an append-only list of messages, as Chapter 9's Redis stream was, and a message's offset is its place in that list. A client polls for the messages from an offset on. When it has handled them, it commits the last offset, so that whoever reads this log next knows where to start. That commit is only a bookmark: it has nothing to do with a transaction's, or with Raft's. Each send gets an offset, which must be unique and grow within its log, and no client may see a message without the ones before it. This is the starter:

```go
// Kafka is a Kafka-style log for challenge 5.
//
// This starter solves challenge 5a, on one node: it keeps each log in memory. With two nodes, each
// keeps its own logs, so both hand out the same offsets, and a client that sends to one node and polls
// the other misses messages.
//
// TODO, for 5b: keep the logs in Maelstrom's lin-kv service, which both nodes share and which is
// linearizable, and keep nothing in the node. Make kv a maelstrom.NewLinKV(n). For each log <key>,
// use three kinds of key: next/<key> holds the next offset to hand out, msg/<key>/<offset> holds one
// message, and commit/<key> holds the committed offset.
//  1. send: take the next offset with a compare-and-set loop on next/<key>, as in the counter. Then
//     write the message under its offset, and reply with the offset.
//  2. poll: for each log, read messages from the requested offset on, at most pollLimit of them. Stop
//     at the first offset with no message: a send may hold that offset and not have written it yet,
//     and skipping it would show the client a later message before an earlier one.
//  3. commit_offsets: move each commit/<key> forward with a compare-and-set loop, never back, since
//     an older commit can arrive late. list_committed_offsets reads them, and leaves out logs with
//     none.
type Kafka struct {
	n  *maelstrom.Node
	kv *maelstrom.KV

	mu        sync.Mutex
	logs      map[string][]int // a log's messages, by offset
	committed map[string]int
}
```

Run `go test -run TestKafka ./...`. The starter fails with `:inconsistent-offsets (3237 of them)`: both nodes handed out the same offsets. Your node hands out offsets the way the lesson's "other way around" builds total order broadcast. At Fly.io's settings, Maelstrom rarely or never sees some of the TODO's rules broken: a poll that skips a missing offset, a reply sent before the message is stored, a commit that moves back or is never stored. The first two can hide or lose a message, and the last makes consumers process messages again. So `TestKafkaInProcess` checks them on every run, without Maelstrom, on a store that holds one write back. Run it first, with `go test -race -run TestKafkaInProcess ./...`.

### Step 3: the lock's state machine

Part 2 builds the lock service from the diagram. `FSM`, short for finite state machine, is the lesson's reducer: its state is the leases, and each command changes them. Raft calls its `Apply` with each committed entry, on every node, in the same order:

```go
// Apply applies one committed log entry and returns a Result.
//
// TODO: decode l.Data into a Command (json.Unmarshal; return Result{Err: err} if it fails), then, under
// f.mu, look up the lock's current lease. It is live if it exists and c.Now is before its Expires.
// Decide with c.Now, never time.Now(): every replica applies this entry, each at its own moment, and
// they must all decide the same way.
//   - acquire: if another owner's lease is live, return Result{Lease: that lease, Err: ErrHeld}. If
//     c.Owner's own lease is live, renew it: same token, Expires c.Now plus c.TTL. Otherwise grant a
//     new lease whose token is l.Index, the entry's place in the log.
//   - release: if the lease doesn't exist, or its owner or token differ from the command's, return
//     ErrNotHolder. Otherwise delete it, and return it, even if it has expired.
//   - any other Op: return an error. Apply must never panic, or the entry would crash every replica.
func (f *FSM) Apply(l *raft.Log) any {
	return Result{Err: errNotWritten}
}
```

Write `Apply`, then `Snapshot` and `Restore`, whose TODOs are in the same file. Run `go test -race -run 'TestApply|TestRenew|TestSnapshot' ./...`: three tests that hand your FSM log entries directly, without Raft.

### Step 4: the service

`Service` is the lock service on one node. Only the leader grants, releases and answers who holds a lock:

```go
// Acquire takes the lock for owner, with a lease that lasts ttl. If owner already holds it, Acquire
// renews the lease and returns the same token.
//
// TODO (a helper that Release can share will help):
//  1. If s.raft.State() isn't raft.Leader, return s.notLeader().
//  2. Build the Command, with Now set to s.clock.Now(), and encode it with json.Marshal.
//  3. f := s.raft.Apply(data, s.timeout) appends it to the log and sends it to the followers. Wait on
//     f.Error(): it returns nil once a majority has the entry and this node's FSM has applied it.
//     Return its error otherwise, turning raft.ErrNotLeader (errors.Is) into s.notLeader().
//  4. f.Response() is what your Apply returned: a Result. Return its Lease and Err.
func (s *Service) Acquire(name, owner string, ttl time.Duration) (Lease, error) {
	return Lease{}, errNotWritten
}
```

Two functions share a name here. `s.raft.Apply` proposes an entry, on the leader; your FSM's `Apply` runs it, on every node, once it's committed. The first returns a future, which is close to a promise: `f.Error()` waits for it, as `await` does, and `f.Response()` then holds what your `Apply` returned.

Write `Acquire`, `Release` and `Holder`. Run `go test -race -run 'TestFollower|TestAcquire|TestFailover|TestIsolated|TestHolder|TestNew' ./...`. Those 7 tests start three nodes and:

- send requests to a follower, which must name the leader instead of answering
- take, renew and release the lock on a healthy cluster
- crash the leader while a lease is held, and check that the new leader still knows the lease, and that a late write with the old token is rejected
- cut the leader off, and check that it grants nothing while the other two elect a leader that can
- keep a cut-off leader believing it leads, for a second, while the others move the lock, and check that its `Holder` doesn't report the old holder, or say that nobody holds the lock
- crash the leader just after it granted the lock, before the others learned that the grant committed, and check that the new leader's `Holder` waits until it has applied it
- compact the log into a snapshot, then add a fourth node, which must catch up from the snapshot

In hashicorp/raft, the timeout you pass to `Apply` and `Barrier` only limits how long they wait to start: `Error()` then waits until the entry commits, or the node loses its leadership. That's why the cut-off leader's `Holder` takes about a second to fail. To watch Raft at work, run a test with `RAFT_LOG=info` and `-v`: you'll see each election, with its term. Before one, a node asks for a pre-vote: would the others vote for it, if it raised its term? Only with a majority's yes does it start an election, so a node that was cut off can't push everyone's term up when it rejoins. The log shows lines such as `pre-vote successful, starting election`.

### Step 5: everything

```bash
go vet ./...
go test -race ./...
```

All 14 tests pass. The race detector watches the lock tests and the two in-process tests, but not the nodes that Maelstrom runs as separate programs, as Chapter 22 explained. So keep any state a node shares between handlers behind a mutex, or keep no state in the node at all, as the lesson suggests.

<details><summary>Hint 1: reads that lag</summary>

`seq-kv` lets a read run on an old state, but runs every change on the newest one, and moves your node there. So before reading the counter, change something: write a value that key has never held to a key of this node's own, such as `sync/<node ID>`. Make it a string, such as the node's start time and a counter joined by a dash. Maelstrom's Go library sends numbers as float64, so an integer above 2^53, such as `time.Now().UnixNano()`, loses its last digits, as a JavaScript `Number` does, and two writes can carry the same value. Your read then sees every add that finished before that write.

</details>

<details><summary>Hint 2: one compare-and-set loop</summary>

`send` and `commit_offsets` both read a key, compute a new value, and compare-and-set it, retrying on `PreconditionFailed`. Write one helper that takes the key and a function from the current value to the next, and returns the value it replaced. For `send`, the replaced value is your offset.

</details>

<details><summary>Hint 3: why a leader's own copy can be stale</summary>

A leader that has been cut off doesn't know it yet: it still says `raft.Leader` until it has gone a set time without hearing from a majority. hashicorp/raft calls that time the leader lease; it's Raft's own, and has nothing to do with your lock's leases. It's an addition to the Raft paper, where an old leader steps down when it hears from a higher term. Meanwhile the others elect a new leader and change the lock. `s.raft.Barrier(timeout)` puts an entry through the log: it can commit only if this node is still the leader of a majority, and when it does, the FSM has applied every entry before it. If it fails, return the error instead of reading.

</details>

## Break it

1. **Read without catching up.** In your counter, read the total without writing to your own key first. `TestCounterInProcess` fails every time, with `n1 read 1 after adds of 2 had finished`. `TestCounter` fails with `the nodes' last reads were [1250 1250 1246], and the total of the adds was [[1250 1250]]`, with your own numbers, and only when luck picks an old state: three runs of four passed here. One node's last read came from an old state.
2. **Offsets without compare-and-set.** In `send`, read `next/<key>`, then write it back plus one, instead of the compare-and-set loop. `TestKafka` fails with `:inconsistent-offsets (196 of them), :lost-write (199 of them), :unseen`, with your own counts: two sends read the same number, so two messages got one offset, and a client saw one of them while the other was lost. `:unseen` lists messages that no poll ever returned. `TestKafkaInProcess` fails too, when 20 sends reach both nodes at once.
3. **Each replica's own clock.** In `Apply`, decide whether a lease is live with `time.Now()` instead of `c.Now`. `TestApplyUsesCommandTime` fails with `b's acquire 5 s into a's 10 s lease: got {Lease:{Owner:b Token:6 Expires:2001-01-01 00:00:15 +0000 UTC} Err:<nil>}, want ErrHeld`. On a real cluster, replicas that apply the same entry a moment apart could disagree about who holds the lock.
4. **Read the leader's copy.** In `Holder`, skip the barrier and read the FSM. `TestHolderIsLinearizable` fails with `the isolated n1 answered Holder with {Owner:a Token:4 Expires:2001-01-01 00:00:10 +0000 UTC}, but b holds the lock now`: a deposed leader that still believes it leads answered from its own copy, the trap the lesson's single-leader row describes (Ref: DDIA: chapter 9 page 333).

## Check

**1. A bank's database is serializable, using serializable snapshot isolation. Is it linearizable? Give a sequence of operations that shows the answer.**

<details><summary>Answer</summary>

Not necessarily. Under SSI, each transaction reads from a snapshot taken when it started. Transaction A transfers money and commits. Transaction B started a moment before A committed, and doesn't finish until after; it reads the old balance from its snapshot, although A had completed before B's read ran. That's serializable, in the order B then A, but not linearizable, because a read missed a write that had completed. Two-phase locking would make B wait for A's locks and read the new balance.

</details>

**2. A three-node cluster runs Raft. A partition leaves one node on one side and two on the other. What can each side do, and which choice from the CAP theorem has the system made?**

<details><summary>Answer</summary>

The two-node side has a majority: it elects a leader, if it hasn't got one, and keeps committing writes. The lone node can't commit anything. If it was the leader, it steps down when it hears from a higher term, or, in hashicorp/raft and etcd, once it hasn't heard from a majority for a while (`LeaderLeaseTimeout` in hashicorp/raft, 50 ms in the lab's cluster); its uncommitted entries are later overwritten. The system chose to stay linearizable and give up availability on the minority side. A client that can reach only the lone node gets errors or timeouts.

</details>

**3. A client reads from node 2, which answers with Lamport counter 7, then writes to node 1, whose counter is 3. What timestamp does the write get, and why does it matter? Why can't timestamps like this decide who gets a username?**

<details><summary>Answer</summary>

The read gives the client counter 7, which it sends with the write; node 1 jumps from 3 to 7, then stamps the write (8, node 1). The write may depend on what the client read, so it must order after it, and 8 is above 7. For usernames, a node deciding a claim right now can't know whether another node is about to stamp a lower timestamp on a claim for the same name without asking every node, and it's stuck if one is down. Timestamps order events after the fact; they don't say when the order is final. Total order broadcast does.

</details>

**4. In two-phase commit, the coordinator crashes right after every participant voted yes. What do the participants do, and what does that cost the rest of the database?**

<details><summary>Answer</summary>

They're in doubt. They voted yes, so they mustn't abort, in case the coordinator decided to commit; and they don't know whether every other participant voted yes, so they mustn't commit either. They wait for the coordinator to recover and read its log. Meanwhile they hold the locks on every row the transaction touched, so any other transaction that touches those rows waits too. If the coordinator's log is lost, an administrator has to decide by hand.

</details>

**5. In the lab's lock, why can the fencing token be the entry's log index? Why must `Apply` use the time in the command rather than its own clock?**

<details><summary>Answer</summary>

Every replica applies the same entries in the same order, and no two committed entries share an index, across leaders too, since a new leader's entries go after every committed one. So a later grant always gets a larger index, which is all a fencing token needs. `Apply` runs on every replica, each at its own moment, and must reach the same decision on each, or the replicas disagree about who holds the lock. The leader's clock reading, stored in the entry, is the same everywhere.

</details>

## Hard problems

**1. Raft, yourself.** Write your own Raft, as a Maelstrom node for its `lin-kv` workload, following Maelstrom's [Raft tutorial](https://github.com/jepsen-io/maelstrom/blob/main/doc/06-raft/index.md) (in Ruby; write yours in Go), or MIT's free [6.5840 Lab 3: Raft](https://pdos.csail.mit.edu/6.824/labs/lab-raft1.html). Done when `./maelstrom test -w lin-kv --bin <your node> --node-count 3 --concurrency 4n --rate 30 --time-limit 60 --nemesis partition --nemesis-interval 10 --test-count 10` reports every run valid, or Lab 3's tests pass. In that command, `4n` means four clients per node, and the nemesis is the part of Maelstrom that causes faults, here a network partition every 10 seconds or so.

**2. The cron job, with consensus.** Chapter 22's Hard problem 5 designed a lock for a job that must run once a minute on one of three servers. Build it on this lab's lock service: three runners, each calling `Acquire` with a 10-second lease every second, and the holder running each minute's job, which writes its result to a `Store` with its token. A token alone lets a paused runner write just before the new one, so add a method to `Store` that also refuses a second result for a minute it already has. Use the fake clock. Done when a test that crashes the Raft leader, pauses the holding runner past its lease, and cuts a node off shows every minute's job run, and never two accepted writes for one minute. Compare your design with AlgoMaster's [Design Distributed Locking Service](https://algomaster.io/learn/system-design-interviews/design-locking-service).

**3. Two-phase commit in Postgres.** Postgres takes part in 2PC with `PREPARE TRANSACTION 'id'`, then `COMMIT PREPARED 'id'` or `ROLLBACK PREPARED 'id'`; set `max_prepared_transactions` to 10 first, which takes a restart. Write a coordinator in Go that moves a note between two of Chapter 20's shard databases in one transaction, logging its decision to a file before sending it. Done when a test that kills the coordinator after both prepares shows the transaction in `pg_prepared_xacts`, Postgres's view of transactions that are prepared and undecided, and another writer blocked on its row, and a restarted coordinator finishes it from its log.

<details><summary>Answer</summary>

Between the prepare and the decision, each shard's row lock outlives the coordinator, so the other writer waits for as long as the coordinator is down: that's the blocking the lesson describes. The restarted coordinator reads its log: if it holds "commit", it sends `COMMIT PREPARED` to both shards; if it holds nothing, no participant can have been told to commit, so it can safely roll back. Without the log, you'd be making the administrator's heuristic decision.

</details>

**4. A log with an owner per key.** Challenge [5c](https://fly.io/dist-sys/5c/) asks for an efficient 5b. Give each log key an owner node, by hashing the key, as Kafka gives each partition a leader: the owner keeps the log in memory and hands out offsets, other nodes forward to it, and only committed offsets stay in `lin-kv`. Done when `TestKafka` still passes and `:msgs-per-op` under `:net :servers` in the run's `results.edn`, Chapter 22's verdict file, is at most half of your 5b node's, and your write-up says what this design loses when the owner crashes.

**5. A new leader with a fast clock.** In the lab, the leader stamps each command with its clock. Suppose the new leader after a failover reads 3 seconds ahead of the old one. What happens to a lease the old leader granted for 10 seconds, 2 seconds before the failover? How would you change the service so a failover never ends a lease early? Done when your write-up gives the lease's real length after the failover, and your change keeps it at 10 seconds whichever clock is fast.

<details><summary>Answer</summary>

The new leader's next command carries a time 3 seconds ahead, so the lease looks 5 seconds old instead of 2, and it expires 3 seconds early: another client can take the lock 5 seconds after the failover, while the holder believes it has 3 seconds left. Fencing tokens keep the storage safe, but the holder wastes work. A fix: when a node becomes leader, append an entry that restarts every lease's countdown from its own clock, with its full TTL, plus the election timeout. A lease can then last longer than its TTL, but never shorter. The etcd server does this: on becoming leader, it restarts every lease's countdown from its own clock, with the lease's TTL (or what was left of it, if lease checkpoints are on) plus the election timeout (`Promote` in its lease package).

</details>

## Write-up

In `notes/ch23.md`, draw the diagram's log from memory, with three nodes, a cut-off leader and its uncommitted entry. Explain in your own words the difference between `seq-kv` and `lin-kv`, using what your counter had to do. Then explain why your Kafka offsets can't repeat, and why the lock's tokens can't either, and say which property of the log each relies on.

## At work

For a system your team owns:

1. Find one place that needs linearizability: a lock, a leader, a uniqueness rule or a check across two channels. Find what provides it today.
2. Find a read served by a replica or a cache, and decide what goes wrong if it's stale, and for how long.
3. Find any coordination service your team depends on, for leader election, locks or configuration, and what your service does when it's unreachable.
4. Find a write that spans two systems, such as a database and a queue, and whether it uses 2PC, an outbox, or hopes for the best.

Log what you found in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
