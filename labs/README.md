# Labs

Standalone labs, one folder per chapter. Each holds starter files and their tests, the same code as in the book. Run `node --test` inside a Node lab's folder: every test fails until you build the feature.

| Folder | Chapter | You build |
| --- | --- | --- |
| [`ch01-raw-http/`](ch01-raw-http/) | 1 · Following one request | An HTTP server on a raw TCP socket |
| [`ch02-timed-get/`](ch02-timed-get/) | 2 · Networking | A client that times DNS, TCP, TLS and the server |
| [`ch14-machine-coding/`](ch14-machine-coding/) | 14 · Designing code | An LRU cache with TTLs and an async task pool with a concurrency limit |
| [`ch16-kv/`](ch16-kv/) | 16 · Storage engines | A log-structured key-value store in Go: a hash index, crash recovery, compaction and group commit |

From Chapter 3 on, most chapters build one app instead: see [`../notes-app/`](../notes-app/). Chapter 16's lab is a Go module: run `go test ./...` inside it, with Go 1.25 or later.
