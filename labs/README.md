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

From Chapter 3 on, most chapters build one app instead: see [`../notes-app/`](../notes-app/). The labs of Chapters 16 to 19 are Go modules: run `go test ./...` inside one, with Go 1.25 or later. Chapter 17's lab needs MongoDB and Cassandra, from its `compose.yaml`, and Chapter 19's needs the Postgres cluster its `cluster.sh` starts; each chapter says how.
