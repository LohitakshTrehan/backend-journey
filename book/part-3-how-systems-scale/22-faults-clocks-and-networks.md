# 22 · Faults, clocks and networks

Across a network, a node can't tell a slow peer from a dead one, can't fully trust its own clock, and can stop for seconds without knowing. You'll solve four of Fly.io's Gossip Glomers, free challenges in distributed systems: nodes that hand out unique IDs, then nodes that spread values to each other through network partitions, and do it cheaply.

## Partial failure

You've met this in the browser. A `fetch` that never resolves might mean the request never left, the server is still working on it, the server crashed halfway, or the response got lost on the way back. Chapter 2 showed that a timeout tells you only that you stopped waiting. A single computer mostly fails completely: a bug crashes the program, and the same input gives the same result. A distributed system fails in parts: some nodes work while others don't, and the same request can succeed, fail or vanish. That's partial failure, and it's nondeterministic, which makes it hard to test (Ref: DDIA: chapter 8 page 274-277).

Engineers still build reliable systems from unreliable parts, as TCP gives reliable streams over a network that drops packets. But the reliability has limits, and the software must be written for the faults it can't hide (Ref: DDIA: chapter 8 page 277).

## Unreliable networks

The networks between your servers are asynchronous, in a sense that has nothing to do with `async` functions: a message may arrive, arrive late or never arrive, and nothing bounds how late (Ref: DDIA: chapter 8 page 277-278). When a node sends a request and hears nothing, any of these may have happened:

| What happened | Did the work get done? |
| --- | --- |
| The request was lost, perhaps in a cut network | No |
| The request is waiting in a queue, behind other traffic | Not yet |
| The other node crashed | Maybe, partly |
| The other node is paused, as the section on pauses below explains | Not yet, but it will be |
| The reply was lost | Yes |
| The reply is late | Yes |

The sender can't tell these apart. A network partition is the case where some nodes can't reach others at all: a network fault, which has nothing to do with Chapter 20's partitions of data. It happens in real data centers, from misconfigured switches, the boxes that join a data center's machines into a network, and a switch upgrade gone wrong, to sharks biting undersea cables (Ref: DDIA: chapter 8 page 279-280). Some failures do give a quick answer: a connection refused, if the process died but its machine still runs. But in general the only way to detect a fault is a timeout (Ref: DDIA: chapter 8 page 280-281).

Choosing the timeout is a trade, as Chapter 19's failover showed. Too short, and a node that's only slow is declared dead: its work moves to other nodes, which are probably just as busy, and the extra load can spread the failure. Too long, and users wait for a node that really is gone (Ref: DDIA: chapter 8 page 281-282). Delays have no upper bound because every hop has a queue: a busy switch, an operating system too busy to run the receiver yet, a virtual machine whose host paused it, and TCP resending a lost packet, as in Chapter 2 (Ref: DDIA: chapter 8 page 282-283). To notice a dead node when nobody is asking it anything, nodes send each other heartbeats, small "I'm alive" messages, often once a second, and time the gaps between them. Some systems measure those gaps and adjust the timeout as they go. Cassandra's phi accrual failure detector does: instead of "alive" or "dead", it gives a level of suspicion, phi, which rises the longer a silence lasts compared with the usual gap (Ref: DDIA: chapter 8 page 284).

Telephone networks once avoided all this by reserving a fixed slice of bandwidth for each call, which bounds the delay. Data networks share bandwidth instead, because computer traffic is bursty, and sharing is what makes the delay unbounded (Ref: DDIA: chapter 8 page 284-287). So "slow" and "dead" look the same, and every distributed system has to decide what to do when it can't tell.

## Unreliable clocks

You already use two clocks in the browser. `Date.now()` tells the time of day; `performance.now()` measures how long something took, and never goes backwards. Servers have the same two (Ref: DDIA: chapter 8 page 288-289):

|  | Time-of-day clock | Monotonic clock |
| --- | --- | --- |
| Gives | The date and time, such as milliseconds since 1970 | A number with no meaning except the difference between two readings |
| Can jump | Yes, backwards too, when NTP, the network time protocol, corrects it | No: it only moves forward |
| Use it for | Telling the time | Timeouts and durations |
| In Go | The wall reading of `time.Now()` | The monotonic reading `time.Now()` carries too, which `Sub`, `Since` and comparisons use |

Clocks drift, because the quartz crystal in each machine runs a little fast or slow. Google assumes up to 200 parts per million for its servers, which is 0.2 ms in every second: about 6 ms of drift between syncs 30 seconds apart, or 17 seconds in a day without one (Ref: DDIA: chapter 8 page 289). NTP corrects it: the machine asks a time server for the time, and adds half the round trip for the answer's journey. If the answer really took longer than the question, the clock ends up wrong, by up to that half. And a misconfigured server or a firewall that blocks NTP can leave a clock wrong for a long time (Ref: DDIA: chapter 8 page 289-291). Even correct clocks have odd moments. A leap second makes one minute 61 seconds long, to keep clocks in step with the Earth's rotation, and it has crashed code that assumed 60.

The danger is code that quietly trusts time-of-day clocks across machines. Last write wins, used by Cassandra, keeps the write with the latest timestamp. If one node's clock runs 3 ms ahead, its writes win against writes another node made up to 3 ms later, and those later writes vanish without an error (Ref: DDIA: chapter 8 page 291-292).

In the picture, nodes A and B write the same key, and only A's clock is wrong. Drag **B writes this much later** past A's error: only then is the store sure to keep the write that really came last.

![A clock that runs fast can beat a write made later](../images/ch22-fast-clock.png)

*[Click here to play with this interaction](../assets/ch22-fast-clock/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#32828716-2a64).*

A clock reading is really a range, plus or minus its uncertainty: not 10:00:00.010, but somewhere between 10:00:00.003 and 10:00:00.017. If two events' ranges overlap, the clocks can't say which came first. Spanner, Google's distributed SQL database, gets that range from an API called TrueTime. Before it lets anyone see a write, it waits until the write's timestamp is surely in the past, on every clock, which Chapter 24 covers (Ref: DDIA: chapter 8 page 293-295).

Unique IDs show the problem in miniature. An ID from the time alone repeats when two nodes read the same millisecond, or when NTP steps a clock back. Twitter's Snowflake adds a node number and a per-node counter to the time, so IDs are unique and roughly in time order, but two IDs from different nodes still can't tell you which event happened first (Ref: DDIA: chapter 8 page 295). Ordering across nodes needs logical clocks, which count events instead of seconds: Chapter 23.

## Process pauses

A node can stop without knowing. Garbage collection can halt every thread, sometimes for seconds, in languages such as Java. (Go's collector does most of its work while the program runs.) A virtual machine can be suspended and moved to another host. A laptop lid closes; a program touches memory that the operating system had moved out to disk, and waits while it's read back (Ref: DDIA: chapter 8 page 295-299). When the node resumes, its code goes on from the next line, unaware that the rest of the system decided it was dead.

That breaks leases. A lease is a lock with an expiry: a node gets the right to do something, such as being the leader, for 10 seconds, and must renew it before then. Suppose a node checks that its lease has 5 seconds left, then pauses for 15 seconds before its next line writes. By then another node holds the lease, and both write (Ref: DDIA: chapter 8 page 295-297). Checking the lease just before writing doesn't help: the pause can come between the check and the write.

## Truth is defined by the majority

A node can't trust its own view. A node that was paused, or cut off, may believe it's still the leader, while the others have elected someone else. So decisions are made by a quorum, a majority of nodes: if most nodes declare a node dead, it's dead, even if it feels fine (Ref: DDIA: chapter 8 page 300-301). A majority works because two majorities always share a node: of five nodes, any two groups of three have at least one in common. That node votes only once, so two groups can't decide opposite things.

The node that was declared dead still has to be stopped from doing harm. A lock service hands out a fencing token with every lease: a number that grows each time the lock is granted. Each write to the protected storage carries the writer's token, and the storage rejects any token lower than one it has already seen (Ref: DDIA: chapter 8 page 301-304). The storage learns a new token only when it's used, so an old write that arrives before the new holder's first one still gets in. A holder that reads before it writes should send its token with the read too:

![The storage refuses a write with an older token](../images/ch22-fencing.png)

The storage does the checking, because only it sees every write. In Postgres that's one more column: `UPDATE files SET body = 'new', token = 34 WHERE id = 'f1' AND token <= 34` changes no row once a higher token has written. It's Chapter 21's compare-and-set, with the lock's token in place of a version. The lease Chapter 8 described for its cache stampede, `SET lock:note:<id> 1 NX EX 5` in Redis (`NX`: only if the key doesn't exist; `EX 5`: it expires after 5 seconds), has no fencing token, and a holder that pauses past its 5 seconds can still store a stale copy of a note. The harm is bounded: the stale copy lasts until its TTL ends, and the database stays right. Chapter 8's Hard problem 1 fixed that case with a version number checked before storing, which is a fencing token by another name. A lock that guards a payment or a file needs fencing. Hard problem 1 builds leases with fencing tokens, and Chapter 23 builds a lock service on consensus, the way nodes agree on one value even when some of them fail, as Chapters 8, 13 and 14 promised.

All of this assumes nodes are honest: slow, paused or wrong, but not lying. A node that sends false messages, on purpose or because its memory is corrupted, is a Byzantine fault, named after a 1982 paper about generals who must agree on a plan while some of them are traitors. Protocols that tolerate it exist, for aerospace and blockchains. Most need more than two-thirds of the nodes to behave, so surviving one liar takes four nodes, where surviving one crash takes three. Inside one company's data center that's rarely worth it (Ref: DDIA: chapter 8 page 304-306).

To reason about any of this, an algorithm states its system model: what it assumes can go wrong (Ref: DDIA: chapter 8 page 306-310). For timing there are three. In a synchronous model, every delay has a known limit, so silence past it proves that a node is dead. In a partially synchronous one, delays usually keep to a limit and sometimes break it, so a timeout is a good guess and never proof. In an asynchronous one there's no limit and no clock, so an algorithm can't use timeouts at all.

For nodes there are three more: they crash and never return, they crash and return with their disk but not their memory, or they're Byzantine. Most real systems assume partial synchrony and crash-recovery. That's why the algorithms in Chapter 23 use timeouts only to decide when to try something, and write a promise to disk before they make it. An algorithm then promises safety, that nothing bad ever happens, such as two leaders at once, and liveness, that something good eventually happens, such as a reply. Safety must hold even when the model's worst case happens; liveness may wait until the network recovers. In this chapter's lab, that no ID ever repeats is safety, and that every request gets an ID is liveness. The word has nothing to do with Chapter 5's liveness check.

## Gossip, under faults

Maelstrom, the tool behind Fly.io's Gossip Glomers, runs your nodes as processes and sends their messages through a simulated network that it can delay and cut. Its checkers then test safety and liveness from the outside. The lab's main challenge is broadcast. Maelstrom's clients send numbers, each to one node of their choice, and ask any node which numbers it knows; in the end, every node must know them all. Chapter 19's Hard problem 3 solved it by flooding, and this lab's starter is that solution: each node passes each new value once to its neighbors, the nodes next to it in a layout Maelstrom suggests. That's a simple gossip protocol, in which nodes spread information by passing it on (Ref: DDIA: chapter 6 page 216). Under a partition, a flood loses values for good, because each message was sent once. The fix is the same as in Chapter 9's queue: keep each value until the neighbor acknowledges it, send it again after a timeout, and make receiving it twice harmless. That's at-least-once delivery made safe by idempotence.

Efficiency is a second trade. Every message costs, and so does every hop. The picture opens at the end. Press **Play** to watch a value spread over the **Grid**, then over the **Star**, where one node, the hub, is joined to all the others, its leaves. **Start in the middle** begins at the grid's center or at the hub. **Back** and **Next hop** go one hop at a time.

![Corner to corner on the grid takes 8 hops; through a hub, 2](../images/ch22-grid-star.png)

*[Click here to play with this interaction](../assets/ch22-grid-star/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#32828716-2a64).*

The grid survives a broken link, because values have other ways around, but it pays with copies: 32 of its 56 messages bring a value the node already has. A star needs two hops at most, and its hub has to handle every value. A tree sits between them: each node talks only to its parent and its children. With four children each, 25 nodes are at most 5 hops apart, and no node has more than five neighbors, where the hub has 24. But one broken link cuts off a whole branch.

Batching is a separate choice. Sending each neighbor one message every 100 ms, with all the new values in it, needs few messages but adds up to 100 ms of waiting at each hop. It's also why nodes don't simply send to everyone, in one hop. Here each node gets about two broadcasts a second, so its own batches would rarely hold more than one value, while a hub's batches carry everybody's. In the lab, 25 nodes run with 100 ms of network delay. An operation is a broadcast or a read, about half each. A value's latency, as Maelstrom measures it, runs from the broadcast's acknowledgment to the start of the last read that still missed the value. Reads are few, so it comes out under the time the value took to reach every node. Say a broadcast is acknowledged at 0 ms, and the last node gets the value at 500 ms. If the last read that missed it began at 430 ms, its latency is 430 ms. Here are four designs:

| Design | Messages between nodes per operation | Median latency | Maximum latency |
| --- | --- | --- | --- |
| The starter: each value sent once, over Maelstrom's grid | 26.8 | 457 ms | 795 ms |
| The grid, with values batched every 100 ms | 15.5 | 658 ms | 1.1 s |
| A star, each value sent at once | 24.3 | 179 ms | 204 ms |
| A star, with values batched every 100 ms | 5.6 | 253 ms | 399 ms |

Each row is one run on a 4-core sandbox, so read the numbers as approximate. The grid's 5 by 5 layout needs up to 8 hops from corner to corner, so batching there saves messages but makes the slowest values late. The star needs 2 hops, so it's fast either way. Sent at once, a broadcast costs about 48 messages: the 24 in the picture, and a reply to each, which tells the sender it can stop resending. Reads send nothing between nodes, and they're half the operations, so that's about 24 per operation. Challenge 3e, in the lab, allows fewer than 20. Batching cuts the count by more than three-quarters, for about 75 ms more of median latency. The starter's row leaves out replies because its messages get none, which is also why it can't tell what was lost. A star has a cost the table doesn't show: its hub is a single point that every value passes through, and a partition around it stops everything until it heals.

## Read alongside

**Core, this week:**

- **DDIA** chapter 8, sections "Faults and Partial Failures", page 274-277, "Unreliable Networks", page 277-287, and "Unreliable Clocks", page 287-299.
- **Jordan has no life** (YouTube), from the channel's older series: [EP10: Unreliable clocks](https://www.youtube.com/watch?v=ax39W2blN00) and [EP11: Fencing Tokens](https://www.youtube.com/watch?v=1At8wV8fwp8).
- **AlgoMaster** Computer Networks: [Failure Modes: Timeouts, Partial Failures, Partitions](https://algomaster.io/learn/computer-networks/failure-modes-and-partitions) and [The Eight Fallacies of Distributed Computing](https://algomaster.io/learn/computer-networks/fallacies-of-distributed-computing). System Design: [Clock Synchronization Problem](https://algomaster.io/learn/system-design/clock-synchronization). System Design Interviews: [Generating Unique IDs](https://algomaster.io/learn/system-design-interviews/generating-unique-ids).
- **Free:** Fly.io's Gossip Glomers challenges [2](https://fly.io/dist-sys/2/), [3c](https://fly.io/dist-sys/3c/), [3d](https://fly.io/dist-sys/3d/) and [3e](https://fly.io/dist-sys/3e/). Martin Kleppmann's [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html), on fencing tokens.

**Go deeper:**

- **DDIA** chapter 8, section "Knowledge, Truth, and Lies", page 300-310.
- **Jordan has no life**: [EP18: Gossip Protocol](https://www.youtube.com/watch?v=8dz0riI13j8).
- **AlgoMaster** System Design: [Handling Failures in Distributed Systems](https://algomaster.io/learn/system-design/handling-failures-in-distributed-systems), [Split Brain Problem](https://algomaster.io/learn/system-design/split-brain-problem), [Gossip Protocol](https://algomaster.io/learn/system-design/gossip-protocol) and [Lamport Timestamps](https://algomaster.io/learn/system-design/lamport-timestamps), which Hard problem 4 uses. System Design Interviews: [Design Distributed Locking Service](https://algomaster.io/learn/system-design-interviews/design-locking-service) and [Distributed Systems Deep Dive](https://algomaster.io/learn/system-design-interviews/distributed-systems). API Design: [Partial Failures](https://algomaster.io/learn/api-design/partial-failures). Microservices: [Failure Modes in Distributed Systems](https://algomaster.io/learn/microservices/failure-modes). Computer Networks: the distributed systems [Interview Questions](https://algomaster.io/learn/computer-networks/distributed-systems-networking-interview-questions). Newsletter: [How to Generate Unique IDs in Distributed Systems](https://blog.algomaster.io/p/unique-ids-in-distributed-systems), [HeartBeats: How Distributed Systems Stay Alive](https://blog.algomaster.io/p/heartbeats-in-distributed-systems) and [How to Handle Failures in Distributed Systems](https://blog.algomaster.io/p/handling-failures-in-distributed-systems).
- **Free:** Kingsbury and Bailis, [The network is reliable](https://aphyr.com/posts/288-the-network-is-reliable), a survey of real partitions. Go's [time package](https://pkg.go.dev/time#hdr-Monotonic_Clocks), on monotonic clocks. Snowflake's [original README](https://github.com/twitter-archive/snowflake/tree/snowflake-2010), with its 41 bits of time, 10 of machine and 12 of sequence. Cloudflare's [How and why the leap second affected Cloudflare DNS](https://blog.cloudflare.com/how-and-why-the-leap-second-affected-cloudflare-dns/). Maelstrom's [documentation](https://github.com/jepsen-io/maelstrom/tree/main/doc).

## Lab

This lab stands alone, in Go, and its tests run Maelstrom, which needs Java 21 from Start here's Lab setup, and Graphviz and gnuplot, which draw its diagrams and charts. If `java -version` can't find Java, add Homebrew's `openjdk@21` to your PATH:

```bash
echo 'export PATH="$(brew --prefix openjdk@21)/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
java -version
```

Then download Maelstrom into the lab's folder, from the repo root:

```bash
cd labs/ch22-faults
curl -LO https://github.com/jepsen-io/maelstrom/releases/download/v0.2.4/maelstrom.tar.bz2
tar xjf maelstrom.tar.bz2
go test ./...
```

The archive unpacks into `maelstrom/`. Git ignores both, and `runs/`, where each test keeps its run. To keep Maelstrom elsewhere, set `MAELSTROM` to its `maelstrom` program. The folder is a Go module, `faults`, with Maelstrom's Go library:

- `cmd/unique-ids` and `cmd/broadcast`, which start one node each, complete
- `ids.go`, which isn't written yet, and `broadcast.go`, which floods values once, as Chapter 19's Hard problem 3 did: the starters
- `ids_test.go` and `broadcast_test.go`, 2 tests that run your nodes inside the test program, and `maelstrom_test.go`, 4 tests that build your nodes and run Maelstrom exactly as Fly.io's challenges do
- `helpers_test.go` and `edn_test.go`, which run Maelstrom and read its results

A Maelstrom node is an ordinary program. It reads messages from standard input, one JSON object a line, and writes its own to standard output, and Maelstrom plays the network in between. Each message has a `src`, a `dest` and a `body`, whose `type` names it. The first one a node gets is `init`, with its own name and every other node's. The [Go library](https://pkg.go.dev/github.com/jepsen-io/maelstrom/demo/go) does the reading and writing, so your code is mostly handlers, as in Express:

| Call | What it does |
| --- | --- |
| `n.Handle("read", f)` | Runs `f` for each message of that type, each in a goroutine of its own |
| `n.Reply(msg, body)` | Answers a message |
| `n.Send("n2", body)` | Sends a message and expects no answer |
| `n.RPC("n2", body, f)` | Sends a message, and runs `f` when its answer arrives. If the answer is lost, `f` never runs |
| `n.ID()` and `n.NodeIDs()` | This node's name, and every node's |

To print something while you debug, write to stderr, with `fmt.Fprintln(os.Stderr, "got here")`. `fmt.Println` writes to standard output, where Maelstrom expects only messages, and the two tests that run without Maelstrom silence `log.Println`.

All 6 tests fail. Each Maelstrom run takes about 40 seconds: 20 or 30 of operations, 10 more in the broadcast runs while Maelstrom waits for the network to heal before its final reads, and a few to start Java and check the results. The whole suite takes about 2 minutes, so run one test at a time with `-run`. When a test fails, it names its run's folder under `runs/`: `maelstrom.log` has Maelstrom's output, `store/latest/results.edn` its verdict (EDN is the JSON of Clojure, the language Maelstrom is written in; `:valid?` is a key, like `"valid"`), and `store/latest/node-logs/` what each of your nodes printed to stderr. To see a run in your browser, at http://localhost:8080, with a diagram of its messages, start Maelstrom's server from that run's folder: `cd runs/TestBroadcastPartitions && ../../maelstrom/maelstrom serve`.

### Step 1: unique IDs

Write `UniqueIDs` in `ids.go`. This is the starter:

```go
// UniqueIDs makes n answer generate requests with an ID that no node, n or another, ever gives out
// again. It must answer even when n can't reach any other node, so it can't ask them.
//
// TODO: reply {"type": "generate_ok", "id": <a string>} to each generate request. Maelstrom gives every
// node a unique name, n.ID(), such as "n2". Several handlers run at once, in goroutines, so whatever
// state you keep needs a mutex or an atomic. The lesson explains why a timestamp alone isn't enough.
// (A number is allowed too, but Maelstrom's Go library sends numbers as float64, JavaScript's number,
// so one above 2^53 loses its last digits.)
func UniqueIDs(n *maelstrom.Node) {
	n.Handle("generate", func(msg maelstrom.Message) error {
		return maelstrom.NewRPCError(maelstrom.NotSupported, "generate is not written yet")
	})
}
```

Start with `go test -race -run TestUniqueIDsInProcess ./...`. It runs three nodes inside the test, without Maelstrom, and feeds each of them 4,000 generate requests from two clients, which its handlers answer at the same time. Meanwhile the test's clock stands still, so an ID that leans on the time repeats on every run, and the race detector watches your handlers. Then `TestUniqueIDs` runs three nodes for 30 seconds, at 1,000 requests a second, while Maelstrom cuts the network between them, and every request must succeed with an ID nobody else got. Run `go test -run TestUniqueIDs ./...`.

### Step 2: broadcast through partitions

Change `broadcast.go` so a value lost in a partition is sent again. The starter's comment suggests a `time.Ticker`, which is Go's `setInterval`: a channel that receives a value every so often, read in a loop by a goroutine of its own. Start with `go test -race -run TestBroadcastInProcess ./...`, which runs five nodes inside the test, on a network that loses every fifth message and delivers the others twice. Every value must still reach every node, and be kept once. It takes a few seconds, or 30 when a value is lost for good. Then `TestBroadcastPartitions` runs five nodes for 20 seconds while Maelstrom cuts and heals the network, then checks that every value broadcast reached every node, and that no read returned a value twice: keep a set of the values you've seen. Run `go test -run TestBroadcastPartitions ./...`.

### Step 3: efficient broadcast

`TestBroadcastEfficient` is challenge 3d and `TestBroadcastFewerMessages` is 3e. They share one run of 25 nodes, at 100 operations a second, with every message delayed 100 ms. Both limit the messages between nodes per operation and each value's latency, measured as the lesson explains, which Maelstrom calls its stable latency:

| Challenge | Messages per operation | Median latency | Maximum latency |
| --- | --- | --- | --- |
| 3d | Under 30 | Under 400 ms | Under 600 ms |
| 3e | Under 20 | Under 1 s | Under 2 s |

One version of your program can pass both. Run `go test -run 'TestBroadcastEfficient|TestBroadcastFewerMessages' -v ./...`, which prints your numbers. Then run your node through the partition test again: efficiency mustn't cost correctness.

### Step 4: everything

```bash
go vet ./...
go test ./...
```

All 6 tests pass. Go's race detector watches only code inside the test program. The two in-process tests run your nodes there, but Maelstrom runs them as separate programs, where it can't see. Building a node with `go build -race` and running it under Maelstrom rarely helps either, because the library logs every message under one lock, which hides most races. The detector reports two accesses only if nothing puts them in order, and two goroutines that took the same lock in between count as ordered. So keep every piece of shared state behind a mutex, and run the in-process tests with `-race` again after each change.

<details><summary>Hint 1: an ID nobody else can make</summary>

Every node has a unique name, `n.ID()`, and handlers run concurrently, so a counter needs `sync/atomic` or a mutex. The name plus the node's own counter is unique without asking anyone, and nothing in it depends on a clock. It stays unique only while the node keeps its counter: a node that restarted would count from 0 again. Maelstrom never restarts nodes in this challenge; a real generator stores its counter, or adds how many times the node has started.

</details>

<details><summary>Hint 2: fewer messages, fewer hops</summary>

A topology is who talks to whom. At the start, Maelstrom sends each node a `topology` message that suggests its neighbors, and you don't have to use that grid: answer the message and ignore what it says. `n.NodeIDs()` lists every node, in the same order on each node, so every node can pick the same hub. In a star, every value reaches every node in at most two hops: from a leaf to the hub, and from the hub to the other leaves. Then, instead of one message per value, send each neighbor one message every 100 ms with every value it hasn't acknowledged yet. Count what a broadcast costs: a message and its reply are two.

</details>

<details><summary>Hint 3: don't resend too soon</summary>

With 100 ms each way, an acknowledgment takes at least 200 ms to come back. A node that resends every value it hasn't heard back about, every 100 ms, sends most values twice. Record when you last sent each value to each neighbor, and resend only after a second or so.

</details>

## Break it

1. **IDs from the clock.** In `UniqueIDs`, make the ID `time.Now().UnixMilli()`. `TestUniqueIDsInProcess` fails at once, because its clock stands still. `TestUniqueIDs` fails with `5482 IDs were handed out more than once, such as [1797488435875 1797488436733 ...]`; your numbers will differ. At 1,000 requests a second across three nodes, about one request lands in each millisecond on average, so two often land in the same one.
2. **Send once.** In your broadcast, forget a value as soon as you've sent it, instead of when the neighbor acknowledges it. `TestBroadcastInProcess` fails after 30 seconds, because its network loses messages all the time. `TestBroadcastPartitions` fails with `6 values never reached every node, such as [0 14 16 19 22 ...]`; it was 6 in one run here and 86 in another, depending on when Maelstrom cut the network.
3. **Batch over the grid.** Keep your batching, but use the grid Maelstrom suggests in `topology`, instead of your own. `TestBroadcastEfficient` fails with `median latency 658ms, want under 400ms; maximum latency 1.1s, want under 600ms`, while its 15.5 messages per operation pass 3e's budget: on a grid, values need many hops, and each hop waits for a batch.
4. **Send each value at once.** On your star, send every new value to each neighbor as soon as it arrives, instead of batching. `TestBroadcastEfficient` passes, but `TestBroadcastFewerMessages` fails with `24.3 messages between nodes per operation, want under 20`: 3d's budget allows it, and 3e's needs batching.

## Check

**1. A request to another node times out. List what could have happened, and explain why the sender can't tell which.**

<details><summary>Answer</summary>

The request was lost, is still queued, or reached a node that crashed or paused; or the work was done and the reply was lost or is late. The sender sees the same thing in every case: no reply. Only a reply carries information, and its absence is consistent with every story. That's why retries must be safe to repeat: the first attempt may have worked.

</details>

**2. Why should a timeout be measured with the monotonic clock, and what does Go do about it?**

<details><summary>Answer</summary>

The time-of-day clock can jump, forwards or backwards, when NTP corrects it, so a duration measured with it can come out negative or far too long, and a timeout can fire early or never. The monotonic clock only moves forward. Go's `time.Now()` carries both readings, and `Sub`, `Since` and comparisons use the monotonic one, so `time.Since(start)` is safe; a time built from a Unix timestamp has no monotonic reading.

</details>

**3. Two nodes write the same key with last write wins, and node A's clock runs 3 ms ahead of node B's. How can a write be lost even though it really came later?**

<details><summary>Answer</summary>

A writes at its 10.000, which is really 9.997. One millisecond later, B writes at its 9.998. B's write came later, but its timestamp is lower, so every replica keeps A's value and silently drops B's. Nothing reports an error. Timestamps from different clocks can't order events closer together than the clocks' disagreement.

</details>

**4. A worker holds a lease and checks it has 5 seconds left before each write. Why can it still write after the lease expired, and how do fencing tokens stop the damage?**

<details><summary>Answer</summary>

It can pause, for garbage collection or a suspended VM, between the check and the write, for longer than 5 seconds. When it resumes, it writes, unaware. With fencing tokens, each lease grant has a higher number, and the storage rejects a write whose token is lower than the highest it has seen. Once the new lease holder has used its higher token, the old worker's write is refused, however long the pause. Until then the storage has seen nothing higher, so a careful holder sends its token with its first read too.

</details>

**5. Your broadcast uses a star. Maelstrom cuts the hub off from every other node for 10 seconds. Is your node still correct?**

<details><summary>Answer</summary>

It's safe: no value is lost or invented, because each leaf keeps every value the hub hasn't acknowledged, and sends it again. It isn't live during the cut: values broadcast at one leaf don't reach the others until the network heals. That's the trade the star makes for its few hops. Spreading through more neighbors would keep values moving around the cut, at the cost of more messages.

</details>

## Hard problems

**1. Leases with fencing tokens.** In Go, build a lock service that grants a lease for 10 seconds with a fencing token that grows by one with each grant, and a store that rejects writes with a token lower than the highest it has seen. Use a fake clock, a struct the test moves forward, instead of `time.Now()`. Done when a test shows a client that pauses for 15 seconds while holding the lease having its late write rejected, after a second client got the lease and wrote with its higher token, and the same late write accepted by a store that doesn't check tokens.

**2. Snowflake IDs under a clock that steps back.** Build 64-bit IDs from 41 bits of milliseconds, 10 bits of node number and a 12-bit counter per millisecond, with the clock as a function the test controls. Done when IDs stay unique and increasing on each node while the test steps the clock back by 50 ms, and while it asks for 10,000 IDs within one millisecond, moving the clock forward when your generator waits for it. Your write-up says what your generator does in each case: wait, refuse, or borrow from the future, which means using a millisecond before it has come.

<details><summary>Answer</summary>

Keep the last timestamp used, and never go below it: if the clock reads less, use the last one. When the 12-bit counter runs out within one millisecond, either wait until the clock passes it, which stalls, or move to the next millisecond early, which makes the IDs run ahead of real time for a while. Twitter's Snowflake waited for the next millisecond when the counter ran out (`tilNextMillis` in its code), and, as its README says, refused to make IDs while the clock was behind the last one it used. Each choice keeps IDs unique, and none makes IDs from different nodes reflect which event came first.

</details>

**3. A failure detector that adapts.** Build a phi accrual failure detector in Go: it records the gaps between a node's heartbeats, and turns the time since the last one into a suspicion level, phi. Take the chance that a live node would keep you waiting even longer than this, and phi is the number of zeros in it: `phi = -log10(chance)`. So phi 1 is a 10% chance that you're suspecting a live node, 2 is 1%, and 8 is one in a hundred million. For the chance, model the gaps as a normal distribution, from their mean and their standard deviation, which says how far they usually stray from the mean. Suspect a node when phi passes 8. Akka's [Phi Accrual Failure Detector](https://doc.akka.io/libraries/akka-core/current/typed/failure-detector.html) page draws the curve. Done when, with heartbeats every 100 ms and random delays of up to 50 ms, it never suspects a live node over 10 minutes of simulated time, and it suspects a stopped one within 500 ms.

**4. Last write wins, broken and fixed.** Simulate two replicas of a register, a single value that clients read and overwrite, in Go. Each stamps writes with its own clock, one of them 50 ms fast. A client reads the value, then writes a new one to the other replica, sending along the timestamp it read. Done when a test shows that later write lost with time-of-day timestamps, and never lost with Lamport timestamps: a counter that each node increases past the largest it has seen, including the one the client sent, which Chapter 23 explains.

**5. Design drill: a lock for a cron job.** A job must run once a minute, on one of three servers, never on two at once. Design it with leases and fencing tokens, and decide what the job's side effects must check. Done when your design answers what happens when the lock holder pauses, when the lock service is unreachable, and when the lock service itself fails over, and you've compared it with AlgoMaster's [Design Distributed Locking Service](https://algomaster.io/learn/system-design-interviews/design-locking-service) and Kleppmann's post on fencing. Chapter 23 returns to it with consensus.

<details><summary>Answer</summary>

Each server asks a lock service for a lease on the job, a little longer than one run takes, with a fencing token that grows with every grant, and runs the job only while it holds the lease. The job's writes carry the token and the minute, and the store refuses a token lower than the highest it has seen, and a second result for a minute it already has. If the holder pauses past its lease, another server gets the lease with a higher token, and the paused holder's late writes are refused. If the lock service is unreachable, no server runs the job: a missed minute is safer than two runs, so the next run catches up. If the lock service fails over to a copy that forgot its leases, it could grant a second lease, or reuse a token: it needs its own state replicated by consensus, which Chapter 23 builds.

</details>

## Write-up

In `notes/ch22.md`, draw the fencing token diagram from memory, with your own numbers. List the six things a missing reply can mean. Then put in your lab's numbers for 3d and 3e, explain the topology and batching you chose, and say what your node does during a partition: what stays safe, and what waits.

## At work

For a service your team owns that calls other services:

1. Find its timeouts: how each was chosen, and what the code does when one fires, retry or fail.
2. Find a place where it uses time-of-day timestamps to order events or resolve conflicts across machines, and decide whether clock skew, the difference between two machines' clocks, could reorder them.
3. Find a lock, lease or leader election, and whether anything checks a fencing token or its equivalent before acting.
4. Ask its on-call engineers about the last incident caused by a network partition or a long pause, and what changed afterward.

Log what you found in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a security gap, report it through your team's usual channel, never in this public repo.
