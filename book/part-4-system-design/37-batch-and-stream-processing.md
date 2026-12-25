# 37 · Batch and stream processing: MapReduce, windows and watermarks

A batch job reads all of a bounded input and computes the answer once; a stream processor reads an endless input as it arrives, and has to decide when an answer is ready. Over three weeks you'll build both in Go, a MapReduce that survives dead workers and a stream processor with event-time windows, watermarks and checkpoints, then run the same jobs in Spark and Flink and compare the answers.

## You already know both

Frontend code does both kinds of processing every day:

| On the frontend | In data processing |
| --- | --- |
| `items.map(f).reduce(g)` over an array you already have | A batch job: a bounded input, read in full, the answer computed once |
| A click listener, or a WebSocket's `onmessage` | A stream: events that keep coming, handled as they arrive |
| An analytics chart of "the last 5 minutes" | A window: the events whose time falls in a range |
| An offline app that sends queued actions, with their original times, when the network returns | Event time against processing time, and events that arrive late |
| Saving a draft to IndexedDB, then replaying unsent edits after a reload | A checkpoint, then replaying the log from the checkpoint's position |

## Batch: a bounded input, read in full

The shell already runs batch jobs. This pipeline counts words:

```bash
cat books/*.txt | tr -cs 'A-Za-z' '\n' | tr A-Z a-z | sort | uniq -c | sort -rn | head
```

Each tool reads its input, transforms it and writes it out, and each `|` hands one tool's output to the next (Ref: DDIA: chapter 10 page 391-397). The first `tr` turns every run of characters that aren't letters into one line break, which leaves one word per line. The second makes the words lowercase. `sort` brings equal words together, because `uniq -c` counts only equal lines that are next to each other. Then `sort -rn` puts the biggest counts first, and `head` keeps ten lines.

The input is *bounded*: it has an end, and all of it is there before the job starts. It never changes while the job runs, so running it twice gives the same answer, and a failed run is simply run again.

MapReduce, Google's framework from 2004, runs the same shape on thousands of machines (Ref: DDIA: chapter 10 page 399-403). The programmer writes two functions; the framework does the rest:

1. **Map.** Each map task reads one piece of the input and calls the map function on it, which emits key-value pairs: for word count, `("whale", "1")` for every word.
2. **Partition.** Each pair goes to the reduce task its key's hash picks, so every pair with the same key meets in one place. A map task writes one file per reduce task.
3. **Shuffle.** Each reduce task collects its file from every map task, and sorts the pairs by key.
4. **Reduce.** For each key, the reduce function turns all its values into one output: for word count, how many there are.

Below, three map tasks feed two reduce tasks, and each blue file is one map task's pairs for one reduce task. The *coordinator* hands the tasks to *workers*, which run them; the next section explains what it does when a worker dies.

![Each reduce task reads one file from every map task](../images/ch37-mapreduce.png)

The lab's word count over Chapter 35's twelve books shows where the work goes. 12.9 MB of text became 2.29 million pairs, 48.5 MB of intermediate files, which reduced to 422 KB of output: 38,275 distinct words. The shuffle moved almost four times the input's bytes: on a cluster that's network traffic, and usually the expensive part. MapReduce's *combiner* runs a combine function, often the reduce function itself, on each map task's own output before the shuffle, so a map task sends `("whale", "57")` once instead of `("whale", "1")` 57 times (Hard problem 1). The same shape builds Chapter 35's table of suggestions from a query log: map each logged query to each of its prefixes, and reduce each prefix to its ten most frequent queries.

## Faults: run the task again, not the job

On thousands of machines for an hour, something fails. At Google, a MapReduce task that ran for an hour had about a 5% chance of being stopped to make room for a higher-priority job, far more often than hardware failed (Ref: DDIA: chapter 10 page 417-418). Three ways to survive a dead worker:

**Restart the whole job.** Example: a massively parallel processing (MPP) database, such as Amazon Redshift, splits one query over many machines. Most such databases abort the whole query when one machine fails, and it has to run again (Ref: DDIA: chapter 10 page 417).

- Pros: simple, and fine for queries of seconds or minutes.
- Cons: a job of hours that loses a machine every hour never finishes.

**Run the lost task again,** MapReduce's way, and the lab's. The lab's coordinator *leases* each task: a worker that doesn't report it done within a timeout is presumed dead, and the task goes to another worker. Google's master pings its workers instead, and when one dies it runs even that worker's finished map tasks again, because their output lived on the dead machine's disk; the lab's workers share one folder, so a finished task's files survive.

- Example: worker 0 dies after writing map task 3's files but before reporting; 10 seconds later, worker 2 runs map task 3 again.
- Pros: a failure costs one task, not the job.
- Cons: the coordinator can't tell a dead worker from a slow one, so a task may run twice at once. That's safe only if the functions are deterministic, giving the same output for the same input every time, and each output appears whole or not at all.

**Recompute from lineage,** Spark's way. Spark keeps intermediate data in memory, and records how each piece was computed from its inputs, so a lost piece is recomputed from them (Ref: DDIA: chapter 10 page 422).

- Pros: less to write between steps. A chain of MapReduce jobs writes each job's whole output to a *distributed filesystem*, such as Chapter 24's GFS, which spreads files over many machines and keeps several copies of each piece. Spark passes data on in memory, or through local disk at a shuffle.
- Cons: a long chain of steps can mean a long recomputation. So long jobs still *checkpoint* now and then: they save an intermediate result to disk, and a recomputation starts from there.

Two details make re-running safe in the lab. A task's output is written to a temporary file and renamed into place, so a reader sees all of it or none: a rename within one filesystem is atomic. And the coordinator accepts the report of any attempt, since every attempt writes the same bytes, and ignores a report for a task already done. A slow worker that finishes after its task was handed out again simply writes the same file a second time.

A worker that's slow without being dead, a *straggler*, holds up the whole job, which ends with its last task. MapReduce starts a backup copy of each task still running near the end of the job, and takes whichever finishes first (Hard problem 2).

## Beyond MapReduce

MapReduce writes every intermediate result to disk, and a job of ten steps is ten jobs, each starting from files. Dataflow engines such as Spark and Flink treat the whole job as one graph of *operators*: steps such as reading, splitting, grouping and counting, each feeding the next. They pass data between operators in memory or through local disk rather than a distributed filesystem, and plan the work themselves (Ref: DDIA: chapter 10 page 419-423).

Here are three ways to write a batch job today. A *data warehouse* is a database for analytics that holds copies of other systems' data, usually in columns, as Chapter 17's BigQuery does. (Snowflake, in the table, is another, and has nothing to do with Chapter 29's IDs.)

|  | Hand-written MapReduce (the lab) | Spark | SQL in a warehouse (BigQuery, Snowflake) |
| --- | --- | --- | --- |
| Example | `WordCountMap` and `WordCountReduce` in Go | `words.groupBy("word").count()` | `SELECT word, COUNT(*) FROM words GROUP BY word` |
| Pros | You see every step: partitions, files, retries | Many steps in one plan, in memory; Python, Scala or SQL | No cluster to run; the planner picks the algorithm |
| Cons | Every step is code and files; joins are hard | A cluster to run and tune; startup costs seconds | Less control over how it runs; you pay for the data scanned or the compute used |

Spark ran the lab's word count and inverted index in 16 to 20 seconds each, against 0.3 to 2.2 seconds for the Go MapReduce, on 13 MB. Most of Spark's time, judging by the input's small size, was starting up. Spark is written in Scala, which runs on the Java virtual machine (JVM), as Java does, and each job starts one. On terabytes, those seconds no longer show. Spark spreads the work over many machines, plans all of a job's steps at once, and keeps data in memory between them. Both engines produced exactly the same 38,275 words and counts.

Joins are hard by hand because the two sides sit in different files. Say you want each user's country beside their clicks. You'd map both files to pairs keyed by user ID, so that the shuffle brings one user's clicks and country to the same reduce task, and match them there in your own code (Ref: DDIA: chapter 10 page 404-405). In Spark or SQL, a join is one line, and the planner chooses how to run it.

## Streams: input that never ends

A stream processor runs all the time, reading events as they arrive from a log such as Kafka (Chapter 26). Three common uses (Ref: DDIA: chapter 11 page 465-468):

- **Maintaining derived data,** as Chapter 35's search index did.
- **Complex event processing,** which looks for patterns, such as three failed sign-ins from one account in a minute.
- **Analytics over windows,** such as clicks per page per minute, which the lab builds.

|  | Batch | Stream |
| --- | --- | --- |
| Input | Bounded: a day's files | Unbounded: events that keep arriving |
| When the answer appears | When the job ends, minutes or hours later | Continually, seconds after the events |
| Correctness | Easy: every input is there | Hard: has every event for this minute arrived yet? |
| A failure | Run the task again | Restore state from a checkpoint and replay the log |

## Event time and processing time

Every event has two times. Its *event time* is when it happened, recorded by whatever produced it. Its *processing time* is when the stream processor sees it. They differ by network delays, retries and queues, and by much more for a phone that was offline for an hour (Ref: DDIA: chapter 11 page 469-471).

Counting by processing time is easy and wrong. If a consumer falls behind for a minute and catches up, a processing-time window sees a burst of events that happened over the minute before: a spike that never happened. Counting by event time gives the right answer, but raises a question a batch job never had: when have all of a window's events arrived?

A window can be cut four ways (Ref: DDIA: chapter 11 page 472):

- **Tumbling:** fixed length, no overlap. Example: 9:00 to 9:01, 9:01 to 9:02. The lab's.
- **Hopping:** fixed length, overlapping. Example: 5-minute windows that start every minute, for a smoothed rate. Flink calls these sliding windows (`HOP` in its SQL).
- **Sliding:** every event within some interval of each other. Example: "two payments from one card within 10 seconds".
- **Session:** a key's events until a gap of inactivity. Example: a user's visit ends after 30 minutes without a click.

In each row below, find the blue event and count the windows that hold it.

![Two kinds of window follow the clock, two follow the events](../images/ch37-window-kinds.png)

## Watermarks: when is a window done?

A *watermark* is the processor's claim that no more events older than some time t will arrive. When the watermark reaches a window's end, the window fires: its count is emitted. The lab's watermark trails the newest event time seen by `MaxDelay`: your guess at how late an event usually arrives. With a `MaxDelay` of 10 seconds, an event from 9:00:50 moves the watermark to 9:00:40.

The choice of delay is a trade-off between waiting and being right. With a delay of 10 seconds, the 9:00 window fires when the first event from 9:01:10 or later arrives, and an event for 9:00 that arrives after that misses it. A longer delay is more complete and later; a shorter one is fresher and misses more.

Only events move the watermark, and two things follow. One click from a phone whose clock is a year ahead moves it a year forward, and every click after that is dropped as late: check event times as they arrive, and set aside any from the future. And when a stream goes quiet, its last windows stay open until a newer event comes, however long that takes.

Late events still arrive. There are two things to do with one (Ref: DDIA: chapter 11 page 470):

- **Drop it, and count it.** Example: the lab's `Dropped`. Pros: each window is emitted once, and simple consumers can trust it. Cons: the counts are low by the dropped events, so alert if that number grows.
- **Publish a correction.** Example: the lab keeps each window open for `AllowedLateness` after the watermark reaches its end, and emits an update, with `Update` set, for each late event. Pros: the answer converges on the truth. Cons: consumers must accept updates, by upserting a window's count rather than appending it, and the processor holds every window's state for longer.

Here are ten clicks that arrive out of order, six of them from the 9:00 window. Each new latest click pulls the watermark along, the **Delay** behind it (the dotted lines). Raise the **Delay**: fewer clicks are dropped, and the answer comes later. Then lower it again and try **Correct for 30 s**.

![The watermark decides when the 9:00 count goes out, and which clicks come too late](../images/ch37-watermark-delay.png)

*[Click here to play with this interaction](../assets/ch37-watermark-delay/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4e8010c0-e49e).*

The window's state has to go eventually, or memory grows forever. The lab forgets a window once the watermark is `AllowedLateness` past its end; an event for it after that is dropped.

On the lab's stream of 100,000 clicks over almost three hours, with 2% of them 2 to 6 minutes late and 5% 5 to 59 seconds late, a 10-second delay and no allowed lateness dropped 3,724 events. Almost all of the clicks that were minutes late were dropped, but only about a third of those that were seconds late. A click from 9:00:05 that arrives 40 seconds late still finds its window open, because the watermark hasn't reached 9:01. A batch recompute, which waits for everything, counts all 100,000: the stream's counts plus its dropped events always add up to the batch's, which the tests check.

## Fault tolerance in a stream

A stream processor's state, the open windows' counts, lives in memory, and a crash loses it. Restarting from the beginning of the log is too slow when the log holds months. Three ways to recover:

- **Microbatching,** Spark's default: cut the stream into small batches, and treat each as a small batch job (Ref: DDIA: chapter 11 page 477). Pros: batch's simple recovery. Cons: each batch must be planned and scheduled, which puts a floor under the latency: about 100 ms in Spark 4.3's documentation, and about a second in the older DStream API that DDIA describes. That older API windowed by processing time unless you carried state between batches yourself. Spark's current streaming API, Structured Streaming, keeps event-time windows and watermarks across batches for you. Spark 4.1 added a real-time mode that keeps its tasks running and answers in milliseconds, for some kinds of query.
- **Checkpoints,** Flink's way and the lab's: now and then, save every operator's state together with the log offset it reflects. After a crash, restore the state and read the log again from that offset (Ref: DDIA: chapter 11 page 477-479). Pros: low latency, and the state is exactly as if nothing failed. Cons: the events between the checkpoint and the crash are processed twice.
- **Rebuild from a changelog.** Example: Kafka Streams, Kafka's library for stream processing inside your own service, writes every change to its state to a Kafka topic, and replays that topic after a crash (Ref: DDIA: chapter 11 page 479). The topic is *compacted*: Kafka keeps at least the newest value for each key and drops older ones, as Chapter 16's compaction does. Pros: operators on different machines never have to save their states for the same point in the stream. Cons: every state change is written twice, once to the state and once to the topic, and a large state takes long to replay.

Processing those events twice is harmless inside the engine: its state was restored from before them. It matters at the edge, where results leave for a *sink*: the place a processor writes its output, such as a table, a file or another topic. The lab's sink upserts each window's newest count, so a result emitted twice leaves the same row, and keeps each dropped event by its offset. That works because the Go processor's results are a function of the log's order: a replay emits the same results again. An appending sink would count twice.

The other way is to make the output and the offset commit together, so that after a crash either both are there or neither is (Ref: DDIA: chapter 11 page 477-478). Kafka can write a job's results and the offset it has read up to in one transaction. The results' readers must then ask for committed messages only, because by default they also get those of transactions that failed. Flink's sinks can use Chapter 23's two-phase commit: they prepare their output as part of a checkpoint, and commit it only once the whole checkpoint is complete.

The picture shows the end of a replay: the same ten clicks, a checkpoint after four of them, and a crash after seven. Switch the sink from **Append** to **Upsert by window**, and look at its rows. Then press **Back** to see how the replay got there.

![A replay sends 9:00 a second time: an upsert keeps one row, an append keeps two](../images/ch37-replay-sink.png)

*[Click here to play with this interaction](../assets/ch37-replay-sink/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4e8010c0-e49e).*

## Three engines, one stream

Week 3 sends the same clicks through Kafka to Flink, whose SQL job counts them in the same one-minute windows with the same 10-second watermark. On a stream with no late events, the Go processor, Flink and the batch recompute gave exactly the same 668 window counts: one for each of four pages in each of 167 minutes. On the stream with late events they disagreed. The batch dropped none, and the Go processor 3,724. Flink dropped 197 in one run, and 235 and 1,026 in two later ones.

Neither engine is wrong. A stream processor can never be sure it has received all of a window's events (Ref: DDIA: chapter 11 page 470), so each one decides when to stop waiting, by a rule of its own. The Go processor moves its watermark after every event. Flink moves it periodically, every 200 ms by default, and it read the backlog of almost three hours of clicks in seconds. So thousands of events went by between two watermarks, and many late ones arrived while their windows were still open. The two later runs shared a busy machine. Flink probably read more slowly there, so fewer clicks went by between two watermarks, and more of them came too late.

The only difference is when the watermark moves. Set to emit one every millisecond, Flink dropped 2,723. Set to emit one after every event, as the Go processor does, it dropped 3,724, and every count matched the Go processor's.

By default, then, Flink's answer depends on how fast it reads, and replaying the same log can give another answer. A crash brings a second problem. Flink restores its own state, but it can't take back a result that has already left it, so the replay would send that output again. That's why its exactly-once sinks hold output back until a checkpoint commits (Ref: DDIA: chapter 11 page 477-478). Only the batch recompute depends on the clicks alone. A processor that moves its watermark after every event, as the lab's does, depends on the log: the same log, in the same order, always gives the same counts. Sorted by time first, the same 100,000 clicks lose none.

Switch between **After every click (the lab)** and **After every five clicks**, and watch what happens to 9:00:40 and 9:00:30. The bars show the first of the three default runs.

![Same clicks, same delay: how often the watermark moves changes the count](../images/ch37-watermark-ticks.png)

*[Click here to play with this interaction](../assets/ch37-watermark-ticks/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#4e8010c0-e49e).*

That's why many systems run both a stream job and a batch job. The *lambda architecture* runs a fast stream job for fresh, approximate answers, and a batch job later that replaces them with exact ones. The *kappa architecture* runs only the stream, and recomputes by replaying the log through a new version of the job (Ref: DDIA: chapter 12 page 497-498). Lambda's pros: exact answers in the end, and fresh ones now. Its cons: the same logic written twice, for two systems, which drift apart. Kappa's pros: one codebase. Its cons: the log must be kept long enough to replay, a replay takes time, and, as above, it can give another answer unless the replay runs with enough allowed lateness, or in Flink's batch mode. That mode takes an input that ends, and closes the windows only once it has read all of it, so nothing is late.

## What the lab builds

`labs/ch37-dataflow/` is a Go module, `dataflow`, with two packages. In `mapreduce/`, `job.go` (the types, partitioning, atomic writes, reading the output, and a sequential run to check against) and `apps.go` (word count and the inverted index) are complete; you write the coordinator's `RequestTask` and `ReportDone` in `coordinator.go`, and the workers' `runMap` and `runReduce` in `worker.go`. In `stream/`, you write `Process` and `fire`; the types, checkpoints and the batch recompute are complete. `cmd/wordcount`, `cmd/clicks` and `cmd/compare` are complete, and so are the Spark jobs in `spark/`, the Flink SQL job in `flink/` and `compose.yaml`, which runs Spark, Kafka and Flink.

## Read alongside

**Core, this week:**

- **DDIA**, one part a week. Week 1: chapter 10, "MapReduce Job Execution", page 399-403, "Comparing Hadoop to Distributed Databases", page 414-418, on faults, and "Materialization of Intermediate State", page 419-423. Week 2: chapter 11, "Uses of Stream Processing", page 465-468, "Reasoning About Time", page 468-472, and "Fault Tolerance", page 476-479. Week 3: chapter 12, "Batch and Stream Processing", page 494-498.
- **AlgoMaster** System Design: [Batch vs Stream Processing](https://algomaster.io/learn/system-design/batch-vs-stream-processing), [MapReduce](https://algomaster.io/learn/system-design/mapreduce) and [Streaming Engines](https://algomaster.io/learn/system-design/streaming-engines). System Design Interviews: [Spark Deep Dive](https://algomaster.io/learn/system-design-interviews/spark) and [Flink for System Design Interviews](https://algomaster.io/learn/system-design-interviews/flink).
- **Jordan has no life** (YouTube): [WTF is MapReduce?? \[Batch Processing\]](https://www.youtube.com/watch?v=lHp7M078nHo), [You Should Be Using Spark, Not MapReduce](https://www.youtube.com/watch?v=ZYTZ4JwRZqE), [What's Stream Processing + When Do We Use It?](https://www.youtube.com/watch?v=7PjPhgCoT9c) and [Apache Flink - A Must-Have For Your Streams](https://www.youtube.com/watch?v=fYO5-6Owt0w).
- **Free:** Google's [MapReduce paper](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) (OSDI 2004), sections 3 and 4: execution, fault tolerance, backup tasks and the combiner. Flink's [Timely Stream Processing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/time/) and [Generating Watermarks](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/dev/datastream/event-time/generating_watermarks/).

**Go deeper:**

- **DDIA** chapter 10, "Reduce-Side Joins and Grouping", page 403-408, "Map-Side Joins", page 408-410, and "The Output of Batch Workflows", page 411-414; chapter 11, "Stream Joins", page 472-476.
- **AlgoMaster** System Design: [Lambda Architecture](https://algomaster.io/learn/system-design/lambda-architecture) and [Kappa Architecture](https://algomaster.io/learn/system-design/kappa-architecture). Kafka: [Exactly-Once Semantics](https://algomaster.io/learn/kafka/exactly-once-semantics) and [Aggregations, Windows, and Joins](https://algomaster.io/learn/kafka/aggregations-windows-and-joins). System Design Interviews: [Design Ad Click Aggregator](https://algomaster.io/learn/system-design-interviews/design-ad-click-aggregator).
- **Jordan has no life:** [WTF is Hadoop?](https://www.youtube.com/watch?v=ix88Zj0asjs), [The \*Right\* Way to do Batch Job Data Joins](https://www.youtube.com/watch?v=gqxbQTVgdkI), [Stop messing up your stream processing joins!](https://www.youtube.com/watch?v=oiPCC8G6ufg), [Kafka Replication - Can You Lose Messages??](https://www.youtube.com/watch?v=330elaZHWbE), [Kafka Transactions - \*Exactly\* Once Processing??](https://www.youtube.com/watch?v=nKLjz1INBMA) and [Design an Ad Click Aggregator](https://www.youtube.com/watch?v=6TroztUV3f8).
- **Free:** Google's [The Dataflow Model](https://research.google/pubs/the-dataflow-model-a-practical-approach-to-balancing-correctness-latency-and-cost-in-massive-scale-unbounded-out-of-order-data-processing/) (VLDB 2015), the paper behind watermarks, triggers (rules for when a window sends a result) and [Apache Beam](https://beam.apache.org/get-started/beam-overview/), which runs one program as a batch or a stream job on Flink, Spark or Google's Dataflow. The [RDD paper](https://www.usenix.org/system/files/conference/nsdi12/nsdi12-final138.pdf) (NSDI 2012), on Spark's lineage: a resilient distributed dataset (RDD) is its name for data split over many machines that it can recompute. [Lightweight Asynchronous Snapshots for Distributed Dataflows](https://arxiv.org/abs/1506.08603), on Flink's checkpoints. Flink's [Stateful Stream Processing](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/stateful-stream-processing/), [Windowing TVF](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/sql/reference/queries/window-tvf/), [Window Aggregation](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/sql/reference/queries/window-agg/) and [Kafka connector](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/table/kafka/) pages. Spark's [RDD Programming Guide](https://spark.apache.org/docs/4.3.0/rdd-programming-guide.html) and [Structured Streaming Programming Guide](https://spark.apache.org/docs/4.3.0/structured-streaming-programming-guide.html). MIT 6.5840's [Lab 1: MapReduce](https://pdos.csail.mit.edu/6.824/labs/lab-mr.html), another MapReduce in Go, with workers as processes and RPC: read it after yours, and compare.

## Lab

The lab is a standalone Go module in `labs/ch37-dataflow/`. Week 1 builds the MapReduce and runs it beside Spark; week 2 builds the stream processor; week 3 runs the same stream through Kafka and Flink. The MapReduce jobs read Chapter 35's books, so fetch them first if you haven't:

```bash
labs/ch35-search/corpus/fetch.sh
cd labs/ch37-dataflow
go test -race ./...
```

The starter has these files:

- `mapreduce/job.go` and `mapreduce/apps.go`: the types, `Partition`, atomic writes, `ReadOutput`, a sequential run to check against, word count and the inverted index; complete
- `mapreduce/coordinator.go`: `RequestTask` and `ReportDone`, which you write; the rest complete
- `mapreduce/worker.go`: `runMap` and `runReduce`, which you write; the worker loop and `Run`, complete
- `stream/stream.go`: `Process` and `fire`, which you write; the types, `Flush`, `Checkpoint`, `Restore` and `Batch`, complete
- `cmd/wordcount`, `cmd/clicks` and `cmd/compare`, `spark/`, `flink/` and `compose.yaml`: complete
- `mapreduce/mapreduce_test.go` (9 tests) and `stream/stream_test.go` (7 tests)

All 16 tests fail at the start. The MapReduce tests run the job on a small set of files in a temporary folder, and crash or stall workers with a test hook; the stream tests feed events by hand.

### Step 1: the coordinator

Write `RequestTask` and `ReportDone` in `mapreduce/coordinator.go`:

```go
// RequestTask returns the next task for a worker: an idle map task, or a map task whose attempt has
// run for the timeout or longer; once every map task is done, the same for reduce tasks; WaitTask
// when every task of the current phase is running; ExitTask once every reduce task is done. A job with
// no inputs has no map task to wait for, so its reduce tasks come first, and write empty files.
//
// TODO (Step 1): under c.mu, look for a map task to hand out, then, once every map task is done,
// for a reduce task. Mark the one you hand out running, with c.now() as its start, and count the
// attempt. Give a reduce task everything a map task has except the Input.
func (c *Coordinator) RequestTask(worker string) Task {
	return Task{Kind: ExitTask}
}
```

```go
// ReportDone records that a task finished. Any attempt's report counts: the functions are
// deterministic and outputs are written atomically, so every attempt's files are the same. A report
// for a task that is already done changes nothing.
//
// TODO (Step 1): under c.mu.
func (c *Coordinator) ReportDone(t Task) {
}
```

A task's state is `idle`, `running` or `done`. Hand out a task that is idle, or one that has been running for at least the timeout: that worker may be dead. Reduce tasks wait until every map task is done, since each reads a file from every map task. A job with no inputs has no map task to wait for, so its reduce tasks come first. A worker that finds nothing to do gets `WaitTask`, and asks again 5 ms later. Workers are goroutines that call the coordinator at the same time, so both methods hold `c.mu`. A missing lock rarely changes a result, so plain `go test` usually passes without one; the race detector finds it, which is why the lab runs `go test -race`. Unlock on every return too, or the next call waits forever; `defer c.mu.Unlock()` right after the lock does that. If a call never returns, the test ends the run and says so, after 10 seconds in this step and a minute in the others.

<details><summary>Hint 1: one loop for both phases</summary>

Write a helper, `pick(tasks []taskState, kind TaskKind) (Task, bool)`, that walks the slice and returns the first task to hand out, after marking it running with `c.now()` and adding one to its attempts. `RequestTask` calls it on the maps, then returns `WaitTask` unless every map is done, then calls it on the reduces.

</details>

<details><summary>Hint 2: what goes in the task</summary>

Fill in `Number`, `NMap` (the number of inputs), `NReduce`, `Attempt`, and for a map task its `Input`. A reduce task uses `NMap` to know how many files to read.

</details>

After this step, 2 tests pass: `TestCoordinatorHandsOutMapsThenReduces` and `TestCoordinatorReassignsAfterTimeout`.

### Step 2: map and reduce

Write `runMap` and `runReduce` in `mapreduce/worker.go`:

```go
// runMap reads the task's input, runs the map function, and writes one intermediate file per reduce
// task, mr-<m>-<r>: one JSON pair per line, each pair in the file its key's partition names. Each
// file is written atomically, so a crash leaves no half-written file under a final name. It returns
// every error, of the read or of any write: the worker reports the task done only when there is none.
//
// TODO (Step 2): use Partition, IntermediateName and writeAtomically. Call job.Map once, with t.Input
// and the file's whole contents.
func runMap(job Job, t Task) error {
	return errNotWritten
}
```

```go
// runReduce reads every map task's file for this reduce task, groups the values by key, runs the
// reduce function on each key in sorted order, and writes mr-out-<r> atomically: one line per key,
// the key, a space, then the value. It returns every error, as runMap does: a map task's file that's
// missing or can't be read is an error, not an empty file.
//
// TODO (Step 2): use readIntermediate, OutputName and writeAtomically.
func runReduce(job Job, t Task) error {
	return errNotWritten
}
```

A map task writes a file for every reduce task, even an empty one, so a reduce task can count on finding `NMap` files.

Return every error: an input that isn't there, a map task's file that's missing or can't be read, an output that can't be written. The worker reports a task done only when there's no error, so a hidden one becomes a wrong answer that looks finished. Two attempts at one task may also write at the same moment, so each needs a temporary file of its own. `writeAtomically` gives it one.

An output line is the key, a space, then the value, so the lab's keys can't hold spaces. Prefixes of Chapter 35's queries can. That job would put a tab there instead, in `runReduce` and in `ReadOutput`.

<details><summary>Hint 1: the map side</summary>

Read the input, call `job.Map(t.Input, contents)`, and put each pair in a bucket: `buckets[Partition(kv.Key, t.NReduce)]`. Then write each bucket with `writeAtomically` to `filepath.Join(job.Dir, IntermediateName(t.Number, r))`, encoding each pair with a `json.Encoder`, which writes one per line.

</details>

<details><summary>Hint 2: the reduce side</summary>

Read `IntermediateName(m, t.Number)` for every `m` below `t.NMap` with `readIntermediate`, and group the values in a `map[string][]string`. Sort the keys, and write one line per key, `fmt.Fprintf(w, "%s %s\n", key, job.Reduce(key, values))`, with `writeAtomically`.

</details>

After this step, the 9 MapReduce tests pass. `TestCrashedWorkersTasksRunAgain` stops one worker after it writes a map task's files and another after it writes a reduce task's, before either reports. It checks that those two tasks ran again. Then it makes each read and write of a task fail, and expects the error back. `TestRerunReplacesFiles` runs two attempts at one task at the same time, and checks that a reader always finds a whole file.

`TestStragglerFinishesLate` stalls one worker past the timeout and lets another redo its task. `Run` returns while the slow one is still stuck, because the job is done without it. Then the slow one wakes and writes its copy too.

### Step 3: run it on the books, and in Spark

Run both jobs on the twelve books:

```bash
go run ./cmd/wordcount -job wordcount -out out/go-wordcount
go run ./cmd/wordcount -job index -out out/go-index
```

The word count prints its top ten:

```text
wordcount: 12 books, 12 map tasks, 8 reduce tasks, 4 workers: 38275 keys in 2.06s
  the      122587
  and      84376
  to       64544
  of       61939
  a        44775
  i        40753
  in       37238
  that     34265
  he       31771
  it       29371
```

Look in `out/go-wordcount/`: the `mr-<m>-<r>` files are the shuffle, and `mr-out-<r>` the output. Run it with `-workers 1` and compare the time. On a 4-core machine, four workers took 1.4 to 2.2 seconds and one took 3.4 to 4.1.

Then run the same jobs in Spark, from the official image, and compare the answers. The first run downloads the image, about 1 GB:

```bash
docker compose run --rm spark /opt/spark/bin/spark-submit /jobs/wordcount.py /data /out/spark-wordcount
docker compose run --rm spark /opt/spark/bin/spark-submit /jobs/index.py /data /out/spark-index
go run ./cmd/compare out/go-wordcount out/spark-wordcount
go run ./cmd/compare out/go-index out/spark-index
```

Each comparison should end in `same answer`. Here is the Spark job, the same word count in four lines of dataflow:

```python
# Word count in Spark, the same job as the Go MapReduce's WordCountMap and WordCountReduce: lowercase
# runs of letters (\p{L}, as Go's unicode.IsLetter), counted. Run it with compose.yaml's spark service:
#   docker compose run --rm spark /opt/spark/bin/spark-submit /jobs/wordcount.py /data /out/spark-wordcount
import sys
from pyspark.sql import SparkSession, functions as F

books, out = sys.argv[1], sys.argv[2]
spark = SparkSession.builder.appName("wordcount").getOrCreate()
lines = spark.read.option("pathGlobFilter", "pg*.txt").text(books)
words = lines.select(F.explode(F.split(F.lower(F.col("value")), r"[^\p{L}]+")).alias("word")).where(F.col("word") != "")
counts = words.groupBy("word").count()
# One output line per word, "word count", like the Go job's output files.
counts.select(F.concat_ws(" ", "word", "count")).write.mode("overwrite").text(out)
print(f"{counts.count()} words")
spark.stop()
```

`lines` is a table with one row per line of text, in a column called `value`. `split` cuts each line into an array of words, and `explode` turns that array into one row per word. None of this runs when Python reaches it: each call only adds a step to Spark's plan. The work starts at `write`, and again at the last `count()`, because those ask for a result. `spark-submit`, in the commands above, is the script that starts a Spark program, and the *session* is the program's connection to Spark.

Spark took 16 to 20 seconds a job here, most of it, judging by the input's size, starting the JVM and the session. In your write-up, say how big the input would have to be before Spark wins, and why.

### Step 4: windows and watermarks

Week 2 starts on `Process` and `fire` in `stream/stream.go`:

```go
// Process handles one event: it counts it in its window (or drops it, or updates a fired window),
// moves the watermark, fires every window whose end the watermark has reached, in order of start
// then key, and forgets windows that are past their allowed lateness. Events must arrive in offset
// order; an event below the next offset was handled before a checkpoint, and is skipped. Every other
// event moves the next offset past it, whether it was counted, updated a window or was dropped.
//
// TODO (Step 4): count the event in its window, p.WindowOf(e), move MaxSeen and the watermark, and
// call fire.
// TODO (Step 5): drop an event too late for its window (count it, and send the sink a Late result
// with its own copy of the event), and update a window that has fired.
// TODO (Step 6): skip an event below p.st.Next, and move Next past every other one, whatever became
// of it: counted, an update or dropped.
func (p *Processor) Process(e Event) {
}
```

```go
// fire emits every unfired window whose end the watermark has reached, sorted by start then key,
// and drops the state of windows past their allowed lateness.
//
// TODO (Step 4): fire the windows. TODO (Step 5): forget the old ones.
func (p *Processor) fire() {
}
```

For now, count every event in its window. The state's maps are keyed by `windowKey(w)`, a string, and not by the window itself. In Go, two `time.Time` values for the same instant can differ under `==`, because each also carries a time zone, so one window could end up under two keys. Move `MaxSeen` and the watermark, which never goes back, then fire. A window `[start, start + Size)` fires when the watermark reaches its end. The tests use windows from 300 ms to 9 minutes, so take an event's window from `p.WindowOf(e)` and its length from `p.cfg.Size`.

<details><summary>Hint 1: the watermark</summary>

`MaxSeen` is the latest event time so far. The watermark is `MaxSeen.Add(-MaxDelay)`, but only if that's after the current watermark: an event that's late doesn't move it back.

</details>

<details><summary>Hint 2: firing in order</summary>

Collect every window that hasn't fired and whose end, `w.Start.Add(p.cfg.Size)`, isn't after the watermark. Sort them by start, then key, mark each fired and emit its count. Go's map order is random, so without the sort the tests see a different order on every run.

</details>

After this step, 11 tests pass.

### Step 5: late events, and bounded state

Now handle an event for a window that has already fired. If the window's end is `AllowedLateness` or more behind the watermark, drop the event: add one to `Dropped`, and send the sink a `Result` with `Late` set to a copy of the event. If not, count it and emit the new count as an update. The window's end decides, not the event's own time. An event from 9:00:05 that arrives when the watermark is at 9:00:35 is half a minute behind it, and still counts, because 9:00 hasn't ended. At the end of `fire`, forget every fired window whose end is `AllowedLateness` or more behind the watermark, from every map, so the state stays small however long the stream runs: nothing is kept for a dropped event but the total.

<details><summary>Hint 1: which watermark</summary>

Decide with the watermark as it was before this event. Compare the window's end with `p.st.Watermark.Add(-p.cfg.AllowedLateness)`: not after it means too late. A zero watermark means no event yet, so nothing is late.

</details>

<details><summary>Hint 2: a window you've already forgotten</summary>

An event for a window that fired and was forgotten finds no state, and it's too late by the rule above, so it's dropped. An event for a window that never had an event, but whose end the watermark has passed by less than the allowed lateness, is counted and fires at once.

</details>

After this step, 14 tests pass. `TestStreamPlusDroppedEqualsBatch` checks that for every window, the stream's count plus its dropped events equals the batch count, on five streams of 5,000 out-of-order events, with windows from 300 ms to 9 minutes.

### Step 6: checkpoints

`Checkpoint` saves the state, including `Next`, the offset to read next. After a crash, `Restore` loads it, and the caller reads the log again from `Next`. A log may still hand you an event you've seen, so skip any event below `Next`, and move `Next` past every other one, an update or a dropped event too. If an update left `Next` where it was, a checkpoint taken just after it would hold the new count and the old offset, and a replay would count that event twice.

After this step, all 16 tests pass. `TestRestoreFromCheckpoint` crashes a processor at several offsets, restores a checkpoint taken at or before the crash, replays the log from its `Next`, and checks that the sink holds what a run without a crash gave. `TestReplayedEventsAreSkipped` reads offsets it has handled already, as a consumer that restarts from an older offset would. An update and a dropped event are among them.

### Step 7: the same stream in Flink

Week 3 compares engines, on a stream that `cmd/clicks` makes. `-late 2` makes 2% of its clicks arrive 2 to 6 minutes late, and `-stragglers 5` makes 5% arrive 5 to 59 seconds late. (Here a straggler is a late click. In week 1 it was a slow worker.) Make the stream, and count it with your processor and in batch:

```bash
go run ./cmd/clicks -n 100000 -late 2 -stragglers 5
go run ./cmd/compare out/go-clicks.csv out/batch-clicks.csv
```

It prints `100000 events, 09:00 to 11:46, in 50ms: 668 windows, 3724 events dropped as too late`, and the comparison finds 659 of the 668 windows lower in the stream than in the batch.

Now start Kafka and Flink, load the stream into a topic, and run the same count in Flink SQL. Flink is two kinds of process, each in a container of its own here. The *JobManager* takes a job, splits it into tasks and watches over them, as your coordinator does. *TaskManagers* are its workers. The commands below also use these:

- `fetch-connector.sh` downloads Flink's Kafka connector, the code that lets it read a topic as a table.
- `chmod` lets Flink write to `out/`, because it runs as its own user in its container.
- `kafka-console-producer.sh` sends each line of a file as one event.
- `sql-client.sh -f` runs a file of SQL.

```bash
flink/fetch-connector.sh
chmod a+w out
docker compose up -d --wait kafka jobmanager taskmanager
docker compose exec kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --create --topic clicks --partitions 1
docker compose exec -T kafka sh -c '/opt/kafka/bin/kafka-console-producer.sh --bootstrap-server localhost:9092 --topic clicks < /out/clicks.jsonl'
docker compose exec jobmanager ./bin/sql-client.sh -f /jobs/clicks.sql
go run ./cmd/compare out/batch-clicks.csv out/flink-clicks
go run ./cmd/compare out/go-clicks.csv out/flink-clicks
```

The job reads the topic from its start to the offset that was latest when it started, then stops, in 10 to 15 seconds. `INSERT INTO` only adds files to the sink's folder. So before you run the job again, delete `out/flink-clicks` or change the sink's path, or the folder will hold two runs' counts. `cmd/compare` stops when it finds one key twice. Here is the job: one-minute tumbling windows on event time, with a watermark 10 seconds behind the newest event, as `cmd/clicks` gives your processor:

```sql
-- Chapter 37: the click counts of cmd/clicks, in Flink SQL. One-minute tumbling windows in event
-- time, with a watermark 10 seconds behind the newest event, as the Go processor's MaxDelay.
--   docker compose exec jobmanager ./bin/sql-client.sh -f /jobs/clicks.sql
SET 'execution.runtime-mode' = 'streaming';
SET 'parallelism.default' = '1';
SET 'table.dml-sync' = 'true';

CREATE TABLE clicks (
  `offset` BIGINT,
  `time`   TIMESTAMP_LTZ(3),
  `key`    STRING,
  WATERMARK FOR `time` AS `time` - INTERVAL '10' SECOND
) WITH (
  'connector' = 'kafka',
  'topic' = 'clicks',
  'properties.bootstrap.servers' = 'kafka:9092',
  'scan.startup.mode' = 'earliest-offset',
  'scan.bounded.mode' = 'latest-offset',
  'format' = 'json',
  'json.timestamp-format.standard' = 'ISO-8601'
);

CREATE TABLE counts (
  window_start TIMESTAMP(3),
  `key`        STRING,
  cnt          BIGINT
) WITH (
  'connector' = 'filesystem',
  'path' = 'file:///out/flink-clicks',
  'format' = 'csv'
);

INSERT INTO counts
SELECT window_start, `key`, COUNT(*)
FROM TABLE(TUMBLE(TABLE clicks, DESCRIPTOR(`time`), INTERVAL '1' MINUTE))
GROUP BY window_start, window_end, `key`;
```

A table in Flink SQL holds no rows itself: its `WITH` part says where they come from or go. `clicks` reads the Kafka topic, and `counts` writes CSV files. `WATERMARK FOR` names the column that holds the event time, and says how far the watermark trails it. `TUMBLE` returns each click with the start and end of its one-minute window added, and `DESCRIPTOR` names the time column to cut by. So the `GROUP BY` counts per window and page.

The three `SET` lines come first. They ask for a streaming job rather than a batch one, and for one copy of each operator, so one reader sees the topic in order. `table.dml-sync` makes the client wait until the job has finished.

Then run three experiments, and record each comparison in your write-up:

1. Count what Flink dropped: 100,000 minus the sum of its counts. It was 197, 235 and 1,026 in three runs here, against your processor's 3,724 every time.
2. Make Flink move its watermark after every event, as your processor does. Copy `clicks.sql` to `out/`, and add the line `'scan.watermark.emit.strategy' = 'on-event',` to the `WITH` part of `clicks`. Change the sink's path, and run it with `-f /out/<name>.sql`. Flink's [Time Attributes](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/concepts/sql-table-concepts/time_attributes/) page explains the setting. Here it dropped 3,724 clicks, and `cmd/compare` said `same answer` for it and `out/go-clicks.csv`. The windows and the delay were the same all along: only when the watermark moved was different. Between the two, `SET 'pipeline.auto-watermark-interval' = '1 ms';` dropped 2,723. Your processor's rule drops 2,708 when its watermark moves only once in 200 events, and 183 when it moves once in 20,000.
3. Make a stream with no late events, `go run ./cmd/clicks -late 0 -stragglers 0`, load it into a new topic, `clicks-clean`, and run a copy of the job that reads that topic and writes to a new path. All three counts should be `same answer`.

Stop everything with `docker compose down` when you're done.

## Break it

1. **Start reduces early.** In `RequestTask`, delete the check that returns `WaitTask` until every map task is done. The coordinator test fails with `with both maps running, a third worker got {Kind:ReduceTask Number:0 Input: NMap:2 NReduce:3 Attempt:1}, want WaitTask`, and a full job can fail with `open .../mr-4-3: no such file or directory`: a reduce task read a map task's file before it was written.
2. **Trust every worker.** In `RequestTask`, hand out only idle tasks, never one whose lease ran out. The fake-clock test fails with `after the 10 s timeout: {Kind:WaitTask ...}, want map task 0 again, as attempt 2`, and the crash test waits 30 seconds, then fails with `the job didn't finish in 30 seconds: is a crashed worker's task handed out again after the timeout?`.
3. **Fire at the window's start.** In `fire`, compare the watermark with `w.Start` instead of the window's end. The first stream test fails with `the watermark is 9:00:55, before the first window ends at 9:01:00, but these fired: [09:00:00 cart 1] [09:00:00 home 1] [09:00:00 home 2 (update)]`: every window fires as soon as it opens, and then every event is an update.
4. **Forget the offset check.** In `Process`, delete the lines that skip an event below `Next`. The replay test fails with `count 5 after re-reading offsets 1 and 2: an offset below Next() was handled already`: a consumer that read from an older offset counted those events twice.

## Check

**1. Why does a reduce task have to wait for every map task, when a map task never waits for anything?**

<details><summary>Answer</summary>

Every map task may have emitted pairs for any key, and a key's pairs all go to one reduce task, so a reduce task can't know a key's full list of values until every map task's file for it exists. A map task reads only its own input. That barrier is also why one slow map task delays every reduce task, and why MapReduce runs backup copies of the last tasks.

</details>

**2. A worker finishes map task 3, writes its files, and dies before it reports. Another worker runs task 3 again. Why is the job's answer still right?**

<details><summary>Answer</summary>

The map function is deterministic, so the second attempt writes exactly the same files, and each file is written to a temporary name and renamed, so a reader never sees a half-written one. Whether a reduce task read the first attempt's files or the second's, it read the same bytes. If the map function read the clock or a random number, two attempts could differ, and the answer would depend on which one a reduce task happened to read.

</details>

**3. Your processor's watermark is 9:05:00, with no allowed lateness. An event from 9:04:30 arrives. What happens to it, and what would a batch job do?**

<details><summary>Answer</summary>

Its window, 9:04 to 9:05, ends at 9:05:00, which the watermark has reached, so the window has fired and the event is dropped and counted. A batch job has every event before it starts, so it counts it. The stream's count for 9:04 is one lower than the batch's, and the processor's dropped count says by how much.

</details>

**4. Why does a checkpoint have to hold the offset, and not only the counts?**

<details><summary>Answer</summary>

The counts reflect exactly the events up to some offset. Restored without it, the processor wouldn't know where to start reading: from too early, it counts some events twice, and from too late, it misses some. Saving the state and the offset together, in one write, makes them agree, so replaying from the offset gives the same state as never crashing.

</details>

**5. Flink and your processor read the same stream, with the same windows and the same 10-second delay, and dropped different numbers of events. Which one is right?**

<details><summary>Answer</summary>

Both, by their own rules: a stream engine decides an event is late by its watermark at the moment the event arrives, and each engine moves its watermark differently. Yours moves after every event; Flink moves every 200 ms of real time by default, and read three hours of events in seconds. Set to move after every event, Flink dropped exactly what yours did. The only answer that depends on the data alone is the batch's, which waits for everything. If exact numbers matter, recompute in batch later, or give the stream enough allowed lateness to send corrections.

</details>

## Hard problems

**1. A combiner.** Add an optional `Combine ReduceFunc` to `Job`, run it on each map task's buckets before they're written, and measure the bytes of intermediate files for the word count with and without it. Done when the output is the same, a test shows the combiner ran, and your write-up gives both sizes; the word count wrote 48.5 MB of intermediate files without one.

<details><summary>Answer</summary>

Group each bucket's pairs by key, call `Combine(key, values)`, and write one pair per key. It's safe only when reducing partial results gives the same answer as reducing all values at once: counts and sums are; an average isn't, unless you carry the sum and the count instead. Mind the lab's `WordCountReduce`, though: it returns how many values it got, not their sum, so as a combiner it would make the reduce after it count map tasks ("the" would come out 12). Give the job a reduce that adds the values, and use it for both. The inverted index gains nothing, since each map task already emits a word once per book. With one map task per book, the word count's intermediate files shrink from 2,287,500 pairs and 48.5 MB to 119,819 pairs and 2.9 MB, about 17 times smaller, since each book repeats its common words thousands of times.

</details>

**2. Backup tasks.** Give each phase, the map tasks and then the reduce tasks, backup copies at its end. When it has no idle task left and fewer than 10% of the job's tasks are still running, hand a second copy of each to an idle worker, and take whichever finishes first. `Run` already returns without waiting for the slower copy. Done when a job with one worker slowed 10 times takes about as long as one with none slowed, and both copies' writes are harmless. A job's `hook`, which the tests use, is the place to slow a worker. Compare with the MapReduce paper's section 3.6, where turning backup tasks off made a sort 44% slower.

**3. Exactly once into a table.** Write the stream processor's results into Postgres so that a crash and a replay can never count twice: in one transaction, upsert each window's count and save the checkpoint with its offset. Done when a test kills the process at random points, restarts it from the database, and the table matches a run without crashes.

<details><summary>Answer</summary>

Keep the checkpoint in the same database as the results, and write both in one transaction: after a crash, the table and the offset always agree, so the replay starts exactly after the last committed result. An upsert alone would already make a replayed result harmless, since it writes the same count again, but the offset in the same transaction also makes the processor's own state agree with the table. This is the transactional pattern Kafka's exactly-once and Flink's two-phase commit sinks implement for other systems.

</details>

**4. Design drill: top K and a leaderboard.** Design "the 100 most-viewed videos in the last hour, the last day and all time" for a billion views a day, and a live game leaderboard for 10 million players. Done when your design says what the stream computes per window, what batch recomputes, where approximate counting is good enough, and how a player sees their own rank. One way to count approximately is a [count-min sketch](https://algomaster.io/learn/system-design/count-min-sketch): a small, fixed table of counters that keys share, so a count may come out too high, but never too low. Compare it with AlgoMaster's [Design Top K](https://algomaster.io/learn/system-design-interviews/design-top-k) and [Design Real-Time Gaming Leaderboard](https://algomaster.io/learn/system-design-interviews/design-leaderboard), and Jordan has no life's [17: Top K Leaderboard](https://www.youtube.com/watch?v=nQpkRONzEQI).

<details><summary>Answer</summary>

For top K, partition the view stream by video, count per window in each partition, keep each partition's top K, and merge those lists: a video in the global top K is in its own partition's. All of a video's views are in one partition, so if K videos beat it there, they beat it everywhere. Per-minute counts can be summed into hours and days. A count-min sketch bounds memory for the long tail, the many videos with few views each, at the cost of overcounting, and a nightly batch job gives exact numbers. A leaderboard is different: every score changes a rank, so keep a sorted set (Redis's, as in Chapter 30) sharded by score range, and answer "my rank" by summing the sizes of the shards above, plus the rank within its own.

</details>

**5. Design drill: a web crawler.** Design a crawler for a billion pages a month that is polite to each site. The *frontier* is a crawler's queue of URLs still to fetch, and robots.txt is the file in which a site says what crawlers may fetch ([RFC 9309](https://www.rfc-editor.org/rfc/rfc9309)). Done when your design covers the frontier queue partitioned by host, robots.txt, deduplication of URLs and of content, recrawl priority, and a batch job that builds Chapter 35's inverted index from what it fetched. Compare it with AlgoMaster's [Design a Web Crawler](https://algomaster.io/learn/system-design-interviews/design-web-crawler) and Jordan has no life's [8: Design a Web Crawler](https://www.youtube.com/watch?v=MdWvMX4J-Vc).

<details><summary>Answer</summary>

A billion pages a month is about 390 a second. Keep the frontier, the URLs still to fetch, partitioned by host, so one worker owns each host: it fetches robots.txt first and caches it, and spaces its requests by the site's crawl delay, or about a second. A set of URLs already seen skips repeats. A Bloom filter (Chapter 16) answers most checks from memory: its "no" is certain, and only a "maybe" has to be looked up in a store. A hash of each page's content skips exact copies. [SimHash](https://research.google/pubs/detecting-near-duplicates-for-web-crawling/) skips near copies: two pages that differ a little get hashes that differ in only a few bits. Recrawl a page sooner when it changed on the last visit and when many pages link to it. Write fetched pages to an object store, and let a batch job, this chapter's MapReduce at larger scale, build Chapter 35's inverted index from them: map each page to (term, URL) pairs, and reduce each term to its posting list.

</details>

## Write-up

In `notes/ch37.md`, write three things. First, the life of one word through your MapReduce, from a book to an output line, as a numbered list in your own words, and what makes a re-run task harmless. Second, your Step 3 times for Go and Spark, and when you'd reach for each. Third, your Step 7 results: what each engine dropped, and why the answers differ, in your own words.

## At work

For a pipeline at work that computes something from events, such as a dashboard's counts:

1. Find whether it counts by event time or processing time, and what happens to an event that arrives late.
2. Find what its consumers see after a crash and a restart: a gap, a double count, or the same numbers.
3. Find whether anything recomputes it in batch, and how far the two disagree.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, and the role of who saw it, never system names. If you find a pipeline whose numbers are used for billing or alerts and silently drop late events, raise it through your team's usual channel, never in this public repo.
