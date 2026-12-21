# Reference solutions: never merge into main

Working solutions for every lab, so Claude can check each new chapter. `main` stays spoiler-free: the learner doesn't open this branch.

| Path | What it is |
| --- | --- |
| `labs/ch01-raw-http/server.mjs`, `labs/ch02-timed-get/timed-get.mjs` | Solutions to the standalone labs of Chapters 1 and 2 |
| `labs/ch14-machine-coding/lru-cache.mjs`, `task-pool.mjs` | Chapter 14's standalone lab: an LRU cache (a `Map` plus a doubly linked list) and a task pool |
| `labs/ch16-kv/` | Chapter 16's standalone lab, the whole Go module: a Bitcask-style key-value store with its 12 tests |
| `labs/ch17-data-models/` | Chapter 17's standalone lab, the whole Go module: the notes store in Postgres, MongoDB (one document per note, comments nested) and Cassandra (one table per query), with its 11 tests |
| `labs/ch18-schema-evolution/` | Chapter 18's standalone lab, the whole Go module: the wire decoder, the breaking-change checker and the evolved `new/notes.proto`, with its 14 tests |
| `labs/ch19-replication/` | Chapter 19's standalone lab, the whole Go module: the lag meter and the read router, with its 11 tests |
| `labs/ch20-partitioning/` | Chapter 20's standalone lab, the whole Go module: the ring, the slots, the key ranges and the sharded notes store with both indexes and `Rebalance`, with its 18 tests |
| `labs/ch21-transactions/` | Chapter 21's standalone lab, the whole Go module: `InTx` and the fixed versions of every function, with its 12 tests |
| `labs/ch22-faults/` | Chapter 22's standalone lab, the whole Go module: unique IDs, and a broadcast over a star that batches every 100 ms and resends until acknowledged, with its 5 tests |
| `labs/ch23-consensus/` | Chapter 23's standalone lab, the whole Go module: the counter on `seq-kv`, the Kafka-style log on `lin-kv`, and the lock service's FSM and `Service` on hashicorp/raft, with its 11 tests |
| `labs/ch24-truetime/` | Chapter 24's standalone lab, the whole Go module: TrueTime's interval, `ReadAt`, and `Commit` and `Read` with commit wait, with its 9 tests |
| `labs/ch25-estimation/estimate.mjs`, `check.mjs` | Chapter 25's standalone Node lab: the estimator and the estimate checker |
| `labs/ch29-ids/` | Chapter 29's standalone lab, the whole Go module: the Snowflake generator, the Redis lease on worker IDs and `cmd/idgen`, with its 17 tests |
| `labs/ch30-feed/` | Chapter 30's standalone Node lab, the whole project: fan-out on read (one query) and fan-out on write (a Redis sorted set per user, pipelined fan-out, backfill on follow, refill past deleted posts), with its 12 tests, `seed.mjs` and `bench.mjs` |
| `labs/ch31-chat/` | Chapter 31's standalone Node lab, the whole project: `append` (a locked counter row per conversation, one message per sender and client id), the server's `onSend`, `deliver`, `onHeartbeat` and `isOnline`, and the client's `receive` and `onOpen`, with its 17 tests |
| `labs/ch33-bookings/` | Chapter 33's standalone lab, the whole Go module: `BuyLocked`, `BuyConditional`, `AddSeatConstraint` and `BuyUnique`, the holds (`HoldSeat`, `Confirm`, `Release`, `Sweep`), and the gate's `Enter`, `BuyThroughGate` and `ReturnExpired`, with its 16 tests and `cmd/race` |
| `labs/ch34-ledger/` | Chapter 34's standalone lab, the whole Go module: `Post` (double entry, replays by key, balances in account id order), `StartTopUp`, `HandleWebhook` with `creditTopUp` and `debitRefund`, and `Reconcile`, with its 17 tests and `cmd/simulate` |
| `labs/ch35-search/` | Chapter 35's first week, the whole Go module: `Add`, `Delete`, `Flush` and `Merge` (segments, tombstones, merges that renumber), BM25's `IDF` and `TF`, `Search` with a heap, `Phrase`, and the trie's `Add` and `Suggest`, with its 15 tests and `cmd/compare` |
| `labs/ch37-dataflow/` | Chapter 37's standalone lab, the whole Go module: the coordinator's `RequestTask` and `ReportDone` (leases that run out), the workers' `runMap` and `runReduce` (atomic files), and the stream processor's `Process` and `fire` (watermarks, late events, updates, state that is forgotten, offsets skipped after a restore), with its 15 tests, the commands, the Spark and Flink jobs and `compose.yaml` |
| `labs/ch39-design/` | Chapter 39's standalone Node lab, the whole kit: `sections`, `checkStructure`, `checkGoals`, `checkNumbers`, `checkAlternatives`, `checkEstimates` and `checkMilestone`, with its 15 tests, the worked design, the template, rubric, review guide, drills and drill timer |
| `labs/ch40-llm/` | Chapter 40's standalone Node lab, the whole folder: the byte-level BPE (`train`, `encode`), the sampler (`softmax`, `topK`, `topP`, `sample` in llama.cpp's order), `fitToBudget`, `costMicros` and `speedOf`, with its 23 tests, `ollama.mjs` and `experiments.mjs` |
| `notes-app/go/` | Chapter 15's Go service, which ports `GET /notes/{id}` and adds an in-flight limit. It is a separate Go module inside the app; it changes no Node file |
| `notes-app/` | The complete app at the end of Chapter 47: every starter from Chapters 3 to 13, 26 to 28, 32, 35, 36, 38 and 41 to 47 applied and finished, with all 301 tests (plus 10 media tests that run only with `MEDIA_TESTS=1`, 8 vector tests with `VECTOR_TESTS=1`, 1 promtool test with `PROMTOOL`, 4 Docker tests that run only with `DOCKER_TESTS=1`, 3 Kafka tests with `KAFKA_BROKERS`, 5 CDC tests with `CDC_TESTS=1` and 1 Redis bus test with `REDIS_BUS_TESTS=1`), `worker.mjs`, the gRPC service, telemetry, the load test, migrations 004 and 005, the supervisor, the Dockerfile, `compose.yaml`, Chapter 26's outbox, relays, buses and `history/` service, Chapter 27's `rate-limit.mjs` with the `rateLimit` option in `app.mjs`, the limits in `server.mjs` and `compose.ratelimit.yaml`, and Chapter 28's `concurrency-limit.mjs`, `backoff.mjs`, `scaler.mjs`, `scale.mjs`, `load/spike.js`, `compose.spike.yaml` and `deploy/nginx-spike.conf`, with the `concurrency` option and `CONCURRENCY_LIMIT`, Chapter 32's `bus-memory.mjs` and `notifications/` service, Chapter 35's `search/` service (`upsertNote`, `tombstone`, `applyEvent`, BM25 in SQL in `searchNotes`, and `reindex`), and Chapter 36's `attachments/` module (`planParts`, `startUpload`, `uploadStatus`, `completeUpload`, `makeThumbnails` and `signMediaUrl`), migration 006, `compose.media.yaml` and `deploy/`, with the `attachments` option in `app.mjs` and `server.mjs`, and Chapter 38's `resilience.mjs` (`withTimeout`, `createRetryBudget`, `createCircuitBreaker`, `createBulkhead`), `slo.mjs` (`errorBudget`, `burnRate`, `createSloMonitor`), the alerts in `deploy/slo-rules.yaml`, the breaker in `server.mjs` with `REDIS_GUARD`, `guard-postgres.mjs` (`postgresTimeouts`, `ClosingClient`) with the pool's deadline in `server.mjs` behind `DB_TIMEOUT_MS`, and a worked postmortem in `postmortems/`, and Chapter 41's `models/` (`readLines`, `readSse`, the Ollama adapter's `stream`; the Gemini and fake adapters), `ai/` (`reserve`, `settle`, `openStream`, `pipeEvents`), migration 007 and `public/ask.html`, with the `ai` option in `app.mjs` and `AI=true` in `server.mjs`, and Chapter 42's `models/embeddings.mjs`, `vectors/` service (`dot`, `norm`, `cosineSimilarity`, `truncate`, `recallAtK`, `applyEvent`, `exactSearch`, `annSearch`, `reciprocalRankFusion` and `hybridSearch`) and `compose.vectors.yaml`, and Chapter 43's `rag/` (`chunkFixed`, `chunkByHeading`, `parseRanking`, `selectEvidence`, `buildRagPrompt` and `checkCitations`; the cross-encoder, the routes and the ingest script) with the `RAG` lines in `server.mjs` and transformers.js, and Chapter 44's `evals/` (`recallAtK`, `reciprocalRank`, `ndcgAtK`, `confusionMatrix`, `percentAgreement`, `cohensKappa`, `parseVerdict` and `compareRuns`; the eval set, the run, the report, labeling and calibration), Chapter 45's `models/openai.mjs` and `finetune/` (`ngrams`, `contaminated`, `splitByGroup`, `validateNote`, `scoreNote`, `plainPrompt` and `longPrompt`; the knowledge pairs and form labels the sandbox made, the eval scripts and the report), Chapter 46's `models/ollama-tools.mjs`, `agent/` (`checkArgs`, `advance`, `resume` and `claimWaiting`; the tools, routes, evals, agentic retrieval and the MCP server's `handle`, which speaks 2026-07-28, 2025-11-25 and 2025-06-18) and migration 008, with the `AGENT` lines in `server.mjs` and the MCP clients as dev dependencies, and Chapter 47's `ship/` (`redact`, `createRestorer`, `screen`, `safeLinks`, `checkGrounding`, `generateStructured`, the fallback chain's `open`, `decide`, `tracedModel` and `linkCitations`; the routes, flags, feedback and the browser's page) and migration 009, with the `SHIP` lines in `server.mjs` |
| `earlier-versions/ch05-*.mjs` | The app, Postgres store and config at the end of Chapter 5, for checking Chapter 6's starting state |
| `earlier-versions/ch06-app.mjs` | The app at the end of Chapter 6, before Chapter 7's security changes, for checking Chapter 7's starting state |
| `earlier-versions/ch07-*`, `ch08-*`, `ch09-*` | `app.mjs`, `config.mjs`, `server.mjs`, `store-pg.mjs` and `package.json` at the end of Chapters 7, 8 and 9, plus `ch09-auth.mjs` (before Chapter 10's `userForToken`). |
| `earlier-versions/ch10-*` | `app.mjs`, `config.mjs`, `server.mjs`, `worker.mjs`, `queue.mjs` and `package.json` at the end of Chapter 10, before Chapter 11's telemetry. |
| `earlier-versions/ch11-store-pg.mjs` | The Postgres store at the end of Chapter 11, before Chapter 12 rewrote `listPage`'s tag filter. Chapter 13 changes no existing file. |
| `earlier-versions/ch40-*` | `app.mjs` and `server.mjs` at the end of Chapter 40 (the same as at the end of Chapter 38), before Chapter 41's `ai` option and `AI` lines. |
| `earlier-versions/ch42-*` | `server.mjs`, `package.json` and `package-lock.json` at the end of Chapter 42, before Chapter 43's `RAG` lines and transformers.js. |
| `earlier-versions/ch45-*` | `server.mjs`, `package.json` and `package-lock.json` at the end of Chapter 45 (the same as at the end of Chapter 44: Chapter 45 changes no earlier file), before Chapter 46's `AGENT` lines and its MCP dev dependencies. |
| `earlier-versions/ch46-server.mjs` | `server.mjs` at the end of Chapter 46, before Chapter 47's `SHIP` lines. |
| `sandbox-batch9/` | Not a solution: the scripts the Claude sandbox ran for Chapter 45's numbers. `train.py` runs the chapter's MLX LoRA recipe with Hugging Face PEFT on a CPU, and `serve.py` serves a model, with or without the adapter, in OpenAI's chat format. The learner uses MLX on the Mac instead. |
| `earlier-versions/ch27-*` | `app.mjs` and `server.mjs` at the end of Chapter 27, before Chapter 28's `concurrency` option and `CONCURRENCY_LIMIT` lines. |
| `earlier-versions/ch26-*` | `app.mjs` and `server.mjs` at the end of Chapter 26, before Chapter 27's `rateLimit` option and `RATE_LIMITS` and `TRUST_PROXY` lines. |
| `earlier-versions/ch25-*` | `store-pg.mjs`, `server.mjs`, `worker.mjs` and `package.json` at the end of Chapter 25 (the same as at the end of Chapter 13), before Chapter 26's `outbox` option, `OUTBOX` lines and new dependencies. |

Together with `notes-app/`, the earlier versions rebuild any chapter's starting point: every other file is the same as in `notes-app/`, or is added by a later chapter. Use the earliest version of each file that is newer than the chapter you're rebuilding: for Chapter 11's start, the `ch10-*` files and Chapter 10's `store-pg.mjs`, which is `ch11-store-pg.mjs`.

## Running them

Postgres and Redis must be running (see "Sandbox notes" in `CLAUDE.md` on `main`), with a `notes_test` database.

```bash
cp -R solutions/notes-app /tmp/notes-check && cd /tmp/notes-check
npm ci
TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test npm test   # expect 301 passing, 32 skipped (media, vector, Docker, Kafka, CDC, Redis bus and promtool tests)
TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test node --test --test-concurrency=7 "test/*.test.mjs"   # must pass too: each Postgres test file makes its own notes_test_<name> database, each Redis test file its own key prefix
```

Chapter 26's Kafka tests need a broker (`docker compose -f compose.kafka.yaml up -d --wait`, then `KAFKA_BROKERS=localhost:9092`), and its CDC tests need Postgres with `wal_level = logical` (then `CDC_TESTS=1`); with both, and the media stack, the Redis bus and promtool too, the suite passed 224 with 4 skipped (Chapter 13's Docker tests) in the Part IV audit, one file at a time and with `--test-concurrency=7`. At the end of Chapter 47, with pgvector up, `VECTOR_TESTS=1 REDIS_BUS_TESTS=1` at `--test-concurrency=7` passed 310 with 23 skipped (2026-12-21); every opt-in together wasn't rerun then.

The Docker tests build the image and start `compose.yaml`: `DOCKER_TESTS=1 node --test test/ch13-docker.test.mjs`, with Docker running and port 8080 free. In the Claude sandbox, `npm ci` can't reach the registry from a build, so run them from a throwaway copy that builds with `Dockerfile.sandbox` and points compose at that image, as CLAUDE.md describes.

For a lab: copy the starter's test file next to the solution, then run `node --test` there. Chapter 1's lab has 5 tests, Chapter 2's has 4 and Chapter 14's has 22 (copy `lru-cache.test.mjs`, `task-pool.test.mjs` and `event-loop-demo.mjs` from `labs/ch14-machine-coding/` on `main`). Chapter 25's has 16: copy `labs/ch25-estimation/` from `main`, put the two solution files over its starters, and run `node --test` there.

The Go code needs Go 1.25 or later; in the Claude sandbox, prefix each command with `GOTOOLCHAIN=go1.27.5`. Chapter 16's module is complete here, tests included:

```bash
cp -R solutions/labs/ch16-kv /tmp/kv-check && cd /tmp/kv-check
go vet ./... && go test -race -count=3 ./...   # expect 12 passing
```

Chapters 17 to 19 are complete modules too. Chapter 17's needs MongoDB and Cassandra: `docker compose up -d --wait` in its folder (Cassandra takes about a minute to be healthy), then `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test go test -race ./...` (expect 11 passing; it makes `notes_test_ch17` in all three stores). In the Claude sandbox, pull `mirror.gcr.io/library/mongo:8` and `mirror.gcr.io/library/cassandra:5` and tag them `mongo:8` and `cassandra:5` first. Chapter 18's needs nothing else: `go test -race ./...` (expect 14 passing). Chapter 19's needs its cluster: `./cluster.sh up`, then `go test -race ./...` (expect 11 passing, in about 14 seconds), then `./cluster.sh down`. In the sandbox, initdb refuses root, so run `cluster.sh` as `postgres` from a copy under `/var/lib/postgresql`, with `CLUSTER_DIR` there and `PGBIN=/usr/lib/postgresql/16/bin`.

Chapters 20 to 22 are complete modules too. Chapter 20's and Chapter 21's need Postgres: `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test go test -race ./...` (expect 18 passing for Chapter 20, which makes `notes_test_ch20_s0` to `_s3`, and 12 for Chapter 21, which makes `notes_test_ch21`). Chapter 22's runs Maelstrom: unpack Maelstrom v0.2.4 in its folder, or set `MAELSTROM` to its `maelstrom` program, with Java 21, gnuplot and Graphviz installed, then `go test ./...` (expect 5 passing, in about 2 minutes; each test keeps its run under `runs/`).

Chapters 23 and 24 are complete modules too. Chapter 23's runs Maelstrom for its first two tests, as Chapter 22's does, and runs Raft, or its state machine, inside the test program for the other nine: `go test -race ./...` (expect 11 passing, in about 2 minutes). Chapter 24's needs nothing: `go test -race ./...` (expect 9 passing).

Chapter 29's is a complete module too, and needs Redis: `TEST_REDIS_URL=redis://localhost:6379 go test -race ./...` (expect 17 passing, in about 4 seconds; each run uses its own `test:ids:<hex>:` prefix and deletes its keys).

Chapter 30's is a complete Node project, and needs Postgres and Redis: copy `solutions/labs/ch30-feed/` somewhere temporary, then `npm ci` and `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test node --test` (expect 12 passing, in about 2 seconds, with `--test-concurrency=7` too; it makes `notes_test_ch30` and a random `test:<uuid>:` key prefix). `DATABASE_URL=postgres://postgres@127.0.0.1/feed_bench node bench.mjs` seeds the follower graph the first time (about 40 seconds) and prints the chapter's measurements.

Chapter 31's is a complete Node project too, with Postgres and Redis: `npm ci`, then `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test node --test` (expect 17 passing, in about 8 seconds; it makes `notes_test_ch31`, a random key prefix, and two server processes for its last test, which it kills).

Chapter 33's is a complete Go module, and needs Postgres and Redis: `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test go test -race ./...` (expect 16 passing, in about 10 seconds, or 25 with `-count=3`; it makes `notes_test_ch33` and a random `test:bookings:<hex>:` prefix). `DATABASE_URL=postgres://postgres@127.0.0.1/bookings_race go run ./cmd/race` prints the chapter's comparison.

Chapter 34's is a complete Go module, and needs Postgres: `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test go test -race ./...` (expect 17 passing, in about 3 seconds; it makes `notes_test_ch34`). `DATABASE_URL=postgres://postgres@127.0.0.1/ledger_sim go run ./cmd/simulate` runs the chapter's simulated day.

Chapter 35's first week is a complete Go module that needs nothing for its tests: `go test -race ./...` (expect 15 passing, in about 4 seconds). `corpus/fetch.sh` downloads its twelve books, then `DATABASE_URL=postgres://postgres@127.0.0.1/search_compare go run ./cmd/compare` compares it with Postgres. Its second week is the app's `search/` service: `test/ch35.test.mjs` (13 tests, about 5 seconds) makes `notes_test_ch35` and `notes_test_ch35_search`, and needs the `btree_gin` extension. Chapter 36's media tests need SeaweedFS and the edge: `docker compose -f compose.media.yaml up -d --wait`, then `MEDIA_TESTS=1 TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test node --test test/ch36.test.mjs` (expect 12 passing, in about 6 seconds; it makes `notes_test_ch36`). In the sandbox, tag `mirror.gcr.io/chrislusf/seaweedfs:4.58` and `mirror.gcr.io/library/nginx:alpine` with their normal names first.

Chapter 37's is a complete Go module that needs nothing for its tests: `go test -race ./...` (expect 16 passing, in about 10 seconds). With Chapter 35's books in `../ch35-search/corpus/`, `go run ./cmd/wordcount` and `go run ./cmd/clicks` print the chapter's numbers; the Spark and Flink runs need Docker, as the chapter shows.

Chapter 41's tests need Postgres, and run every adapter against `test/fake-model-server.mjs`, never a real model: `node --test test/ch41.test.mjs` (expect 23 passing, in a few seconds; it makes `notes_test_ch41`). With Ollama running and `gemma4:e2b` pulled, `AI=true MODEL_PROVIDER=ollama node server.mjs` serves the route for real.

Chapter 42's vector tests need pgvector: `docker compose -f compose.vectors.yaml up -d --wait`, then `VECTOR_TESTS=1 node --test test/ch42.test.mjs` (expect 11 passing, in about 7 seconds; it makes `notes_test_ch42` and `notes_test_ch42_search` in the usual Postgres, and `notes_test_ch42_vectors` in pgvector on port 5442, named after `TEST_DATABASE_URL`'s database). Without `VECTOR_TESTS`, its 4 tests of the arithmetic and the fusion pass and 7 are skipped. They use the fake embedder; with Ollama running and `embeddinggemma` pulled, `node vectors/bench.mjs` measures exact search against HNSW.

Chapter 43's tests run against the fake model server, a fixed re-ranker and the fake embedder: `node --test test/ch43.test.mjs` (expect 11 passing and 1 skipped; with `VECTOR_TESTS=1` and pgvector up, 12, the last making `notes_test_ch43_search` and `notes_test_ch43_vectors`). `RERANKER=cross-encoder` downloads `mixedbread-ai/mxbai-rerank-xsmall-v1` (about 96 MB) on first use; `node rag/compare.mjs` compares the re-rankers on a loaded corpus.

Chapter 44's tests need nothing: `node --test test/ch44.test.mjs` (expect 10 passing, in under a second), with the judge and the answering model on the fake model server. On a corpus loaded by Chapter 43's `rag/ingest.mjs` into `corpus@example.com`, `node evals/run.mjs` runs the eval set (`ANSWERS=0` for retrieval alone), and `node evals/gate.mjs evals/baseline.json evals/runs/<run>.json` compares two runs.

Chapter 45's tests need nothing: `node --test test/ch45.test.mjs` (expect 15 passing, in under a second), with the OpenAI-format adapter on `test/fake-openai-server.mjs`. Its eval scripts (`finetune/compare.mjs` and `finetune/eval-form.mjs`) need a model served in OpenAI's format, and Chapter 43's corpus for `WAY=rag`; `finetune/knowledge.mjs` builds the training set from the committed `data/knowledge/pairs.jsonl`, and asks a model only with `ASK=1`.

Chapter 46's tests need Postgres: `node --test test/ch46.test.mjs` (expect 17 passing, in about 2 seconds; it makes `notes_test_ch46`). They run the agent against `test/fake-tools-server.mjs`, and the MCP server through both official clients, the dev dependencies `@modelcontextprotocol/sdk` and `@modelcontextprotocol/client`. With Ollama running and `gemma4:e2b-it-q4_K_M` pulled, `MODEL_NAME=gemma4:e2b-it-q4_K_M node agent/evals.mjs` runs the agent evals on `agent/fixture.json`.

Chapter 47's tests need Postgres: `node --test test/ch47.test.mjs` (expect 17 passing, in about 4 seconds; it makes `notes_test_ch47`), against Chapter 41's fake model server. `AI=true SHIP=true node server.mjs` serves "Ask your notes" behind its flag; `node ship/flag.mjs ask-notes --percent 10` rolls it out to a tenth of users.

Chapter 38's tests need nothing: `node --test test/ch38.test.mjs` (expect 20 passing, in a few seconds: the last starts `server.mjs` against fake Postgres servers), `node --test test/ch38-postmortem.test.mjs` checks the postmortem checker, and `PROMTOOL=promtool node --test test/ch38-promtool.test.mjs` runs promtool on the rules. Its game days (`redis-slow`, `postgres-down` and `postgres-hang`) need Chapter 13's stack with `compose.gameday.yaml`, and `ghcr.io/shopify/toxiproxy:2.12.0`; `postmortems/2026-12-18-postgres-down.md` is the postmortem of the run the chapter quotes.

Chapter 39's needs nothing for its tests: `node --test` (expect 15 passing, in under a second). `node checkdoc.mjs designs/shared-notes.md` also runs Chapter 25's `check.mjs`, from `../ch25-estimation/`, so run it here, beside Chapter 25's reference.

Chapter 40's needs nothing for its tests: `node --test` in a copy of `solutions/labs/ch40-llm/` (expect 23 passing, in under a second, with `--test-concurrency=7` too). Its `experiments.mjs` reads the book from `../../book/`, so run it from `labs/ch40-llm/` on `main` with these files copied over the starters, and with Ollama running and the models pulled.

Chapter 15's service lives in `notes-app/go/`, and its parity test starts the Node app from `..`, so run it inside the copied app, after `npm ci`:

```bash
cd /tmp/notes-check/go
go vet ./... && TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test go test -race -count=3 ./...   # expect 19 passing; it makes notes_test_ch15_go
```

## Rebuilding a starting state

`tools/build_state.sh` on `main` rebuilds the starting state of Chapters 6 to 13 from this folder and `main`'s starters. Its header explains the `REF` and `MODULES` settings. Chapter 15's starting state is this folder's `notes-app/` without `go/`, plus `starters/ch15/`. Chapters 14, 16 to 25, 29 to 31, 33 and 34 are standalone labs whose starting state is their folder under `labs/` on `main`. Chapter NN's starting state, for 26 to 28, is this folder's `notes-app/` with the `earlier-versions/` files of Chapter NN-1 and later swapped in (for a file saved more than once, the earliest), plus `starters/chNN/`; leave later chapters' test files out when counting. Chapter 32 changes no earlier file, so its starting state is this folder's `notes-app/` plus `starters/ch32/`, whose `notifications/dispatcher.mjs` replaces the finished one. The same rule rebuilds Chapters 35 (its second week) to 47 from the app: Chapters 35, 42, 44 and 45 change no earlier file, and each of the others swaps in the earlier versions this table lists; leave later chapters' files and tests out, and the `CLAUDE.md` on `main` lists each chapter's starting state.

## Adding a chapter

1. Copy `notes-app/` somewhere temporary, apply the new `starters/chNN/`, and check that the new tests fail.
2. Write the solution, and check that all tests pass.
3. Copy the result back here, and save the previous version of every file the chapter changed as `earlier-versions/chNN-<file>`, where NN is the previous chapter.
4. Commit to this branch only.
