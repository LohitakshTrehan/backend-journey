# Labs

Standalone labs, one folder per chapter. Each holds starter files and their tests, the same code as in the book. Run `node --test` inside a Node lab's folder: every test fails until you build the feature.

| Folder | Chapter | You build |
| --- | --- | --- |
| [`ch01-raw-http/`](ch01-raw-http/) | 1 · Following one request | An HTTP server on a raw TCP socket |
| [`ch02-timed-get/`](ch02-timed-get/) | 2 · Networking | A client that times DNS, TCP, TLS and the server |
| [`ch14-machine-coding/`](ch14-machine-coding/) | 14 · Designing code | An LRU cache with TTLs and an async task pool with a concurrency limit |
| [`ch16-kv/`](ch16-kv/) | 16 · Storage engines | A log-structured key-value store in Go: a hash index, crash recovery, compaction and group commit |
| [`ch17-data-models/`](ch17-data-models/) | 17 · Data models | One notes app stored three ways, in Postgres, MongoDB and Cassandra, behind one Go interface |
| [`ch18-schema-evolution/`](ch18-schema-evolution/) | 18 · Encoding and schema evolution | A protobuf wire decoder, a checker for breaking schema changes, and an evolved schema that old clients still read |
| [`ch19-replication/`](ch19-replication/) | 19 · Replication | A lag meter and a read router for a Postgres primary with two replicas |
| [`ch20-partitioning/`](ch20-partitioning/) | 20 · Partitioning and consistent hashing | A consistent-hash ring, fixed slots and key ranges in Go, and notes sharded across four Postgres databases, found by tag two ways and rebalanced |
| [`ch21-transactions/`](ch21-transactions/) | 21 · Transactions and isolation | Five concurrency bugs made to happen in Postgres, and fixed: a lost update, read skew, write skew, a phantom and a deadlock, with a retry helper |
| [`ch22-faults/`](ch22-faults/) | 22 · Faults, clocks and networks | Gossip Glomers nodes in Go: unique IDs, and broadcast through network partitions with few messages, checked by Maelstrom |
| [`ch23-consensus/`](ch23-consensus/) | 23 · Consistency and consensus | A Gossip Glomers counter and Kafka-style log on Maelstrom's shared stores, and a lock service on Raft whose fencing tokens come from its log |
| [`ch24-truetime/`](ch24-truetime/) | 24 · Reading the Google papers | Spanner's TrueTime in a simulation: clock intervals, commit wait, and reads as of a timestamp |
| [`ch25-estimation/`](ch25-estimation/) | 25 · A method for system design | A tested back-of-the-envelope estimator, a checker for estimate documents, and a way to measure what one request costs |
| [`ch29-ids/`](ch29-ids/) | 29 · IDs and a URL shortener | A Snowflake-style ID generator in Go, with worker IDs leased from Redis and an answer to clocks that step back |
| [`ch30-feed/`](ch30-feed/) | 30 · News feed and fan-out | Fan-out on write and on read behind one interface, on Postgres and Redis, measured on a follower graph with a celebrity of 100,000 followers |
| [`ch31-chat/`](ch31-chat/) | 31 · Chat and realtime | A WebSocket chat on two servers joined by Redis pub/sub, with a gapless sequence per conversation in Postgres, presence from heartbeats, and a client that resends and drops repeats |
| [`ch33-bookings/`](ch33-bookings/) | 33 · Bookings and flash sales | 1,000 buyers race for 100 seats: the oversell, then a row lock, a conditional update and a unique constraint, compared; holds that expire, and a Redis gate for a flash sale |
| [`ch34-ledger/`](ch34-ledger/) | 34 · Payments and ledgers | A double-entry ledger whose transfers are safe to retry, card top-ups through a fake provider whose webhooks come late, twice and out of order, and reconciliation against its settlement file |
| [`ch35-search/`](ch35-search/) | 35 · Search and autocomplete | A search engine in Go: an inverted index with positions, BM25 ranking with a heap, phrases, segments that merge and drop tombstones, and an autocomplete trie, compared with Postgres full-text search on twelve books |
| [`ch37-dataflow/`](ch37-dataflow/) | 37 · Batch and stream processing | A MapReduce in Go that survives dead and slow workers, and a stream processor with event-time windows, watermarks, late events and checkpoints, then the same jobs in Spark and Flink, compared |
| [`ch39-design/`](ch39-design/) | 39 · Leading a design at Google | A checker for design docs (sections, goals, numbers, alternatives, and estimates through Chapter 25's checker), a worked design for shared notes, a review rubric, and timed design drills for Part IV's milestone |
| [`ch40-llm/`](ch40-llm/) | 40 · How LLMs work, for engineers | A byte-level BPE tokenizer, a sampler (temperature, top-k, top-p, seeds), a context budget and a cost meter, then experiments on Gemma 4 E2B and E4B and Qwen3 4B through Ollama |

From Chapter 3 on, most chapters build one app instead: see [`../notes-app/`](../notes-app/). The labs of Chapters 16 to 24, 29, 33 to 35 and 37 are Go modules: run `go test ./...` inside one, with Go 1.25 or later. Chapter 17's lab needs MongoDB and Cassandra, from its `compose.yaml`; Chapter 19's needs the Postgres cluster its `cluster.sh` starts; Chapters 20 and 21 need the Postgres from Chapter 4; Chapters 22 and 23 run Maelstrom, which needs Java 21; Chapter 29's needs the Redis from Chapter 8; Chapters 30 and 31, Node labs, need both Postgres and Redis (`npm install` first); Chapter 33's needs both too; Chapter 34's needs Postgres; Chapter 35's needs nothing for its tests, and Postgres for its comparison; Chapter 37's needs nothing for its tests, and Docker for Spark, Kafka and Flink; Chapter 39's needs nothing but Chapter 25's finished `check.mjs`; and Chapter 40's needs nothing for its tests, and Ollama for its experiments. Each chapter says how.
