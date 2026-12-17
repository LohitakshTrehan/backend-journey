# Instructions for Claude

This repo pairs the book *From the Browser Down* with the owner's labs and notes. Read this first in every session.

## The owner and the goal

- An L5 frontend engineer at Google with 8 years of frontend experience. New to backend.
- Goal: reach L6 by owning features across the whole stack, covering backend, distributed systems, system design and AI. In product orgs, L6 engineers are almost always cross-stack.
- Wants practical depth, not rote learning: build it, break it, explain it, then use it at work.
- Studies 6 to 8 hours a week. The timeline in the book assumes a start on Monday 2027-01-04.
- Has full access to *Designing Data-Intensive Applications* (DDIA, first edition) and to AlgoMaster Premium.

## Sources of truth

- **The living book** is a Claude Doc: https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD (doc id `3b674196-58d5-43f7-9959-ec5bbd267c54`). Write and edit content there with the Claude Docs connector, then re-export to `book/`. Never edit `book/` by hand only.
- Tab ids: Start here `5c684b03-a4dd` (body `84f201bc-58c4`), Part I `7b27aaed-1359` (body `b7eec7d9-facb`), Ch 1 `72fd0619-646a` (body `44fabe38-ee3d`), Ch 2 `e33dd85e-4e7b` (body `95a5f0af-57e2`), Ch 3 `a7096bcd-61cb` (body `e6e329ac-32a3`), Ch 4 `8eb90f07-c6cc` (body `af9a4201-da9f`), Ch 5 `c729c047-14d5` (body `21dcfd0a-040d`), Part II `2209e4e2-00b1` (body `9888bd2a-42c8`), Ch 6 `9f6eef19-7fc6` (body `2da68612-f653`), Ch 7 `d465a765-3a53` (body `5fa842f4-f209`), Ch 8 `112a4618-f6b4` (body `7a69a92b-613a`), Ch 9 `20c43646-50ca` (body `888fec7d-ea44`), Ch 10 `47066fe5-80ba` (body `87bfa2d2-27dc`), Ch 11 `a3d4119d-a853` (body `83502faa-d81a`), Ch 12 `8f8dba8f-715d` (body `58dca962-4d53`), Ch 13 `5345c507-42ce` (body `76f298d4-37bd`), Ch 14 `8eec59cd-71a2` (body `ce4f374a-f407`), Part III `374d736b-1f38` (body `3dec6507-6c62`), Ch 15 `b8253e66-0510` (body `f1cc5caa-aa78`), Ch 16 `0bb0aa6c-51d7` (body `dabebc93-d794`), Ch 17 `1e0a5bb0-a09b` (body `cb37861f-35af`), Ch 18 `27c243af-1e6e` (body `89179b29-ce99`), Ch 19 `bf054061-e109` (body `308e7f0b-c09e`), Ch 20 `06afa76c-4f28` (body `f2dd357d-a459`), Ch 21 `6606516c-3da8` (body `d26a554e-e165`), Ch 22 `32828716-2a64` (body `49c2d55d-179b`). The Status dropdown enum is `1f5c225b-2075`. Each chapter tab nests under its Part tab, with orders `b01`, `b02` and so on. Each new Part tab gets the next order (`b2`, `b3`).
- The full 50-chapter plan, timeline, lab setup and companions live in `book/00-start-here.md`.

## What every chapter contains, in this order

1. **Lead.** One or two sentences that state the point.
2. **Lesson.** Start from what a frontend engineer already knows. Use tables for comparisons and a diagram where the shape matters. Explain every concept in the book's own words. When an idea comes from DDIA, cite it right after, as `(Ref: DDIA: chapter 5 page 161-167)` (pages before chapter 5 that open Part II: `(Ref: DDIA: Part II introduction page 146-147)`). Never let "DDIA says", "DDIA calls" or "DDIA names" stand in for the explanation (owner, 2026-12-17).
3. **Read alongside.** First "Core, this week", then "Go deeper". Always include:
   - the exact DDIA section (first-edition chapter, section title and pages, such as `"Leaders and Followers", page 152-161`); `tools/ddia_pages.py` finds the pages from a `pdftotext -layout` extract of the owner's PDF,
   - specific AlgoMaster lessons with URLs (courses include Computer Networks, API Design, System Design, SQL Interview, Microservices, Kafka, Operating Systems, Go and AI Engineering; the newsletter is blog.algomaster.io),
   - free sources, every link checked.
4. **Lab.** A starter and tests. The starter must fail and a reference solution must pass. Never commit solutions.
5. **Break it.** Three or four deliberate failures, each with the exact error the learner will see.
6. **Check.** Five questions, with answers in toggles.
7. **Hard problems.** Four or five genuinely hard builds or puzzles, each with "done when" criteria. Reasoning answers go in toggles. Add AlgoMaster interview-question sets where they fit.
8. **Write-up** (`notes/chNN.md`) and **At work**: a task in the owner's real job, logged in `notes/work-log.md` in general terms only: the kind of work and the role of who saw it, never system names, links, people or a security gap (the repo is public). A gap goes through the team's usual channel instead.

Style: plain words, and try for one idea per sentence. Sentence length is a soft target: aim for 30 words, and allow up to 50. Specifics over adjectives, no filler. US spelling.

## Verification standard: nothing ships unverified

- Run every lab: the starter fails and the reference solution passes. Run the suite with `--test-concurrency=7` too, and it must pass: every Postgres test file gets its own database from `freshDatabase('chNN')` in `test/db.mjs` (added in Chapter 4), and every Redis test uses its own random key prefix. The `npm test` script still runs one file at a time. For Postgres tests, run `initdb` under `/var/lib/postgresql`, because the `postgres` user can't read the scratchpad.
- Reproduce every Break it error and every number quoted, such as `EXPLAIN` timings and race outcomes.
- Check that every external link loads.
- Fact-check claims against primary sources: RFCs, official docs, the DDIA table of contents. Label estimates as approximate.
- Before publishing a part, have a fresh reviewer (a subagent) read each chapter adversarially for technical errors, then fix what it finds.
- Record anything not verified in `book/ERRATA.md`, and log every correction there.
- **Fresh reviews:** run one reviewer subagent per one or two chapters, in parallel. Give each the chapter, its starters, the reference solutions, and a scratch folder; reviewers report and never edit. Reproduce every finding yourself before fixing it. Give each reviewer its own base database (`TEST_DATABASE_URL=postgres://postgres@127.0.0.1/review11_base`, created first): `freshDatabase` names each test file's database after the base, and two runs on the same base drop each other's databases. Ask reviewers to write mutants (wrong implementations) and report any the tests accept.
- **Starting states:** a chapter starts from the reference app at the end of the previous chapter (from `reference-solutions`, with `earlier-versions/chNN-*` swapped in) plus `starters/chNN/`. `tools/build_state.sh N DEST` rebuilds Chapter 6 to 13 starting states (its header says how). Recount whenever a test changes. Current counts: Chapter 1's lab fails 5 of 5, Chapter 2's 4 of 4; Chapter 3 passes 1 of 12; Chapter 4 fails 8 of its 10 new tests; Chapter 5 fails 6 of 28; Chapter 6 fails 26 of 48; Chapter 7 fails 6 of its 7; Chapter 8 5 of 7; Chapter 9 all 8; Chapter 10 14 of 15; Chapter 11 all 11; Chapter 12 3 of 4; Chapter 13 all 8, with its 4 Docker tests skipped (all 4 fail with `DOCKER_TESTS=1` and the starter `Dockerfile`); Chapter 14's standalone lab all 22; Chapter 15 all 19 (Go, in `notes-app/go/`); Chapter 16's standalone Go lab all 12; Chapter 17's all 11 (with all three stores; `STORES=postgres` passes, because `pg.go` ships complete); Chapter 18's all 14; Chapter 19's all 11; Chapter 20's all 17; Chapter 21's all 12; Chapter 22's all 5 (four of them run Maelstrom). Chapter 15 starts from the end-of-Chapter-13 app plus `starters/ch15/`; Chapters 14 and 16 to 22 start from their `labs/` folders, so `build_state.sh` doesn't cover them.
- **Chapters 20 and 21 need Postgres** only: Chapter 20's tests make four shard databases named after `TEST_DATABASE_URL`'s plus `_ch20_s0` to `_s3`, and Chapter 21's one plus `_ch21`. Chapter 21's starters are the buggy versions; `testHook` lines up two transactions (`pairUp` in its tests), so each bug happens on every run. **Chapter 22 runs the real Maelstrom** from its tests (`MAELSTROM` points at the `maelstrom` program; default `maelstrom/maelstrom` in the lab folder). In the sandbox, download the v0.2.4 tarball to the scratchpad and `sudo apt-get install -y gnuplot-nox graphviz` (after `apt-get update`); Java 21 is already there. Each run takes 35 to 45 seconds, and the suite about 2 minutes; run Maelstrom one test at a time, as parallel runs inflate latencies. The race detector doesn't reach the nodes Maelstrom runs, and a `go build -race` node under Maelstrom rarely shows a race (the library logs every message under one lock); `TestUniqueIDsInProcess` runs the ID handler inside the test, where `-race` sees it.
- **Tests that spawn processes or open sockets** get a `{ timeout }` and close their sockets in `after`, so a learner's bug fails with a message instead of hanging.
- **Go labs** (Chapter 15 on): run `go vet ./...`, `gofmt -l .` and `go test -race -count=3 ./...`, and check them with Go 1.25.0 too (`GOTOOLCHAIN=go1.25.0`), the oldest version the book supports. `-parallel` changes nothing unless a test calls `t.Parallel()`, and none do yet. Each Go test package that needs Postgres makes its own database from `TEST_DATABASE_URL`'s name, as `freshDatabase` does (`notes_test_ch15_go`). A test that crashes on purpose re-runs the test binary as a helper process (`TestMain`) with `exec.CommandContext`, a timeout and `WaitDelay`. A test whose handler holds requests releases them in a `defer`, and a cleanup that closes an `httptest.Server` gives up after a bounded wait, because `Close` waits for every request.
- **Chapters 17 and 19 need services.** Chapter 17's lab runs MongoDB 8 and Cassandra 5 from its `compose.yaml`; in the sandbox, pull `mirror.gcr.io/library/mongo:8` and `mirror.gcr.io/library/cassandra:5` and tag them `mongo:8` and `cassandra:5`. Cassandra takes about a minute to be healthy and uses about 760 MiB. Its tests name their Postgres database, MongoDB database and Cassandra keyspace after `TEST_DATABASE_URL`'s database plus `_ch17`, so a reviewer's base (`review17_base`) keeps them apart. Chapter 19's lab runs a primary and two replicas with `cluster.sh` (ports 5433 to 5435). In the sandbox, initdb refuses root and `postgres` can't read the scratchpad, so run a copy of `cluster.sh` as `postgres` from `/var/lib/postgresql`, with `CLUSTER_DIR` there and `PGBIN=/usr/lib/postgresql/16/bin`. Each run of its tests drops the leftover `ch19_test_%` databases on its primary, so never run two at once against one cluster: give each reviewer its own cluster (`PORT=5543` uses 5543 to 5545).
- **Links:** check each page's title as well as its status. The owner has seen AlgoMaster 404 pages that answer 200 with the title "404 - Page Not Found" (on 2026-12-16 a bad lesson URL answered a real 404).
- **Sentence length:** `python3 tools/sentence_lengths.py` lists any sentence over 50 words.

## Running Docker in this sandbox (Chapter 11 and later)

Verified on 2026-12-15: containers run, user-defined networks work, and published ports are reachable from the host. A Compose setup of 3 replicas behind nginx spread 9 requests evenly, 3 to each.

1. **Start the daemon** as a background task, with the longest timeout (7,200,000 ms): the default 30 minutes kills it, and its containers, mid-session. Even 2 hours can run out: then start the daemon again and `docker start` the containers, whose volumes keep their data. Wait until `docker info` succeeds. Stop it when you're done.

    ```bash
    sudo -E env SSL_CERT_FILE=/root/.ccr/ca-bundle.crt HTTPS_PROXY="$HTTPS_PROXY" HTTP_PROXY="$HTTPS_PROXY" NO_PROXY="$NO_PROXY" dockerd
    ```

2. **Pull through a mirror.** Docker Hub refuses anonymous pulls here with `429 Too Many Requests`. Use Google's mirror, `mirror.gcr.io/library/<image>` (tested with `node:22-slim`, `nginx:alpine`, `postgres:16-alpine` and `redis:7-alpine`), or `public.ecr.aws/docker/library/<image>`. Dockerfiles in the book keep normal image names. Use the mirror names only in throwaway copies made for verification.
3. **Builds that run `npm ci`** can't reach the npm registry from Docker's default network. To verify such a build, make a throwaway copy of the Dockerfile:
    - Copy `/root/.ccr/ca-bundle.crt` into the build context as `proxy-ca.crt`.
    - Just before `npm ci`, add `COPY proxy-ca.crt /tmp/proxy-ca.crt`.
    - Run `npm ci` as `NODE_EXTRA_CA_CERTS=/tmp/proxy-ca.crt npm ci ...`.
    - Build with `docker build --network host --build-arg HTTPS_PROXY="$HTTPS_PROXY" -f Dockerfile.sandbox .`.

    Never put this workaround in the book's Dockerfiles: the owner's laptop doesn't need it.
4. **Chapter 13's Docker tests** in the sandbox: work in a throwaway copy of the reference app, build `notes-app:test` with `Dockerfile.sandbox`, change the test's `docker('build', ...)` line to build that way, and replace each `build: .` in `compose.yaml` with `image: notes-app:test`. Tag mirrored images under their normal names first (`docker tag mirror.gcr.io/library/node:22-slim node:22-slim`, and the same for `postgres:16-alpine`, `redis:7-alpine`, `nginx:alpine` and `grafana/otel-lgtm`), so the book's files work unchanged.
5. **Chapter 11's Grafana stack:** `mirror.gcr.io/grafana/otel-lgtm` (about 1 GB to download, 3.8 GB on disk). Prometheus inside it answers on port 9090 only inside the container: query it with `docker exec <container> curl -s http://127.0.0.1:9090/api/v1/query ...`, and Tempo with port 3200. Its Pyroscope component once failed to start; a restart fixed it.
6. **For the learner's Mac**, which the book targets: Homebrew's `docker` formula is only the client. Chapter 11 installs `docker-compose` and `docker-buildx` too, and adds `cliPluginsExtraDirs` to `~/.docker/config.json`; later chapters can rely on `docker compose`. Any snippet that starts a container and then stops or signals it must first wait for it to answer (`until curl -sf ...`): a SIGTERM that arrives before Node has its handler is ignored by PID 1.

## Decisions

- 2026-12-17: **The audit's four questions** (owner approved the exact edits). Start here's Read alongside and Hard problems are no longer "optional": the "Core, this week" reading is part of the week, "Go deeper" is for more, and the suggestion is one Hard problem a week. DDIA is Part III's companion, not its main text, and Part III's milestone is explaining how data systems work in your own words (Start here, the Part III page, the roadmap diagram). Chapters 9 and 12 are estimated at 6 to 8 hours, so Part II's chapter hours add up to 54 to 72; the Part III page says its chapters take 7 to 9 hours and its two spare weeks absorb the difference. Chapter 14's diagram shows `process.nextTick` before promise callbacks.
- 2026-12-17: **DDIA citations** (owner): the book explains each idea itself, and cites DDIA in the text as `(Ref: DDIA: chapter N page X-Y)`; every Read alongside DDIA entry gives each section's pages. All 19 written chapters were audited the same day: 42 citations in the text of Chapters 8, 12 and 16 to 19, which had leaned on DDIA in 40 sentences, and pages in the Read alongside of all 17 chapters that cite DDIA. Chapters 6 and 7 cite none. Start here's contents table gives pages too (owner): for a written chapter, the pages its Read alongside cites; for one still to come, the whole DDIA chapter (ch. 1 3-25, 2 27-67, 3 69-108, 4 111-143, Part II introduction 145-148, 5 151-197, 6 199-219, 7 221-271, 8 273-318, 9 321-383, 10 389-436, 11 439-487, 12 489-552) or the section it names. Narrow it when the chapter is written.
- 2026-12-17: **Batch 3 choices** (owner). Chapter 20's lab combines two proposals: a consistent-hash ring, fixed slots (as Redis Cluster's) and key ranges that split, plus notes sharded across four Postgres databases with local and global tag indexes and a `Rebalance`; the hot key (Chapter 17's promise) is its Hard problem 1, and its estimate is 8 to 10 hours. Chapter 21's lab makes five bugs happen in Go on Postgres (lost update, read skew, write skew, a phantom, a deadlock) with a retry helper. Chapter 22's tests run the real Maelstrom (challenges 2, 3c, 3d and 3e); leases and fencing tokens are taught in its lesson and built in its Hard problem 1, and Chapter 23 builds a lock on consensus. Chapter 22 is estimated at 8 to 10 hours over weeks 21 and 22.
- 2026-12-17: **Batch 2 choices** (owner): Chapter 17 compares Postgres, MongoDB 8 and Cassandra 5, the last two in Docker; Postgres JSONB is a hard problem there. Java's first use is Chapter 19's Hard problem 3, Gossip Glomers Echo and Broadcast 3a and 3b on Maelstrom, in Go; the Gossip Glomers labs start in Chapter 22, which continues with 3c to 3e. Start here's Lab setup row for Java now says "Chapter 19 (Hard problems; labs from Chapter 22)".
- 2026-12-16: **The plan was renumbered** (owner approved the exact edits). It now has 60 chapters in seven parts, and the core plan is 48 weeks:
  - **Chapter 14, Designing code: interfaces, patterns and async concurrency**, is new: the last chapter of Part II (week 13), in Node. The owner asked for a short LLD chapter before Part III; placing it after Chapter 13 is the only spot that renumbers no written chapter.
  - Part III is Chapters 15 to 24 (weeks 14 to 25), in the same order: Go in a week is 15, Storage engines 16, and so on to the Google papers at 24.
  - Part IV is Chapters 25 to 39 (weeks 26 to 40). It gains three chapters: **28 Traffic spikes and live events** (spike test, load shedding, a concurrency limit, scaling ahead of a scheduled match: the owner's India v Pakistan cricket case), **33 Bookings and flash sales** (no oversell, holds that expire) and **34 Payments and ledgers** (double-entry ledger, transfers safe to retry, reconciliation).
  - Part V is Chapters 40 to 47 (weeks 41 to 48), Part VI (optional) 48 to 54 (weeks 49 to 62), and the new **Part VII, Low-level design in detail** (optional, last) 55 to 60 (weeks 63 to 68). Part VII's language is chosen when it is written.
  - Finish dates: Part II Apr 4, 2027; III Jun 27; IV Oct 10; V Dec 5, 2027; VI Mar 12, 2028; VII Apr 23, 2028.
  - Written chapters cite later chapters in only five places (Chapter 4: 16 and 21; Chapter 10: 18) plus the comment in `starters/ch10/notes.proto`; all were renumbered.
- 2026-12-16: **Jordan has no life** (YouTube, https://www.youtube.com/@jordanhasnolife5163/playlists) is a source like DDIA and AlgoMaster (owner). Cite its videos in Read alongside wherever they fit, by title, with `https://www.youtube.com/watch?v=<id>` links. Prefer the current series (Systems Design 2.0, Systems Design Questions 3.0, Deep Dives, Low Level Design); use the channel's deprecated 1.0 concepts and 1.0 and 2.0 questions only for topics the current series lacks. 23 videos went into Chapters 2, 4, 6, 8, 9, 10, 11 and 13, plus a Companions row in Start here. The map for later chapters is under "Jordan has no life: videos for later chapters" below.
- 2026-12-16: **Concurrency is a thread through batch 1** (owner): Chapter 14 teaches Node's event loop, a promise semaphore and `worker_threads`; Chapter 15 goroutines, mutexes, semaphores, deadlock and the race detector, and its lab adds an in-flight limit (load shedding, not Chapter 27's rate limiter); Chapter 16 an `RWMutex` and group commit. Later: Chapter 21 database deadlocks and 2PL; Chapters 22 and 23 distributed locks, leases and fencing tokens (which also keeps Chapter 8's lock-or-lease promise); Part VII's Chapter 57 thread pools, producer-consumer and memory shared between processes.
- 2026-12-17: **Memory shared between processes goes in Chapter 57** (owner), Part VII's concurrency chapter, beside its thread pool and producer-consumer queue: shared memory and `mmap` (in Node, `SharedArrayBuffer` and `Atomics` between `worker_threads`), memory ordering and the memory model. Chapter 15 keeps threads sharing memory inside one process. Cite AlgoMaster Operating Systems' [Shared Memory](https://algomaster.io/learn/operating-systems/shared-memory), [mmap and Memory-Mapped Files](https://algomaster.io/learn/operating-systems/mmap-and-memory-mapped-files) and [Memory Ordering, Barriers, and False Sharing](https://algomaster.io/learn/operating-systems/memory-ordering-and-false-sharing) (titles checked 2026-12-17). Contents row 57 now says so, in the wording the owner approved on 2026-12-17.
- 2026-12-16: **Design drills** (owner): HLD problems without a chapter of their own go into a matching chapter's Hard problems as talk-through designs, linked to AlgoMaster System Design Interviews and Jordan has no life: Uber and Yelp (geospatial) in 35, Google Docs (collaborative editing) in 31, top-K, leaderboards and the web crawler in 37, live video and live comments in 28, ticketing and auctions in 33, digital wallets and stock trading in 34, the distributed job scheduler in 9's interview practice, distributed locks in 22 and 23.
- 2026-12-16: The work log's columns are now "Evidence (kind only: change, doc, review)" and "Who saw it (role, not name)" (owner). The old names, "Evidence (CL, doc, thread)" and "Who saw it", invited internal details into a public repo.
- 2026-12-16: Cite AlgoMaster wherever it has relevant material, in any course or lesson, not only the ones the contents table names (owner). Start here's row 13 now also names its System Design Interviews lessons on Docker and Kubernetes.
- 2026-12-16: Chapter 12 may change Chapter 10's `listPage` SQL to fix the slowest query (owner). Results and signature stay the same, and every earlier test still passes. It's the one approved exception to "chapters are independent" so far.
- 2026-12-16: Docker is installed in Chapter 11, to run Grafana's `otel-lgtm` image, instead of Chapter 13 (owner). Chapter 13's Docker tests are opt-in, with `DOCKER_TESTS=1`, because they build an image (owner). Start here's contents row 13 now reads "AlgoMaster Operating Systems (containers); AlgoMaster System Design (load balancing)" (owner): AlgoMaster has no Docker or Kubernetes course, though its System Design Interviews course has "Docker Deep Dive" and "Kubernetes Deep Dive" lessons.

- 2026-12-16: Sentence length is a soft target: aim for 30 words, allow up to 50 (owner). It replaces the old hard limit of 25. No sentence in the book was over 50 at the time.
- 2026-12-16: The owner's personal details in this file and in the README stay as written, although the repo is public. The audit asked, and the owner chose to keep them.
- 2026-12-16: The repo is **public**. Never commit the DDIA PDF or any other copyrighted material. Keep internal Google details (system names, dashboards, bugs, people) out of `notes/`, including the work log.
- 2026-12-15: Part V (AI engineering) comes **after** Part IV, not alongside Parts II to IV. Done in the doc and in `book/`. Its chapter and week numbers changed on 2026-12-16: see the renumbering entry above.

## The owner's working preferences

- Before changing the book's structure, plan or numbering, explain the exact edits and wait for approval. Small fixes the owner asked for can go straight in.
- Every edit lands in both places: first the doc, then `book/` in the repo. The owner expects them to stay in sync.
- Write in batches of 2 or 3 chapters, and finish each batch completely, so a hard stop loses nothing. "Completely" means the doc, the starters, the exported `book/` files, the errata, the reference solutions and this file.
- Stop and ask at real decision points. When the owner says "wait, I have questions", do nothing until they've asked them.
- Be honest about what wasn't verified. Never say a step works unless it has run.
- Ask before anything destructive. This session's GitHub connection can't delete remote branches (it answers 403), so ask the owner to delete them.
- Hard problems and the Read alongside sections are mandatory. The owner chose them explicitly.
- **Chapters are independent** (owner, 2026-12-16). A new chapter adds new files, routes, store methods or optional parameters. It doesn't change an earlier route's behavior or response, an earlier store method, or an earlier test, and it doesn't replace earlier files. If a change to earlier work seems unavoidable, explain why and ask first.

## Git workflow

- Commit on a short-lived `claude/<topic>` branch, fast-forward `main` to it, and push both. The owner approved this. End each commit message with the attribution lines from the session's system reminder.
- The `reference-solutions` branch holds a working reference solution for every lab. **It is never merged into `main`**, so `main` stays spoiler-free.
  - Use it to check each new chapter's starting state, and to build the next chapter on working code.
  - Add each new chapter's solutions to it.
  - `solutions/README.md` on that branch explains how to run them.
  - Work on it in a separate worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`.

## Promises earlier chapters make about later ones

Keep these when writing those chapters:

- **Chapter 3** says Chapter 10 makes `POST` safe to retry with idempotency keys. Its Hard problem 3 keeps keys in memory and says Chapter 10 moves them to the database.
- **Chapters 1 and 3** say that Chapter 13 adds a supervisor that restarts crashed processes, and runs several identical copies behind a load balancer.
- **Chapter 4** says Chapter 16 returns to SSTables and LSM-trees, and Chapter 21 covers isolation and concurrent transactions.
- **Chapter 6:** login throttling is a hard problem there, and rate limiting proper is Chapter 27.
- **Chapter 7:** security logging is a hard problem there, and structured logs are taught in Chapter 11.
- **Chapter 5:** Hard problem 5 is a first pass at structured logs and says Chapter 11 does them properly. It keeps the old text line in a `message` field, so Chapter 3's log test still passes.
- **The Part II milestone:** the app survives a load test with sign-in, a cache, a background worker and metrics in place.
- **Labs promised in the contents table:**
  - 8, Caching: Redis cache-aside, measuring hit rate and p99 latency.
  - 9, Background jobs and queues: a worker on Redis Streams, with retries and idempotency.
  - 10, API design: pagination, idempotency keys, an OpenAPI spec and a small gRPC service.
  - 11, Observability: structured logs, metrics and traces with OpenTelemetry.
  - 12, Load testing: a k6 load test, then finding and fixing the slowest query.
  - 13, Containers: Dockerize the app and run three instances behind a load balancer.
- **Deferred by Chapters 8 to 10** (agreed 2026-12-16). Keep these out of Chapters 8 to 10, and pick them up in the chapter named:
  - Rate limiting goes in Chapter 27. Chapter 8 introduces Redis but builds no rate limiter.
  - Transaction isolation goes in Chapter 21. Chapter 10's concurrent idempotency keys rely on `INSERT ... ON CONFLICT` and only mention isolation.
  - Protobuf schema evolution goes in Chapter 18. Chapter 10 introduces protobuf and field numbers only.
  - Replicas under a supervisor go in Chapter 13. Chapter 8's stampede guard works within one process, and Chapter 9's worker is a second process. Chapter 13 runs both under a supervisor, with several copies.
- **Chapter 8** says guarding a stampede across processes needs a lock or a lease in Redis, and cites the memcache paper's leases. Chapters 22 and 23 build distributed locks, leases and fencing tokens; mention the stampede guard there.
- **Chapter 15** says rate limiting is Chapter 27, as distinct from its in-flight limit. Chapter 16 keeps Chapter 4's promise to return to SSTables and LSM-trees.
- **Chapters 20 to 22** (2026-12-17). Chapter 20 says Chapter 23 explains distributed transactions and why they cost, and consensus (Kafka's own protocol replacing ZooKeeper); its Hard problem 2 answer names causally consistent systems. Chapter 22 says Chapter 23 builds a lock service on consensus (with fencing; mention Chapter 8's stampede guard, as Chapter 22 does), explains logical clocks such as Lamport timestamps, and that Chapter 24 covers Spanner's TrueTime. Chapter 22's Hard problem 5 (a lock for a cron job) says Chapter 23 returns to it with consensus.
- **Chapter 42** runs pgvector in Docker on port 5442 (Start here's Lab setup), clear of Chapter 19's cluster on 5433 to 5435 (changed 2026-12-17).
- **Chapter 13**'s reading cites DDIA's "Shared-Nothing Architectures": Chapter 19 teaches shared-memory, shared-disk and shared-nothing architectures in its lesson (kept).
- **Chapters 17 to 19** (2026-12-17). Chapter 18 keeps Chapter 10's promise of protobuf schema evolution. Chapter 17 says Cassandra's `IF NOT EXISTS` uses Paxos, a consensus protocol, in Chapter 23. Chapter 19 says:
  - Chapter 20 is partitioning, and its partitions with their own leaders are where consistent-prefix anomalies appear (Hard problem 4's answer).
  - Chapter 22 explains why "slow" and "dead" look the same over a network, and continues Gossip Glomers with 3c to 3e, under network partitions.
  - Chapter 31 returns to CRDTs, in collaborative editing.
  - Chapter 17 says its tag counters sit in one partition, a hot spot, and that Chapter 20 is about hot partitions.
  - Structured logs and metrics go in Chapter 11. Chapter 8's cache stats and Chapter 9's queue depth become metrics there.
- **Kept in Chapters 11 to 13** (2026-12-16): every promise above that names Chapters 11 to 13. Chapter 11 builds structured logs with a `message` field, traces and metrics, with the cache stats and queue depth as metrics. Chapter 12 delivers the Part II milestone. Chapter 13 adds the supervisor and three copies behind nginx, and runs two workers.

## Editing the doc with the Claude Docs connector: pitfalls already hit

- **Inline code** can't contain a backtick or `${...}`: the parser reads `$...$` as math and refuses the whole edit. Keep every `$` (SQL parameters such as `$1`, Redis's `$` id) out of inline code; put it in a code block. Code blocks are fine.
- **Diagrams:** create the widget node first (`create` object node, engine widget, parent the tab's file), screenshot it, then embed it while filling its section (`<?claude block dia?>` with an `embed` chip). A widget nobody embeds isn't shown.
- **Widget code** can't use `top` as a variable name. Every typed `<text>` needs a literal `data-claude-text-id`. Take a screenshot after publishing, and fix overlaps.
- **Whole-block replaces** need `ifHash` plus `ifRev`, taken from the read or the ack that showed that block. For small changes, use a `find` target with `"as":"text"`. Add `"nth"` when the phrase repeats.
- **Answers and hints** go in `<details>` toggles, with the summary exactly `Answer` or `Hint N: ...`. The export turns them into bullets, and `tools/postprocess_book.py` turns them back. It only matches those two forms, so a normal bullet may start with the word "Answer".
- **Quoted starter code drifts.** Generate every code block that quotes a starter from the file itself, and diff each exported chapter against its draft before committing. When a quoted starter changes, `python3 tools/doc_code_ops.py CHAPTER.md FILE...` prints the find/replace ops for the doc; after exporting, `python3 tools/check_quotes.py CHAPTER.md=FILE ...` confirms each quote matches its file.
- **Find limits:** a `find` text can be at most 1,024 characters; split longer hunks. `"as":"text"` finds work inside code blocks and across lines, but can't add formatting. If any op in an update is refused, nothing in that update is applied: fix it and resend the whole call.
- **Locating blocks:** `read` with `{"kind":"search","text":"..."}` returns a block's id and hash. `{"kind":"view","parentId":"<list id>"}` shows a list's items, with any code blocks nested in them. To add a block, `insert` with `"side":"after"` a block id; that works inside list items and toggles.
- **A new chapter tab** nests under its Part tab with the next order: Chapter 14 is `b14` under Part II; Part III's tab gets order `b3`, and its chapters `b15` onwards. Also update:
  - the Part tab's chapter table (make the name a mention chip),
  - the "Written so far" line on Start here,
  - `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py`.
- **A widget screenshot** (`read` with `{"kind":"screenshot"}`) is also saved as a PNG under this session's `tool-results` folder; the result names the file. Copy it to `book/images/`.
- **A diagram drawn from rows** (`claude.Visualize`, such as a chart or a waterfall placed by data) exports as `*Chart: <title> (...)*`, not `*Diagram: ...*`; `postprocess_book.py` handles both.
- **Long chapters:** the connector imports only Word files and Google Docs, not Markdown. Write a chapter's draft in the scratchpad first, with `@@QUOTE path@@` lines for starter files (or `@@QUOTE path from "A" to "B"@@` for part of one; line ranges drift when the file changes) and `@@DIAGRAM name@@` where the diagram goes. Render it with `tools/render_draft.py`. Create the chapter tab with the title, the lead and one `pending` block per group of sections, then fill each with `tools/fill_payload.py RENDERED GROUP PENDING_ID [--diagram NODE_ID CAPTION]`, one or two sections per `update`. The export then diffs cleanly against the rendered draft.

- **Replacing found text:** a `find` can span several formatted runs (code, links, bold). Replace it `"as":"markdown"` to add or keep formatting; an `"as":"text"` replace of a span that crosses formatting flattens it, so keep text finds inside one run (check that the find text appears verbatim in the draft's markdown). New apostrophes and quotes in replacement text, in either mode, come back curly: export and straighten after every batch of edits.
- **Backslash escapes are decoded.** The connector turns a backslash-u escape (such as the one Go prints for `<`) into the character itself, in markdown and in `"as":"text"` alike, code included. The fix: send the escape with a placeholder letter after the `u` (or `x`), then remove the letter with a plain-text `find` op that carries no backslash; `tools/fill_payload.py` does this automatically. Diff every export against its draft to catch it.
- **Finds ignore quote style.** A find for a curly apostrophe can match a straight one earlier in the tab, so a second op on the "same" quote comes back `no_op`; target each curly quote with its unique neighbouring words instead. A find can't include a table's pipes or a list item's leading dash: find only the words inside the cell or item.
- **Widget labels** change with `update` on the widget node, `payload {"kind":"text","id":"<text id>","value":"..."}`, one label per call; a `{"code":...}` payload is refused. Bigger changes go through `draft` and `publish` (topic.diagram).
- **An update takes at most 64 ops.** Split longer edits into several updates. `tools/straighten_quotes.py EXPORT.md` prints one update that straightens every curly quote, each found by its unique neighbouring words (a bare quote can't be found reliably, because finds ignore quote style). `tools/doc_edits.py BASE.md EDITS.py OUT.md OPS.json` applies a list of edits to a chapter's text, writes the expected export, and builds the matching find/replace ops (and inserts after an anchor paragraph).
- **Finds in lists and tables:** a find can't include an ordered item's number (`3. `) any more than a bullet's dash, so drop it from the find and from the replacement. A `"as":"text"` replacement drops backticks: use markdown whenever the new text has formatting. Inserting a new paragraph needs a block id from a `search` read, and each read costs about 1,500 tokens, so prefer appending sentences to an existing paragraph.
- **Curly quotes creep in.** Text inserted through the connector (a table row as blocks, a cell, sometimes markdown) can come back from the export with `’` or `“ ”` where you typed straight quotes. The book uses straight ones. After every export, run `git diff -U0 book | grep '^+' | grep "[’“”‘]"`, and fix any hit in the doc with a `find` on the curly text.

## Sandbox notes

- **Postgres 16:** the binaries are in `/usr/lib/postgresql/16/bin`. The `postgres` user can't read the scratchpad, so keep its data under `/var/lib/postgresql`. Stop it when you're done.

    ```bash
    sudo -u postgres /usr/lib/postgresql/16/bin/initdb -D /var/lib/postgresql/lab-data -A trust -U postgres
    sudo -u postgres /usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/lab-data -o "-p 5432 -k /var/lib/postgresql" -l /var/lib/postgresql/lab-data/log start
    ```

    Then create the `notes_test` database and use `TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test`. Tests never write to `notes_test` itself: each test file connects to it and creates an empty `notes_test_<name>`.
- **Redis 7** (`redis-server`) is installed. Start it with `redis-server --port 6379 --save '' --appendonly no --daemonize yes --dir <scratchpad>`, stop it with `redis-cli shutdown nosave`. Tests use `TEST_REDIS_URL` (default `redis://localhost:6379`).
- **node-redis is v6.** `SET` takes `{ expiration: { type: 'EX', value } }` (the `EX` option is deprecated), `close()` replaces `quit()`, and `scanIterator` yields arrays of keys. Blocking reads (`XREADGROUP` with `BLOCK`) hold their connection, so the worker has its own client.
- **Outbound fetches from Node** (for example the Chapter 9 worker importing a real page) need `NODE_USE_ENV_PROXY=1` here. Sandbox only; never put it in the book.
- **DDIA references** were checked on 2026-12-16 against the owner's own first-edition PDF, which they uploaded to the session. O'Reilly's site answers 403 from here. When a new chapter cites DDIA (all of Part III will), ask the owner to upload the PDF again, read it from the upload with `pdftotext`, and never commit it or any extract of it. A section's page range runs to the page where the next section starts, or to the page before when the next section starts at the top of a page (applied from Chapter 20 on; earlier chapters weren't rechecked for that case).
- **Maelstrom** (v0.2.4, for Gossip Glomers): `https://github.com/jepsen-io/maelstrom/releases/latest/download/maelstrom.tar.bz2` downloads through the proxy, although GitHub's web pages answer 403. **buf** (v1.76.0): `GOBIN=<dir> go install github.com/bufbuild/buf/cmd/buf@latest`, with the Go prefix below.
- **A commit waiting for a synchronous standby** ignores `statement_timeout`; cancel it from another session with `pg_cancel_backend(pid)`, or a background task hangs.
- **k6** (v2.4.0): `curl -sSfLO https://dl.k6.io/deb/dists/stable/main/binary-amd64/k6-v2.4.0-amd64.deb && sudo dpkg -i k6-v2.4.0-amd64.deb`. GitHub's release pages answer 403 here. The `grafana/k6` image is also reachable through `mirror.gcr.io`.
- **pg_stat_statements:** `ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements'`, restart Postgres with `pg_ctl ... restart`, then `CREATE EXTENSION pg_stat_statements` in each database you query.
- **OpenTelemetry JS 3.x** (December 2026): `@opentelemetry/sdk-trace` replaced `sdk-trace-base` and `sdk-trace-node`, with a `TracerProvider` class; span processors take `{ exporter }`; `resourceFromAttributes` makes a resource. Read the installed `.d.mts` files rather than trusting memory.
- **The 4-core sandbox** runs Postgres, Redis, Grafana and k6 together, so load-test numbers near a knee vary a lot between runs: repeat them, and quote ranges.
- **YouTube** answers this sandbox with 429 and a CAPTCHA page after about 40 quick page loads (2026-12-16), and the block lasted at least 15 minutes. Don't try to get around it. To check that a video link works, the owner allowed the web fetcher to read YouTube's oEmbed endpoint, `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<id>&format=json`, which returns the title and channel for a public video. Watch pages give the fetcher only a footer, and answer 200 even for removed videos, so they prove nothing. Ask the owner before each new batch of YouTube checks.
- **Never `rm -rf` a path built from a shell variable.** A safety check blocks it. Use fresh directory names instead.
- **A session restart stops Postgres and Redis.** Start them again with the commands above.
- **Go:** prefix every Go command with `GOTOOLCHAIN=go1.27.5`; the toolchain and modules download from `proxy.golang.org` through the sandbox proxy with no workaround. gcc is installed, so `-race` works. The book targets Go 1.25 or later, which pgx v5.13 needs; the Chapter 15 reference also passes with Go 1.25.0.

## Jordan has no life: videos for later chapters

Chosen by title and playlist on 2026-12-16 (not watched). Check each with oEmbed before citing it. Chapter numbers are the new ones.

- **14** (LLD): Low Level Design, Cache `9wJgeze4esA`.
- **16** Storage engines: Hash Indexes `I1wQsY-Nh_k`, B-Tree Indexes `Z2OaqmxiH20`, LSM Tree + SSTable `ciGAVER_erw`, Indexes Concluded `QO7KTO-8RWM`, Column Oriented Storage `Zt7rqtJ3uWA`; Bloom Filters (1.0) `a5pesP6ezRM`.
- **17** Data models: SQL vs NoSQL `YgTLqO54UOA`, MongoDB vs. Cassandra `6bxin9cZL_w`, Cassandra deep dive `ddw7_fp05pU`, HBase vs Cassandra `ouxCE6ViVpw`, BigTable `x2MdvCTWh3o`, Graph Databases `Sdw_D-Gllac`, Facebook TAO `O3gv5eYfaWU`, DynamoDB `FeFYLKJQxTs`. These fill DDIA's gap on wide-column stores.
- **18** Encoding: Data Serialization Frameworks `E7Gk8etqkgU`.
- **19** Replication: Intro `FIPCDRRBGz4`, Stale Reads `Y29yuEoBmjM`, Single Leader `8h-a7TsXw28`, Multi Leader `tffuvQtiTwY`, Write Conflicts `sa4BJAFT8sU`, CRDTs `FG5Varj1Ows`, Leaderless `Jy4Cm2WEZVg`, Quorums `DAONthD50g0`, Summary `uvRcYQ8fdMs`; Amazon Aurora `AeZcCcc9bis`; Chain Replication (1.0) `fQvSKpeABxQ`; Merkle Trees (1.0) `FaTB91EQGzM`.
- **20** Partitioning: Introduction `Bt8ZMC_Yuys`, Consistent Hashing `z-xxLoJAfmY`, PostgreSQL Scaling: Citus `Fcb9bJnA9_c`.
- **21** Transactions: ACID `oGmxzUBCYtY`, Read Committed `oS60pr8H1e0`, Snapshot Isolation `Tgpa9TrxsfU`, Write Skew and Phantoms `eym48yrObhY`, Serial Execution `kN_rOaNZBng`, Two Phase Locking `gB7qazeSD3k`, SSI `4TAKYRzm_dA`, VoltDB `K-UXF8Y72X8`.
- **22** Faults and clocks (1.0 only): Unreliable Clocks `ax39W2blN00`, Fencing Tokens `1At8wV8fwp8`, Gossip Protocol `8dz0riI13j8`.
- **23** Consensus: Linearizable Databases `C_XLEeWUq3M`, Raft Leader Election `Al2JNJBGG30`, Raft Writes `FByzF2D_-KU`, ZooKeeper `F06tdYgcz_A`, Two Phase Commit `7DoT2sTGulc`, Spanner `YIaYoxqpE7E`, ZooKeeper vs Chubby `3S51y5OwbRQ`, KRaft `xP7YUk3lP7g`, Percolator `UkL1qYif6hE`, Megastore `bx-wLCfnkNY`; Distributed Locking (Questions 2.0) `Lp8oITg0MiI`.
- **24** Google papers (Deep Dives): GFS `haho0XAFoeY`, MapReduce `U4dQmL_zu5E`, BigTable `x2MdvCTWh3o`, Chubby `Sj8vo4YmUZI`, Spanner `BNK_JMYoPyc`, Dynamo `TtrmHQCGbb0`; extras Dremel `9AEkIg043Kc`, Mesa `cOUTsmpd8M0`, Photon `CXGY1Kxu65g`, Napa `EX3pB5XtNBA`.
- **25** Method: Systems Design 3.0 Is Here `A7xEG6smBAk`; Choosing a Database (1.0) `6GebEqt6Ynk`; Approaching Interview Questions (1.0) `IY2EPjShgc4`.
- **26** Service boundaries: Monolith vs Microservices `kDHb99gTByU`, Kafka: Perfect For Logs? `KGNlY7V9xA8`, Debezium `6VbRlQ0rL3I`.
- **27** Rate limiter: Design a Rate Limiter (Questions 2.0) `VzW41m4USGs`.
- **28** Traffic spikes and live events: Live Streaming, Twitch (Questions 2.0) `MWjQs9I7clo`; CDNs `h5YK640kwXY`.
- **29** IDs: URL Shortener `xFeWVugaouk`, PasteBin `V_yOcipUqUE` (Questions 3.0).
- **30** News feed: News Feed `qogwP78LzAk` and its Deep Dives `mT3y0k_0ZBQ`, Like Button `RLdh1vQsVIQ` (Questions 3.0).
- **31** Chat: Messenger/WhatsApp (3.0) `IbwgUJcGMnA`, Long Polling, WebSockets, SSE `fIwOd4PToAY`; drill: Google Docs (2.0) `YCjVIDv0zQY`.
- **32** Notifications: Notification Service (3.0) `IScGMqojqKE`.
- **33** Bookings: TicketMaster (2.0) `sMgxHf9AU_U`, eBay (2.0) `3aX-lC5_P1M`.
- **34** Payments: Payment Gateway (2.0) `rT4sS4l51PY`, Robinhood (2.0) `SAa6xFyATcw`, Stock Exchange (2.0) `dGYfpO3WJ1o`.
- **35** Search: Search Indexes `ty9DQhM32mM`, ElasticSearch `wmCWCVAl1Us`, Twitter Post Search (3.0) `D0g_zEsRPYw`, Typeahead (2.0) `MCKX3n4-UR4`; drills: GeoSpatial Indexes `9BewOp5Gaw8`, Yelp (3.0) `WLVnfPOQIfA`, Uber (3.0) `rUAdeHpCPq8` and `8wDRlS3vJvc`.
- **36** Media and CDN: CDNs `h5YK640kwXY`, Object Stores `0lO2zEHFoh4`, S3 in Practice `zplIwqWBhwg`, Dropbox (3.0) `Qi3Kzq_rlKQ`, Magic Pocket `i_400CkR0lk`, Netflix + YouTube (2.0) `43bB7oSn190`.
- **37** Batch and stream: Hadoop `ix88Zj0asjs`, MapReduce `lHp7M078nHo`, Batch Joins `gqxbQTVgdkI`, Spark `ZYTZ4JwRZqE`, Stream Processing `7PjPhgCoT9c`, Stream Joins `oiPCC8G6ufg`, Flink `fYO5-6Owt0w`, Ad Click Aggregator (3.0) `6TroztUV3f8`, Kafka Replication `330elaZHWbE`, Kafka Transactions `nKLjz1INBMA`; drills: Top K (2.0) `nQpkRONzEQI`, Web Crawler (2.0) `MdWvMX4J-Vc`.
- **39** Leading a design: [Design Doc Review] Introducing The Data Harness `tbp0-o9sUfQ`, Concurrent Writes Are Hard `66MXMbflNRI` (Personal Projects).
- **42** Vector search: Introduction To Vector Search `uiXi_-1JlZk`.
- **54** Recommendations: TikTok Monolith `8WVthsOAJgM`, Recommendation Engine (2.0) `QrZTmiZSRcw`.
- **55 to 60** (Part VII): the Low Level Design playlist: TicTacToe `Mw0fHf7d-38`, Cache `9wJgeze4esA`, Elevator System `4OjHA-BcJhw`, Parking Garage `-TSwjzJB74k`, Limit Order Book `nmYx6tQxtSs`, Air Traffic Controller `1chGrWLoK5E`.

## Pending for the owner (as of 2026-12-17)

- **Delete 11 merged branches** (this connection can't): `claude/ai-after-part-4`, `claude/amazing-hypatia-3xok35`, `claude/blissful-noether-wez5jk`, `claude/chapters-6-7`, `claude/docker-notes`, `claude/inspiring-bardeen-wu6bin`, `claude/lab-paths`, `claude/memory-update`, `claude/part2-prep`, `claude/project-brief`, `claude/sharp-cerf-43lo7j`. All are merged into `main`; keep `main` and `reference-solutions`.
- **Chapter 4 on a fresh Mac (found 2026-12-17, not fixed):** it also affects Chapter 16's psql script and Chapter 19's Step 1 and Break it 3 and 4, which call `psql` directly, and Start here's Lab setup row adds nothing to the PATH. Homebrew's `postgresql@16` is keg-only, so `createdb` and `psql` aren't on the PATH after `brew install postgresql@16` until the learner adds `$(brew --prefix postgresql@16)/bin` to it. Chapter 19's `cluster.sh` copes, but Chapter 4's commands may not. Ask the owner before changing Chapter 4.
- **Java on a fresh Mac (found 2026-12-17, not fixed):** Homebrew's `openjdk@21` is keg-only too, so `java` isn't on the PATH after `brew install openjdk@21`. Chapter 22's Lab section adds `$(brew --prefix openjdk@21)/bin` to the PATH; Start here's Lab setup row and Chapter 19's Hard problem 3 don't. Ask the owner before changing them.
- **Each new session:** upload the DDIA first-edition PDF, and approve the YouTube oEmbed checks for the batch's Jordan has no life videos.

## Repo layout and sync

- `tools/` holds `postprocess_book.py` (doc export to `book/`), `doc_edits.py` (edits to a chapter plus their doc ops), `check_quotes.py`, `doc_code_ops.py`, `sentence_lengths.py` and `build_state.sh` (rebuilds a chapter's starting state), plus the drafting tools used since batch 1: `render_draft.py` (turns `@@QUOTE ...@@` markers into code from the repo), `draft_sections.py` (lists or prints a rendered chapter's `## ` sections), `fill_payload.py` (builds the `update` that fills one pending block, embeds a diagram and protects backslash escapes) `straighten_quotes.py` (builds the updates that straighten curly quotes, 64 ops each) and `ddia_pages.py` (DDIA's chapter and page for a section, heading or phrase, from a text extract of the owner's PDF that stays in the scratchpad). Each script's docstring explains its use.
- `book/` is the Markdown export of the doc. After any doc edit:
  1. Export each changed tab with the Claude Docs `export` tool, as markdown. It saves a file.
  2. Run `python3 tools/postprocess_book.py EXPORTED.md book/<path>.md`. It turns toggle bullets back into `<details>` blocks and swaps `*Diagram: ...*` placeholders for images.
  3. For a new diagram, save a screenshot (a widget `read` of kind `screenshot`) under `book/images/`, and add it to `DIAGRAMS` in the script.
  4. Turn tab names into relative links, then commit.
- The next migration number is `005`. Test files live in `notes-app/test/*.test.mjs`. `npm test` runs one file at a time.
- `labs/` holds standalone labs. `notes-app/` is the Part I app, starting at Chapter 3. `starters/chNN/` holds files added when the learner reaches that chapter. `notes/` holds the owner's write-ups and work log.
- The owner works each chapter on a branch named `chNN` and opens a pull request. Claude reviews it like a senior backend engineer: run the tests, review the code, and give hints before answers.

## Progress

- Written: Start here, Part I (Chapters 1 to 5), Part II (Chapters 6 to 14) and Part III's Chapters 15 to 22. The Node app's 108 tests pass with the reference solutions: Part I 28, Ch 6 20, Ch 7 7, Ch 8 7, Ch 9 8, Ch 10 15, Ch 11 11, Ch 12 4, Ch 13 8, plus Ch 13's 4 Docker tests with `DOCKER_TESTS=1`. Chapter 14's lab has 22 tests, Chapter 15's Go service 19, Chapter 16's Go lab 12, Chapter 17's 11, Chapter 18's 14, Chapter 19's 11, Chapter 20's 17, Chapter 21's 12 and Chapter 22's 5.
- Chapters 11 to 13 had their fresh review on 2026-12-16 (one reviewer per chapter); every finding was reproduced and fixed, as logged in ERRATA. Part II is complete and reviewed.
- Part I had a fresh review on 2026-12-16 (three parallel reviewers); every finding was reproduced and fixed, as logged in ERRATA. Chapter 1's lab now has 5 tests, Chapter 2's 4.
- Batch 3 (Chapters 20 to 22) had its fresh review on 2026-12-17, one reviewer per chapter (76, 75 and 19 wrong implementations, plus 15 and 17 of the author's for Chapters 20 and 21); every finding was reproduced and fixed, as logged in ERRATA. Chapter 20's suite grew from 15 to 17 tests and Chapter 22's from 4 to 5 (`TestUniqueIDsInProcess`); Chapter 21 kept 12, with stronger checks. Its 14 Jordan has no life videos were checked through oEmbed.
- Batch 2 (Chapters 17 to 19) had its fresh review on 2026-12-17, one reviewer per chapter (48, 63 and 40 wrong implementations); every finding was reproduced and fixed, as logged in ERRATA. The test counts stayed 11, 14 and 11, with stronger checks; Chapter 19's suite now takes about 14 seconds.
- Batch 1 (Chapters 14 to 16) had its fresh review on 2026-12-16, one reviewer per chapter (40, 47 and 44 wrong implementations); every finding was reproduced and fixed, as logged in ERRATA. Chapter 14 gained 4 tests and Chapter 15 4; Chapter 16 kept 12, with stronger checks. On 2026-12-17 the owner asked about the mutants still accepted: Chapter 16 now fsyncs through `syncFile` and `syncDir`, which its tests record, and `readRecord` calls `testHook("read")`, so a missing fsync and a `Get` that unlocks before reading are caught every time.
- The whole book had a second audit on 2026-12-17: every lab re-ran with the counts above, all 24 tabs export identical to `book/`, 490 links and every quoted code block were checked, and four reading reviewers (one per part or half part) found errors and ideas left unexplained or left to DDIA. Every finding was reproduced and fixed, as ERRATA's correction row of 2026-12-17 lists, and the owner approved edits for the four questions it raised (see Decisions).
- Next: batch 4 is Chapters 23 and 24 (Consistency and consensus; Reading the Google papers). Every Part III chapter cites DDIA, so ask the owner to upload the PDF again in each new session. Java 21 is installed in the sandbox; Graphviz and gnuplot install with apt after `sudo apt-get update`. Part V (AI) comes after Part IV.
- Chapter 6 changed the app's contract: `createApp({ store, auth, ... })` requires `auth`, and tests that aren't about sign-in pass `fakeAuth()` from `test/helpers.mjs`. Store methods take `{ ownerId }`. Keep this in every later chapter's tests.
- Chapters 8 to 10 only added to the contract:
  - `createApp` takes optional `queue` (Ch 9) and `idempotency` (Ch 10) options. Without them, behavior is as before.
  - `createCachedStore(store, { redis })` (Ch 8) wraps any store; it spreads the store, so new store methods pass through, but a new write method must also invalidate.
  - Store methods added: `store.create` takes an optional `id` and rejects a duplicate with code `already_exists` (Ch 9); `store.listPage({ tag, limit, cursor, ...scope })` returns `{ notes, nextCursor }` (Ch 10). `list` is unchanged. The memory store has neither, so tests that need them use Postgres.
  - Routes added: `POST /imports` (202) and `GET /jobs/:id` (Ch 9). `GET /notes` pages only when sent `limit` or `cursor` (Ch 10).
  - `createAuth` also returns `userForToken(token)` (Ch 10). `loadConfig` gained optional `redisUrl` (Ch 8) and `grpcPort` (Ch 10).
  - Test helpers: `test/db.mjs` gives each Postgres test file its own database (Ch 4); `test/redis.mjs` gives each Redis test file its own key prefix (Ch 8).
  - From Chapter 8 on, chapters ship no replacement `server.mjs`; each chapter shows the lines to add.
- Chapters 11 to 13 added to the contract:
  - `createApp` takes an optional `telemetry` option, `{ tracer, meter, logger }` (Ch 11). Without it, the request log is Chapter 3's text line, exactly as before; with it, the same text is the JSON line's `message`, and the error handler calls `reportError`. `requestTelemetry` works on `res` `close`, not `finish`, so a request the client abandons still gets a span (`error.type: aborted`), a histogram point and a WARNING line.
  - `telemetry.mjs` (Ch 11) exports `createLogger`, `requestTelemetry`, `reportError`, `traceCalls`, `registerAppMetrics` and `DURATION_BUCKETS`; `otel.mjs` exports `startTelemetry({ serviceName, otlpEndpoint })`. Tests use `testTelemetry()` from `test/telemetry.mjs`, with in-memory exporters.
  - `queue.depth()` returns `{ waiting, pending, retrying, dead }` (Ch 11). `loadConfig` gained optional `otlpEndpoint`, from `OTEL_EXPORTER_OTLP_ENDPOINT` (Ch 11).
  - Migration `004_note_tags_by_tag.sql` adds an index on `note_tags (tag_id, note_id)`, and `listPage`'s SQL was rewritten, with the owner's approval (Ch 12). `load/` holds the seed script, the tag list and the k6 script.
  - `supervisor.mjs` (Ch 13) exports `supervise(...)` and runs as a program; `Dockerfile`, `.dockerignore`, `compose.yaml` and `deploy/nginx.conf` are new files. Chapter 13 changes no existing file.
- Chapters 14 to 16 changed nothing in the Node app:
  - Chapter 14 is a standalone Node lab in `labs/ch14-machine-coding/`.
  - Chapter 15 adds a Go module, `notes-app/go/` (module `notesgo`, pgx v5.13), which serves `GET /notes/{id}` from the same database, with an in-flight limit (`MAX_IN_FLIGHT`, default 64, 0 for none; 503 with `Retry-After: 1` after 100 ms). `main.go` exits 1 if it can't listen. Its parity test starts the Node app through `go/testdata/node-server.mjs`. `npm test` and its 108 tests are unchanged.
  - Chapter 16 is a standalone Go lab in `labs/ch16-kv/` (module `kv`, no dependencies).
- Chapters 17 to 19 changed nothing in the Node app either. Each is a standalone Go lab:
  - `labs/ch17-data-models/` (module `datamodels`: pgx v5.13, mongo-driver v2.11, cassandra-gocql-driver v2.2) stores Chapter 10's notes with comments in Postgres (`pg.go`, complete), MongoDB and Cassandra behind one `Store` interface. Its shape tests count queries, check that every Cassandra query names a partition and that every MongoDB query uses an index, and `TestCompare` prints calls and rows written per operation.
  - `labs/ch18-schema-evolution/` (module `evolution`: protobuf v1.36, protocompile v0.14) decodes the wire format by hand, checks two schemas for breaking changes (deleted message or field, changed type group, cardinality, JSON name), and evolves `old/notes.proto`, a copy of `starters/ch10/notes.proto`, into `new/notes.proto`.
  - `labs/ch19-replication/` (module `replication`: pgx v5.13) has `cluster.sh`, a lag meter (`Lag`, `MeasureLag`) and a read router with read-your-writes and monotonic reads, from LSNs.
- Chapters 20 to 22 changed nothing in the Node app either. Each is a standalone Go lab:
  - `labs/ch20-partitioning/` (module `partitioning`: pgx v5.13) has `Hash` (FNV-1a plus MurmurHash3's finalizer), `ModN`, a `Ring` of virtual nodes, `Slots`, `Ranges` that split, and a `Cluster` over shard databases with `Put`, `Get`, `ByTagLocal`, `ByTagGlobal` and `Rebalance` (copy, switch, then delete, so a failure partway loses nothing); its tests count the shards and statements each operation sends through a pgx tracer, and make a shard refuse a copy with a trigger. `cmd/moves` prints the table of keys moved.
  - `labs/ch21-transactions/` (module `transactions`: pgx v5.13) has `InTx` (retries 40001 and 40P01, including at `COMMIT`), `LikeAtomic`, `LikeLocked`, `Edit` (compare-and-set), `ShiftReport`, `GoOffCallSerializable`, `GoOffCallLocked`, `Pin` (per-plan `max_pins`: free 1, paid 3) and `Swap`. `cmd/anomalies` shows each bug on two connections, in schema `ch21_anomalies`.
  - `labs/ch22-faults/` (module `faults`: Maelstrom's Go library, `github.com/jepsen-io/maelstrom/demo/go`) has `UniqueIDs` and `NewBroadcast`, and `cmd/unique-ids` and `cmd/broadcast`. Its tests run Fly.io's exact commands for 2, 3c, 3d and 3e (3d and 3e share one run), read `results.edn` with a small EDN parser (tags such as `#jepsen.history.Op` skipped), fail a run with exceptions, and scan `history.txt` for a read that returns a value twice; `TestUniqueIDsInProcess` feeds 2,000 requests to one node in-process. The starter's broadcast is a 3b flood.
