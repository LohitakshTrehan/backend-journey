# From the Browser Down

Dec 15, 2026 · @Lohitaksh Trehan

This book turns an experienced frontend engineer into someone who can own a feature across the whole stack: backend, distributed systems, system design and AI. It runs about 62 weeks at 6 to 8 hours a week, plus 23 optional weeks of machine learning foundations and low-level design (the classes and functions inside one program). Every chapter ends in code you wrote and a note you can explain.

## How to use this book

Every chapter follows the same five steps, and a chapter counts as finished only when all five are done.

1. **Lesson.** The concept, explained starting from something a frontend engineer already knows.
2. **Lab.** A small project in the labs repo with tests that fail until you build the feature. You write the code yourself. Ask Claude for hints, not answers.
3. **Break it.** Commit your work first. Then overload it, kill a process or slow something down, and explain what you saw. `git restore .` puts your files back as you last committed them.
4. **Check.** Five questions. If you can't answer one in plain words, reread that part of the lesson.
5. **Write-up.** A one-page note in your own words, saved in the repo. This step is what stops rote learning.

Each chapter also has two sections beyond the lab. **Read alongside** lists the matching sections of *Designing Data-Intensive Applications* (DDIA), with their pages, AlgoMaster lessons and free sources (Companions, at the end of this page, introduces them). Its "Core, this week" list is part of the week, and "Go deeper" is for when you want more. **Hard problems** are tougher builds and puzzles, and they're where real depth comes from. Do at least one each week, and come back for the rest. Some of them change how the notes app answers, and later chapters' tests expect it as the lab left it. Build those on a branch of their own, such as `ch03-hard`, and don't merge it.

**Weekly rhythm (6 to 8 hours):** two sessions on the lesson and reading, two on the lab, and one short session on the write-up.

**At work.** Each chapter ends with a task in your real codebase. Those tasks add up to evidence for L6: backend changes you landed, design reviews you contributed to, and finally a cross-stack design you led. Keep a weekly log of them in `notes/work-log.md`, in general terms, as if the repo were public: no system names, links or people.

**When stuck,** comment on any paragraph in this doc and send it to Claude. The answer arrives in that thread. When a test fails and you can't see why, run that one test with its log on, as Chapter 3's lab shows, then open the next hint. Still stuck? Ask Claude for a hint, in a Claude Code session on your repo. Working through the repo, below, shows how to see a finished solution.

## Roadmap

![A cross-stack design by week 50, then AI engineering by week 62](images/roadmap.png)

Each part ends in a milestone you can demonstrate. Part III's names Gossip Glomers, Fly.io's free set of distributed systems challenges. The At work row turns each part into evidence at your job. The AI chapters come after Part IV.

## Timeline

At 6 to 8 hours a week, the core plan takes 62 weeks, the optional ML part 14 more, and the optional low-level design part 9 more. Dates assume you start on Monday Jan 4, 2027. Ask Claude to shift them for a different start date.

| Part | Chapters | Weeks | Hours in total | Finish by |
| --- | --- | --- | --- | --- |
| I · Behind the API | 1–5 | 1–5 | 33–42 | Feb 7, 2027 |
| II · Backend toolkit | 6–14 | 6–14 | 54–72 | Apr 11, 2027 |
| III · How systems scale | 15–24 | 15–26 | 75–95 | Jul 4, 2027 |
| IV · System design | 25–39 | 27–50 | 149–193 | Dec 19, 2027 |
| V · AI engineering | 40–48 | 51–62 | 78–100 | Mar 12, 2028 |
| VI · ML foundations, optional | 49–55 | 63–76 | 84–112 | Jun 18, 2028 |
| VII · Low-level design, optional | 56–61 | 77–85 | 56–74 | Aug 20, 2028 |

Expect launches, on-call weeks and holidays to cost a few weeks a year. If you fall behind, drop the Go deeper reading, and every Hard problem after the first, before you drop a write-up.

## Contents and progress

The book has 61 chapters in seven parts. Part V, AI engineering, comes after Part IV. Part VI, machine learning foundations, is optional and runs from week 63 to week 76. Part VII, low-level design in detail, is optional too and runs from week 77 to week 85. Each chapter has its own tab, and lists its own readings from DDIA, AlgoMaster and free sources. Update the Status column as you go.

**Tabs, in order:**

1. Start here: this tab
2. One tab per part, with its chapters nested under it. The core parts are [Part I · Behind the API](part-1-behind-the-api/README.md) (1 to 5), [Part II · Backend toolkit](part-2-backend-toolkit/README.md) (6 to 14), [Part III · How systems scale](part-3-how-systems-scale/README.md) (15 to 24), [Part IV · System design](part-4-system-design/README.md) (25 to 39) and [Part V · AI engineering](part-5-ai-engineering/README.md) (40 to 48). The optional ones are [Part VI · ML foundations](part-6-ml-foundations/README.md) (49 to 55) and [Part VII · Low-level design](part-7-low-level-design/README.md) (56 to 61).

The Lab column names many things you haven't met yet. That's expected: each chapter explains its own words where they first appear. In the Read alongside column, HPBN is *High Performance Browser Networking*, the SRE book is Google's *Site Reliability Engineering*, and LLD is low-level design.

| # | Part | Chapter | Lab | Read alongside | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | I | Following one request, from click to database | Time each phase of a request with curl; write a raw HTTP server | DDIA ch. 1, page 13-17; [HPBN](https://hpbn.co) ch. 1; AlgoMaster Computer Networks | Not started |
| 2 | I | Networking for people who know the Network tab | Write a client that does DNS, TCP, TLS and HTTP by hand, and time each step | DDIA ch. 8, page 277-287; HPBN ch. 2, 4 and 12; AlgoMaster Computer Networks | Not started |
| 3 | I | Your first API server | A notes API in Node with routing, validation and errors | [Google AIPs](https://google.aip.dev) 121 and 193; DDIA ch. 4, page 131-136; AlgoMaster API Design: HTTP Method Semantics, Error Response Design | Not started |
| 4 | I | SQL and relational databases | Schema, joins and indexes in Postgres; read EXPLAIN output; compare raw SQL with an ORM | [SQLBolt](https://sqlbolt.com); DDIA ch. 2, page 28-42, ch. 3, page 70-90, and ch. 7, page 222-232; AlgoMaster SQL Interview | Not started |
| 5 | I | Shipping it | Config, secrets, migrations and a CI pipeline; deploy the notes app | The Twelve-Factor App; DDIA ch. 4, page 111-112 and 129-131; AlgoMaster System Design: CI/CD Pipelines, Rolling Deployments | Not started |
| 6 | II | Authentication and authorization | Sessions, password hashing, sign-in with Google (OAuth 2.0 and OpenID Connect) and role checks | OWASP Password Storage and Session Management cheat sheets; AlgoMaster API Design: OAuth 2.0, OpenID Connect and Identity | Not started |
| 7 | II | Security essentials | Attack your own app with XSS, CSRF and SSRF, then fix each one | [OWASP Top 10](https://owasp.org/www-project-top-ten/); AlgoMaster API Design: OWASP API Security Top 10 Walkthrough | Not started |
| 8 | II | Caching | Redis cache-aside; measure hit rate and p99 latency | DDIA ch. 1, page 13-17, and ch. 11, page 452-453; AlgoMaster System Design: Caching Strategies, Cache Stampede | Not started |
| 9 | II | Background jobs and queues | A worker on Redis Streams with retries and idempotency | DDIA ch. 11, page 441-451 and 476-479, and ch. 4, page 136-139; AlgoMaster System Design: Message Queues, Dead Letter Queues | Not started |
| 10 | II | API design: REST, gRPC, GraphQL and protobuf | Pagination, idempotency keys, an OpenAPI spec and a small gRPC service | [Google AIPs](https://google.aip.dev); DDIA ch. 4, page 117-121 and 131-136; AlgoMaster API Design: API Pagination, Idempotency Keys, Introduction to gRPC | Not started |
| 11 | II | Observability | Structured logs, metrics and traces with OpenTelemetry | SRE book: Monitoring Distributed Systems; DDIA ch. 1, page 9-10 and 19-20; AlgoMaster System Design: Three Pillars of Observability | Not started |
| 12 | II | Load testing and finding bottlenecks | k6 load test; find and fix the slowest query | DDIA ch. 1, page 11-17 | Not started |
| 13 | II | Containers, scaling and how services run | Dockerize the app; run three instances behind a load balancer | DDIA ch. 1, page 17-18, Part II introduction, page 145-148, and ch. 8, page 274-277; AlgoMaster System Design Interviews: Docker, Kubernetes; AlgoMaster Operating Systems (containers); AlgoMaster System Design (load balancing) | Not started |
| 14 | II | Designing code: interfaces, patterns and async concurrency | Machine-code an LRU cache with TTLs and an async task pool with a concurrency limit, against tests | AlgoMaster LLD: design principles, patterns; Jordan has no life: Low Level Design (Cache); DDIA ch. 1, page 20-22 | Not started |
| 15 | III | Go in a week | Port one endpoint of the notes API to Go, with a concurrency limit | [A Tour of Go](https://go.dev/tour); AlgoMaster Go; DDIA ch. 4, page 129-136 | Not started |
| 16 | III | Storage engines | A log-structured key-value store with a hash index and compaction | DDIA ch. 3, page 70-103 | Not started |
| 17 | III | Data models: relational, document and wide-column | Model one app three ways and compare the queries each makes easy or hard | DDIA ch. 2, page 28-63, and ch. 3, page 95-103; AlgoMaster Backend: Databases (NoSQL) | Not started |
| 18 | III | Encoding and schema evolution | Evolve a protobuf schema without breaking old clients | DDIA ch. 4, page 112-139 | Not started |
| 19 | III | Replication | A Postgres primary and two replicas: measure lag, and route reads for read-your-writes and monotonic reads | DDIA Part II introduction, page 145-148, and ch. 5, page 152-191; [Gossip Glomers](https://fly.io/dist-sys) | Not started |
| 20 | III | Partitioning and consistent hashing | A consistent-hash ring, fixed slots and key ranges; notes sharded across Postgres databases, found by tag two ways, and rebalanced | DDIA ch. 6, page 200-216 | Not started |
| 21 | III | Transactions and isolation | Make five concurrency bugs happen in Postgres (a lost update, read skew, write skew, a phantom and a deadlock), then fix each | DDIA ch. 7, page 222-266; AlgoMaster SQL | Not started |
| 22 | III | Faults, clocks and networks | Gossip Glomers 2, 3c, 3d and 3e: unique IDs, and broadcast through network partitions with few messages | DDIA ch. 8, page 274-310; Gossip Glomers | Not started |
| 23 | III | Consistency and consensus | Gossip Glomers 4 and 5b: a counter and a Kafka-style log; a lock service on Raft, with fencing tokens; Raft itself as a hard problem | DDIA ch. 9, page 322-373; [MIT 6.5840](https://pdos.csail.mit.edu/6.824/) | Not started |
| 24 | III | Reading the Google papers | One-page summaries of GFS, MapReduce, Bigtable, Chubby, Spanner and Dynamo; Spanner's TrueTime and commit wait in Go | The papers themselves; DDIA ch. 3, page 76-79, ch. 5, page 177-191, ch. 6, page 202-203, ch. 8, page 291-295, ch. 9, page 370-373, and ch. 10, page 397-403 and 417-418 | Not started |
| 25 | IV | A method for system design | A tested estimator for traffic, storage and servers, checked against Chapter 12's k6 numbers; a worked estimate for your own product | DDIA ch. 1, page 10-18; AlgoMaster System Design Interviews: answering framework, capacity estimation | Not started |
| 26 | IV | Service boundaries: monoliths, microservices and events | Split the notes app with an outbox, a relay and a history service: on Redis Streams, then Kafka, then change data capture | DDIA ch. 4, page 131-139, and ch. 11, page 441-457; AlgoMaster Microservices and Kafka | Not started |
| 27 | IV | Rate limiter | A token bucket and a sliding-window counter as Redis Lua scripts, in middleware that three app copies share | DDIA ch. 7, page 242-246 and 252-256; SRE book: Handling Overload; AlgoMaster System Design and API Design: Rate Limiting | Not started |
| 28 | IV | Traffic spikes and live events | Spike-test the Chapter 13 stack, then add a concurrency limit with priorities, and a scaler that scales up before a scheduled match and down after it | DDIA ch. 1, page 13-18; SRE book: Handling Overload, Addressing Cascading Failures; AlgoMaster System Design Interviews: traffic spikes, live comments | Not started |
| 29 | IV | IDs and a URL shortener | A Snowflake-style ID generator in Go, with worker IDs leased from Redis | DDIA ch. 9, page 343-348, ch. 8, page 288-289 and 295-299, and ch. 6, page 203-205; AlgoMaster System Design Interviews: Generating Unique IDs, Design URL Shortener | Not started |
| 30 | IV | News feed and fan-out | Fan-out on write and on read behind one interface, on Postgres and Redis, measured on a follower graph with a celebrity of 100,000 followers | DDIA ch. 1, page 11-13, ch. 11, page 461-462, and ch. 12, page 509-511; AlgoMaster System Design Interviews: Fanning Out Updates, Design Facebook News Feed | Not started |
| 31 | IV | Chat and realtime | WebSocket chat on two servers joined by Redis pub/sub: a gapless sequence per conversation in Postgres, presence from heartbeats, and a client that resends and drops repeats | DDIA ch. 12, page 512-513, and ch. 11, page 445-446 and 449; HPBN ch. 17; AlgoMaster System Design Interviews: Pushing Real-time Updates, Design WhatsApp | Not started |
| 32 | IV | Notifications | A notifications service for the notes app: tag watches, fake email, SMS and push providers that fail on cue, retries with backoff, deduplication, quiet hours and a dead-letter queue | DDIA ch. 11, page 441-446 and 478, and ch. 12, page 517-519; AlgoMaster System Design Interviews: Design a Scalable Notification Service; AlgoMaster System Design: Dead Letter Queues | Not started |
| 33 | IV | Bookings and flash sales | 1,000 Go buyers race for 100 seats in Postgres: reproduce the oversell, fix it with a row lock, a conditional update and a unique constraint, hold seats that expire, and gate a flash sale with a Redis counter | DDIA ch. 7, page 242-251, and ch. 12, page 521-524; AlgoMaster System Design Interviews: Preventing Double Booking, Design Flash Sale System | Not started |
| 34 | IV | Payments and ledgers | A double-entry ledger in Go whose transfers are safe to retry, card top-ups through a fake provider whose webhooks come late, twice and out of order, and reconciliation against its settlement file | DDIA ch. 12, page 516-519, and ch. 11, page 460-461; AlgoMaster System Design Interviews: Design Payment System, Design Digital Wallet Service | Not started |
| 35 | IV | Search and autocomplete | An inverted index with BM25 ranking and a prefix-tree autocomplete, in Go; then a search service for the notes app on Postgres full-text search, fed by events | DDIA ch. 3, page 78-79 and 88, and ch. 11, page 452-453 and 455; AlgoMaster System Design: Full-Text Search Engines; AlgoMaster System Design Interviews: Search and Typeahead | Not started |
| 36 | IV | Media upload and CDN | Resumable uploads straight to S3-compatible storage, a thumbnail worker, and a caching edge with signed URLs | HPBN ch. 10; DDIA ch. 10, page 397-398, and ch. 6, page 204; AlgoMaster System Design: Content Delivery Network (CDN), Object Storage | Not started |
| 37 | IV | Batch and stream processing | A MapReduce and a stream processor built in Go, then the same jobs in Spark and Flink | DDIA ch. 10, page 399-403 and 414-423, ch. 11, page 465-472 and 476-479, and ch. 12, page 494-498; AlgoMaster System Design: Batch vs Stream Processing, MapReduce, Streaming Engines | Not started |
| 38 | IV | Reliability and operations | Timeouts, retry budgets, a circuit breaker and bulkheads; an SLO with burn-rate alerts; an outage and its postmortem | DDIA ch. 1, page 6-17, and ch. 8, page 277-287; SRE book: Service Level Objectives, Postmortem Culture; SRE workbook: Alerting on SLOs; AlgoMaster System Design: Circuit Breaker Pattern, Bulkhead Pattern | Not started |
| 39 | IV | Leading a design at Google | A design-doc kit, a reviewed practice design and timed design drills; then your real cross-stack design doc | DDIA ch. 12, page 490-494 and 516-520; Malte Ubl: Design Docs at Google; AlgoMaster System Design Interviews: Answering Framework, Expectations by Experience Level | Not started |
| 40 | V | How LLMs work, for engineers | A byte-level BPE tokenizer, sampling, a token budget and cost, in Node; then tokens, speed, memory and thinking measured on three local models | AlgoMaster AI Engineering: Tokenization, How LLMs Generate Text, Understanding LLM Parameters | Not started |
| 41 | V | Calling models from a backend | A route that streams answers about a note: the key on the server, retries, a breaker, cancellation, and a daily budget in Postgres | DDIA ch. 4, page 131-136, and ch. 8, page 281-284; AlgoMaster AI Engineering: Streaming and Conversation Management, Rate Limiting and API Management | Not started |
| 42 | V | Embeddings and vector search | A vectors service on pgvector, fed by events: exact search against HNSW, then hybrid search with BM25 | DDIA ch. 3, page 87-88; AlgoMaster AI Engineering: What Are Embeddings?, Vector Databases | Not started |
| 43 | V | RAG pipelines | This book and your write-ups as chunks, a cross-encoder re-ranker, no answer without evidence, and answers whose citations are checked | DDIA ch. 11, page 452-453, and ch. 12, page 490-494; AlgoMaster AI Engineering: What is RAG?, RAG with Citations and Grounding | Not started |
| 44 | V | Evals | 53 questions with gold passages: recall, MRR and nDCG, a judge model checked against your labels with Cohen's kappa, a regression gate, and three models compared | DDIA ch. 1, page 13-17; AlgoMaster AI Engineering: Evaluating RAG Systems | Not started |
| 45 | V | Prompting, RAG or fine-tuning? | Compare a prompt, a long prompt, RAG and a LoRA fine-tune on two tasks: answering from the book, and turning a note into JSON | DDIA ch. 12, page 490-494; AlgoMaster AI Engineering: What is RAG?, Anatomy of an Effective Prompt | Not started |
| 46 | V | Tool use and agents | An agent that calls your notes API, and an MCP server for the same tools | DDIA ch. 7, page 242-246, ch. 12, page 516-520; AlgoMaster AI Engineering: What are AI Agents?, What is MCP? | Not started |
| 47 | V | Shipping AI features | Guardrails, grounding, fallbacks, a staged rollout and streaming UX; pitch one for your product | DDIA ch. 12, page 536-543; AlgoMaster AI Engineering: Structured Output from LLMs, Defending Against Prompt Injection | Not started |
| 48 | V | Serving models at scale | A model server's scheduler on simulated time: fixed, then continuous batching, with the KV cache in blocks; then the GPUs a million people need | DDIA ch. 1, page 13-17; AlgoMaster AI Engineering: Self-Hosting LLMs with vLLM and Ollama, LLM Latency Optimization Techniques | Not started |
| 49 | VI, optional | Just enough math for ML: gradients, least squares and softmax | Gradients by hand, checked numerically; least squares in closed form and by batch, mini-batch and stochastic gradient descent; softmax and cross-entropy, in NumPy | 3Blue1Brown, Essence of linear algebra; AlgoMaster Python: NumPy Basics; AlgoMaster animations: Gradient Descent | Not started |
| 50 | VI, optional | The ML workflow: data, features and evaluation | A spam classifier: TF-IDF and logistic regression from scratch, then scikit-learn, judged by precision and recall, with planted leaks to find | [Google ML Crash Course](https://developers.google.com/machine-learning/crash-course); AlgoMaster ML System Design: Offline Model Evaluation and Data Leakage, ML Metrics | Not started |
| 51 | VI, optional | Classic models: regression, trees and boosting | A decision tree and gradient boosting from scratch on California house prices, against scikit-learn; k-means from scratch | Google's Decision Forests course; AlgoMaster ML System Design: Common ML Algorithms and When to Use Each, Ensembles | Not started |
| 52 | VI, optional | Neural networks from scratch | An autograd engine on numbers, then on arrays; a small network trained on handwritten digits, checked against PyTorch | Andrej Karpathy, Neural Networks: Zero to Hero; AlgoMaster animations: Neural Network, Backpropagation | Not started |
| 53 | VI, optional | Deep learning with PyTorch | A convolution in NumPy, forward and backward; a CNN on CIFAR-10 in PyTorch with augmentation, a warmup-then-cosine schedule and checkpoints that resume exactly | CS231n, Convolutional Neural Networks; AlgoMaster ML System Design: Data Sampling and Augmentation, Hyperparameter Tuning | Not started |
| 54 | VI, optional | Transformers from the inside | Attention in NumPy, then a tiny transformer trained on this book, by characters and with Chapter 40's BPE, generating with Chapter 40's sampler and a KV cache | Andrej Karpathy, Let's build GPT; AlgoMaster AI Engineering: Transformer Architecture and Self-Attention; AlgoMaster animations: Self Attention, KV Cache | Not started |
| 55 | VI, optional | Ranking, recommendations and ML in production | A MovieLens recommender: candidates from BPR and two towers, a gradient-boosted ranker, served by FastAPI over a SQLite feature store, with drift checks | DDIA ch. 10, page 411-414, and ch. 11, page 452-453, 465-468 and 472-476; [Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml); AlgoMaster ML System Design: Multi-Stage Ranking, Two-Tower Model, Feature Stores | Not started |
| 56 | VII, optional | Objects, interfaces and SOLID | Split a tangled class into small parts behind interfaces, with tests | AlgoMaster LLD: one lesson per SOLID principle, Composition, Coupling and Cohesion, DRY, KISS, YAGNI and Law of Demeter; practice: Refactor Order Processing | Not started |
| 57 | VII, optional | Design patterns that earn their place | A notification sender built with strategy, observer and decorator | AlgoMaster LLD: Strategy, Observer, Decorator, Builder and Factory Method patterns, Choosing the Right Design Patterns, Design Notification System | Not started |
| 58 | VII, optional | Concurrency for machine coding | A thread pool and a producer-consumer queue, tested under load; then a ring buffer in memory shared between processes, kept correct by acquire and release and the memory model | AlgoMaster Concurrency Interview: Condition Variables, Producer-Consumer Pattern, Thread Pool Pattern, Deadlock, Virtual Threads, Java Memory Model; AlgoMaster Operating Systems: Shared Memory, mmap and Memory-Mapped Files, Memory Ordering, Barriers, and False Sharing | Not started |
| 59 | VII, optional | Machine coding: state machines | An elevator and a vending machine, 90 minutes each | AlgoMaster LLD: How to Approach Machine Coding Interviews, State Design Pattern, Design Elevator System, Design Vending Machine; Jordan has no life: Elevator System | Not started |
| 60 | VII, optional | Machine coding: bookings and money | A parking lot, movie booking for many buyers at once, and Splitwise in cents, 90 minutes each | AlgoMaster LLD: Design Parking Lot, Design Movie Ticket Booking System, Design Splitwise; AlgoMaster Concurrency Interview: Design Ticket Booking System; Jordan has no life: Design A Parking Garage | Not started |
| 61 | VII, optional | Machine coding: infrastructure classes | A rate limiter class, a logger, pub-sub and a task scheduler, then a timed mock interview | AlgoMaster LLD: Rate Limiter, Design Logging Framework, Design Pub Sub System, Design a Task Scheduler; AlgoMaster Concurrency Interview: Design Thread-Safe Rate Limiter, Design Multithreaded Pub-Sub System, Design Task Scheduler with Dependencies | Not started |

## Lab setup

Labs run on a personal laptop under a personal GitHub account, not on a corp machine. Check Google's policy on personal projects before making anything public. Install each tool when you reach its chapter, not all on day one. That chapter explains it.

The commands use [Homebrew](https://brew.sh), a package manager for macOS. `brew link --force` puts a versioned package's commands on your PATH, so the terminal finds them. `brew services start` runs a server in the background, now and at every login.

| Tool | Needed from | Install on macOS (Homebrew) |
| --- | --- | --- |
| Node 22, git and `gh`, GitHub's command-line tool | Chapter 1 | `brew install node@22 git gh && brew link --overwrite --force node@22` |
| Postgres 16 | Chapter 4 | `brew install postgresql@16 && brew link --force postgresql@16 && brew services start postgresql@16` |
| Google Cloud's command-line tool, `gcloud` | Chapter 5 | `brew install --cask gcloud-cli`, then Chapter 5's Step 5, which also needs a free [Neon](https://neon.tech) account and a Google Cloud project with billing on |
| Redis 7 or later | Chapter 8 | `brew install redis && brew services start redis` |
| Docker (Docker Desktop or Colima) | Chapter 11 | `brew install colima docker docker-compose docker-buildx && colima start`, then Chapter 11's plugin step |
| k6 | Chapter 12 | `brew install k6` |
| Go 1.25 or later | Chapter 15 | `brew install go` |
| Java 21, Graphviz, gnuplot (for Gossip Glomers) | Chapter 19 (Hard problems; labs from Chapter 22, and Part VII) | `brew install openjdk@21 graphviz gnuplot && brew link --force openjdk@21` |
| Ollama, and about 14 GB of models | Chapter 40 | `brew install ollama && brew services start ollama`, then Chapter 40's downloads |
| Postgres with pgvector | Chapter 42 | Nothing to install: Chapter 42 runs it in Docker, from its `compose.vectors.yaml` |
| Python 3.12 and uv | Chapter 45 and Part VI | `brew install python@3.12 uv` |
| A free GPU notebook (Kaggle or Google Colab) | Chapter 45, Chapter 48, and Chapters 53 and 54 when a run is too slow on the Mac | Nothing to install: a free [Kaggle](https://www.kaggle.com) account, or [Colab](https://colab.research.google.com) |
| Maven 3.9 or later | Part VII (Chapter 56) | `brew install maven`, then point Maven at Java 21, as the note below the table shows |

After each install, open a new terminal and check the tool. `node -v` should print a version that starts with `v22`, `psql --version` 16, `redis-cli ping` `PONG`, `go version` 1.25 or later and `java -version` 21. If `node -v` prints another version, `which -a node` lists every Node on your PATH. A version manager such as nvm is the usual cause: with nvm, run `nvm install 22 && nvm alias default 22`.

Homebrew may print two warnings about `node@22` that you can ignore: that it's deprecated, and that it's already linked. Node 22 gets security fixes until April 30, 2027. Homebrew stops installing it that October, but the copy you have keeps working. `--overwrite` is for a Mac that already has Homebrew's plain `node`: without it, the link stops halfway and leaves you with no `node` at all.

Homebrew's Maven runs on Homebrew's newest Java, not Java 21. Before Part VII, add this line to `~/.zshrc`, open a new terminal, and check that `mvn -v` names Java 21:

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
```

On Linux, use your package manager's packages, whose names may differ (Java 21 is `openjdk-21-jdk` on Debian and Ubuntu), and point `JAVA_HOME` at Java 21 only if `mvn -v` names another Java.

## Before each chapter

Find your chapter here before you start it. **Install first** lists what's new, with the commands in the table above. A chapter's own packages, such as npm's, come with its lab's first commands. **Have running** is what must be up for its tests, or for the runs its lab asks for. **Builds on** is the chapter whose code it continues, so finish that one first. "Alone" means that you can do the lab at any time.

| Chapter | Install first | Have running | Builds on |
| --- | --- | --- | --- |
| 1 and 2 | Node 22, git and `gh` | Nothing | Alone |
| 3 | Nothing new | Nothing | Alone: it starts the notes app |
| 4 | Postgres 16 | Postgres | Chapter 3 |
| 5 | For Step 5: `gcloud`, and accounts at Neon and Google Cloud | Postgres | Chapter 4 |
| 6 and 7 | Nothing new | Postgres | The chapter before |
| 8 | Redis | Postgres and Redis, as for every notes app chapter from here on | Chapter 7 |
| 9 and 10 | Nothing new | Postgres and Redis | The chapter before |
| 11 | Docker | Postgres, Redis and Docker | Chapter 10 |
| 12 | k6 | Postgres, Redis and Docker | Chapter 11 |
| 13 | Nothing new | Postgres, Redis and Docker | Chapter 12 |
| 14 | Nothing new | Nothing | Alone |
| 15 | Go | Postgres | Chapter 13 |
| 16, 18 and 24 | Nothing new | Nothing | Alone |
| 17 | Nothing new | Postgres and Docker | Alone |
| 19 | Nothing new, except for Hard problem 3 | Nothing: the lab starts three Postgres servers of its own | Alone |
| 20 and 21 | Nothing new | Postgres | Alone |
| 22 and 23 | Java 21, Graphviz and gnuplot | Nothing | Alone |
| 25 | Nothing new | Postgres and Redis | Chapter 13, whose app it measures |
| 26 | Nothing new | Postgres and Redis, and Docker in its second week | Chapter 13 |
| 27 and 28 | Nothing new | Postgres, Redis and Docker | The chapter before |
| 29 | Nothing new | Redis | Alone |
| 30, 31 and 33 | Nothing new | Postgres and Redis | Alone |
| 32 | Nothing new | Postgres and Redis | Chapter 28 |
| 34 | Nothing new | Postgres | Alone |
| 35 | Nothing new | Postgres and Redis | Alone in its first week, then Chapter 32 |
| 36 | Nothing new | Postgres, Redis and Docker | Chapter 35 |
| 37 | Nothing new | Docker | Alone |
| 38 | Nothing new | Postgres, Redis and Docker | Chapter 36 |
| 39 | Nothing new | Nothing | Chapter 25, whose checker it runs |
| 40 | Ollama and its models | Ollama, for the experiments | Alone |
| 41 | Nothing new | Postgres and Redis, and Ollama to try it on a real model | Chapter 38 |
| 42 to 44 | Nothing new | Postgres, Redis, Docker and Ollama | The chapter before |
| 45 | Python 3.12 and uv | Postgres, Redis, Docker and Ollama | Chapter 44 |
| 46 and 47 | Nothing new | Postgres, Redis, Docker and Ollama | The chapter before |
| 48 | Nothing new | Ollama, for its last step | Alone |
| 49 to 55 | Python 3.12 and uv, if you skipped Chapter 45 | Nothing | Alone |
| 56 to 61 | Maven, and Java 21 if you skipped Chapter 22 | Nothing | Alone |

When a test fails with `connect ECONNREFUSED`, something in the third column isn't running. The number after the address is the port, and it says which: 5432 is Postgres, 6379 is Redis, 5442 is Chapter 42's Postgres and 11434 is Ollama. After a restart, Homebrew's services come back when you log in. Docker doesn't, if you use Colima: run `colima start`, then the chapter's own `docker` command.

## Working through the repo

**The labs repo** is [LohitakshTrehan/backend-journey](https://github.com/LohitakshTrehan/backend-journey). Every starter file and test in the labs is already there: `labs/` for the standalone labs (Chapters 1, 2, 14, 16 to 25, 29 to 31, 33 to 35, 37, 39, 40 and 48 to 61), `notes-app/` from Chapter 3 on, and `starters/` for the files each later chapter adds. The book itself is in `book/` as Markdown.

**Get it once.** The repo is private, so GitHub shows a 404 page until you sign in. When `gh auth login` asks, choose GitHub.com, HTTPS and the web browser, sign in with your personal account, and say yes to authenticating Git too. Run this in the folder where you keep code:

```bash
gh auth login
gh repo clone LohitakshTrehan/backend-journey
cd backend-journey/labs/ch01-raw-http
node --test
```

The last command runs Chapter 1's tests. All five fail, and that's right: your laptop is ready, and the server is yours to write.

**Which branch is which.** You work on a branch of your own for each chapter, and never need to switch to anyone else's:

| Branch | What it holds | What you do with it |
| --- | --- | --- |
| `main` | The book, the starters, the tests, and every chapter you've merged | Pull it before each chapter, because corrections to the book arrive here. Don't commit to it directly |
| `ch01`, `ch02` and so on | Your work on one chapter | Make it when you start the chapter, and stay on it until you merge it |
| `ch03-hard` and the like | A Hard problem that later chapters' tests don't expect | Keep it, and don't merge it |
| `reference-solutions` | A finished, tested solution for every lab | Don't switch to it or merge it. The command below shows you one chapter at a time |
| `claude/...` | Leftovers from the sessions that wrote this book | Ignore them |

**Each chapter is a branch.** The `backend-journey` folder is what the book calls the repo root. Start each chapter there, from an up-to-date `main`:

```bash
git switch main
git pull
git switch -c ch01
```

Stay on that branch until you merge it. The book is there too, in `book/`, with the same text as this doc, so read whichever you like. Then run the lab's first commands. Each chapter says how many of its tests fail at the start. If you see a different number, something listed under Before each chapter isn't installed or running, or the chapter it builds on isn't finished.

When the chapter is done, commit the lab and your write-up, `notes/ch01.md`, push the branch and open a pull request:

```bash
git add -A
git commit -m "Chapter 1"
git push -u origin ch01
gh pr create --fill
```

Then ask Claude, in a Claude Code session on the repo, to review the pull request: it runs the tests and reads your code. When you're happy with it, `gh pr merge --merge` merges it. Merge each chapter before you start the next, because from Chapter 3 on, most chapters build on the last one's code.

**See the solution from your own branch.** The solutions branch keeps the notes app as it stands after Chapter 47, so switching to it for Chapter 4 would show you code from forty chapters ahead. Ask for one chapter instead, from the repo root:

```bash
node tools/solution.mjs 4
```

It puts Chapter 4's finished code in `.solutions/ch04/`, a folder that git ignores, and lists the files you write in that chapter. It also prints a command that compares one of them with yours, line by line. A solution is one good answer, not the only one: if your tests pass and you can explain the differences, keep yours.

Look at it after your own tests pass. When you're stuck, open the chapter's hints first, then ask Claude for another. In Chapters 57, 59, 60 and 61 the solution includes the sealed follow-ups, so finish those before you look.

**Stuck for good, or skipping a chapter?** Take the finished code and go on. Commit your own work first, then copy the solution over it, from the repo root:

```bash
git add -A
git commit -m "Chapter 4, as far as I got"
node tools/solution.mjs 4
cp -R .solutions/ch04/. .
git diff
```

The last command shows what the solution did that yours didn't. Put that in your write-up, because it's the part you hadn't learned yet. In a notes app chapter, run `npm install` and `npm test` in `notes-app/` too: every test should pass. To start at a later chapter, take the solution of the one it builds on, and run the setup commands of the labs you skipped, such as Chapter 4's `createdb`.

## Companions

This book is the path through the material. The resources below fill in depth. Use one resource per topic, and treat the rest as checklists.

| Resource | Role in this book |
| --- | --- |
| *Designing Data-Intensive Applications* (Kleppmann) | Part III's companion. Parts I and II read some of its sections too, from week 1, and Parts IV and V and Chapter 55 cite it where it fits. Each chapter explains the ideas itself and cites the pages to read alongside. Chapter and page numbers follow the first edition. |
| [AlgoMaster](https://algomaster.io) roadmaps: [Backend](https://algomaster.io/roadmaps/backend), [Full-Stack](https://algomaster.io/roadmaps/fullstack), RAG, Generative AI, Machine Learning, Deep Learning | The roadmaps work as checklists. For the lessons themselves, each chapter's Read alongside section links specific lessons from whichever AlgoMaster course fits, from Computer Networks and API Design to Operating Systems, Go, System Design Interviews, ML System Design, AI Engineering, Low Level Design and Concurrency Interview, plus its animations and newsletter articles. |
| [Jordan has no life](https://www.youtube.com/@jordanhasnolife5163/playlists) (YouTube) | Free videos by an ex-Google engineer. Systems Design 2.0 covers most of DDIA's topics in 10-minute videos, for Part III. Deep Dives explains one paper or system per video, including all six papers in Chapter 24. Systems Design Questions 3.0 works through interview problems, for Part IV. Low Level Design, six episodes from tic-tac-toe to an air traffic controller, is for Part VII. Each chapter's Read alongside links the videos that fit it. |
| [Stanford CS329Z, Engineering AI Agents](https://cs329z.stanford.edu/) | The companion for Part V. A Stanford course from fall 2026, with public slides and lecture videos on LLMs, RAG, tool use, agents, memory, evaluation and safety. Each Part V chapter names the lectures to watch. |
| [roadmap.sh](https://roadmap.sh) Backend, System Design and AI Engineer | Checklists. Tick off topics; don't read them start to finish. |
| [fanout.sh system design course](https://fanout.sh/system/overview) | Its free module list shaped the Part IV topics. You don't need the paid tier. |
| [High Performance Browser Networking](https://hpbn.co) | Free. The bridge from the browser to the network, for Parts I and IV. |
| [SQLBolt](https://sqlbolt.com) | Free interactive SQL lessons for Chapter 4. |
| [OWASP Top 10](https://owasp.org/www-project-top-ten/) | The standard list of web security risks, for Chapter 7. |
| [Google AIPs](https://google.aip.dev) | Google's public API design rules, for Chapters 3 and 10. |
| [Google SRE book](https://sre.google/sre-book/table-of-contents/) | Free. Releases, monitoring, overload, SLOs and postmortems, for Chapters 5, 9, 11, 15, 25, 27, 28 and 38. |
| [A Tour of Go](https://go.dev/tour) | Free. The Go crash course for Chapter 15. |
| [Gossip Glomers](https://fly.io/dist-sys) | Free distributed systems challenges for the Hard problems of Chapter 19 and the labs of Chapters 22 and 23. |
| [MIT 6.5840](https://pdos.csail.mit.edu/6.824/) | Free labs, including Raft, for Chapter 23's Hard problem 1, and MapReduce, which Chapter 24's reading links. |
| [Google Machine Learning Crash Course](https://developers.google.com/machine-learning/crash-course) | Free. Google's own ML introduction, for Chapters 49, 50 and 52; its Decision Forests and Clustering courses serve Chapter 51. |
| *Neural Networks: Zero to Hero* (Andrej Karpathy) | Free videos that build neural networks and a small GPT from scratch, for Chapters 52 to 54. |
| 3Blue1Brown, *Essence of linear algebra* and *Neural Networks* | Free visual explanations, for Chapters 49 and 52 to 54. |
| [Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml) (Martin Zinkevich) | Lessons from running ML in production at Google, for Chapter 55. |
| [Kaggle](https://www.kaggle.com) | Free GPU notebooks when a Part VI training run is too slow on the Mac (Chapters 53 and 54), and competitions for Part VI's Hard problems, scored on their leaderboards. Its Learn courses are in Go deeper. |
