# backend-journey

My path from frontend engineer to owning features across the whole stack: backend, distributed systems, system design and AI. It runs on the book *From the Browser Down*, with hands-on labs and a write-up for every chapter.

- **The living book** (edit, comment, ask Claude): https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD
- **The book as Markdown:** [`book/`](book/README.md), a snapshot exported from the living book

## Layout

```
book/            the book, one Markdown file per chapter, plus its diagrams (images/) and the ones you can play with (assets/)
labs/            standalone labs, one folder per chapter (Chapters 1, 2, 14, 16 to 25, 29 to 31, 33 to 35, 37, 39, 40 and 48 to 61)
notes-app/       the app that grows from Chapter 3 on: Parts I and II, Chapter 15 (in Go) and Chapters 26 to 28, 32, 35, 36, 38 and 41 to 47
starters/        files to add to notes-app when you reach Chapters 4 to 13, 15, 26 to 28, 32, 35, 36, 38 and 41 to 47
notes/           your write-ups (ch01.md, ch02.md, ...) and your L6 work log
prompts/         instructions for the sessions that write and check the book (you don't need it)
tools/           solution.mjs shows a chapter's finished code, arm-test.sh runs a Java lab's tests on ARM; the rest export and check the book
.solutions/      the solutions you asked for (git ignores it)
```

## Branches

Do all your work on a branch of your own for each chapter. [Start here](book/00-start-here.md#working-through-the-repo) explains the whole loop, with the commands.

| Branch | What it holds | What you do with it |
| --- | --- | --- |
| `main` | The book, the starters, the tests, and every chapter you've merged | Pull it before each chapter. Don't commit to it directly |
| `ch01`, `ch02` and so on | Your work on one chapter | Make it from `main`, and stay on it until you merge it |
| `reference-solutions` | A finished, tested solution for every lab | Don't switch to it or merge it: run `node tools/solution.mjs 4` to see Chapter 4's |
| `claude/...` | Leftovers from the sessions that wrote the book | Ignore them |

## How to work a chapter

The first time, do [Start here](book/00-start-here.md)'s Lab setup and Working through the repo: you install Node 22, clone this repo and run a first test. Before each chapter, look it up in [Start here's table](book/00-start-here.md#before-each-chapter): it says what to install, what to have running, and which chapter to finish first.

1. Read the chapter in the book, with its **Read alongside** list.
2. Do the lab in its folder. Run the tests until they pass: `node --test` in `labs/...`, `npm test` in `notes-app/`, `go test ./...` in a Go lab, `uv run pytest` in a Python lab, or `mvn test` in a Java lab.
3. Compare your code with the solution: `node tools/solution.mjs N`, for chapter N. Then do the **Break it** steps, answer the **Check** questions, and pick a **Hard problem**.
4. Write `notes/chNN.md`, and add an entry to `notes/work-log.md` for the **At work** task.
5. Commit your work on the chapter's branch (for example `ch03`), push it, open a pull request and ask Claude to review it. Start here has the commands. Merge it before you start the next chapter.

## Progress

All 61 chapters are written: tick a chapter's box when you finish it. [Start here](book/00-start-here.md) lists them with their weeks.

## Part I progress

- [ ] 1 · Following one request
- [ ] 2 · Networking
- [ ] 3 · Your first API server
- [ ] 4 · SQL and relational databases
- [ ] 5 · Shipping it: app live, CI green, a redeploy drops no requests

## Part II progress

- [ ] 6 · Authentication and authorization
- [ ] 7 · Security essentials
- [ ] 8 · Caching
- [ ] 9 · Background jobs and queues
- [ ] 10 · API design
- [ ] 11 · Observability
- [ ] 12 · Load testing and finding bottlenecks: the app survives a load test with sign-in, a cache, a background worker and metrics
- [ ] 13 · Containers, scaling and how services run
- [ ] 14 · Designing code: interfaces, patterns and async concurrency

## Part III progress

- [ ] 15 · Go in a week
- [ ] 16 · Storage engines
- [ ] 17 · Data models: relational, document and wide-column
- [ ] 18 · Encoding and schema evolution
- [ ] 19 · Replication
- [ ] 20 · Partitioning and consistent hashing
- [ ] 21 · Transactions and isolation
- [ ] 22 · Faults, clocks and networks
- [ ] 23 · Consistency and consensus
- [ ] 24 · Reading the Google papers

## Part IV progress

- [ ] 25 · A method for system design
- [ ] 26 · Service boundaries: monoliths, microservices and events
- [ ] 27 · A rate limiter: buckets, windows and where the limit lives
- [ ] 28 · Traffic spikes and live events: shedding, limits and scaling ahead
- [ ] 29 · IDs and a URL shortener: Snowflake, UUIDs and short codes
- [ ] 30 · News feed and fan-out: pushing posts, pulling them, and celebrities
- [ ] 31 · Chat and realtime: WebSockets, ordering and presence
- [ ] 32 · Notifications: watches, retries and the dead-letter queue
- [ ] 33 · Bookings and flash sales: no oversell, holds that expire
- [ ] 34 · Payments and ledgers: double entry, retries and reconciliation
- [ ] 35 · Search and autocomplete: inverted indexes, BM25 and an index fed by events
- [ ] 36 · Media upload and CDN: presigned uploads, thumbnails and a caching edge
- [ ] 37 · Batch and stream processing: MapReduce, windows and watermarks
- [ ] 38 · Reliability and operations: timeouts, breakers, SLOs and postmortems
- [ ] 39 · Leading a design at Google: design docs, reviews and drills

## Part V progress

- [ ] 40 · How LLMs work, for engineers: tokens, context windows and sampling
- [ ] 41 · Calling models from a backend: streaming, retries, cancellation and budgets
- [ ] 42 · Embeddings and vector search: pgvector, HNSW against exact search, and hybrid search
- [ ] 43 · RAG pipelines: chunks, re-ranking and answers with checked citations
- [ ] 44 · Evals: retrieval metrics, a judge checked with Cohen's kappa, a regression gate and three models compared
- [ ] 45 · Prompting, RAG or fine-tuning? Five ways on the book's questions, and a LoRA fine-tune distilled from a bigger model
- [ ] 46 · Tool use and agents: an agent loop with approval, an injection test, agent evals and an MCP server
- [ ] 47 · Shipping AI features: redaction, grounding, fallbacks, a kill switch, spans, the browser, and the pitch
- [ ] 48 · Serving models at scale: a model server's scheduler with continuous batching, its cache in blocks, and the GPUs a million people need

## Part VI progress (optional)

- [ ] 49 · Just enough math for ML: gradients by hand, least squares and gradient descent, softmax and cross-entropy
- [ ] 50 · The ML workflow: a spam classifier from scratch, honest splits, precision and recall, and planted leaks
- [ ] 51 · Classic models: a decision tree and gradient boosting from scratch, and k-means
- [ ] 52 · Neural networks from scratch: an autograd engine, a network on digits, checked against PyTorch
- [ ] 53 · Deep learning with PyTorch: a convolution by hand, then a CNN on CIFAR-10 with augmentation, a schedule and checkpoints
- [ ] 54 · Transformers from the inside: attention by hand, then a tiny transformer trained on this book, with a KV cache
- [ ] 55 · Ranking, recommendations and ML in production: candidates, a ranker, a served model with a feature store, and drift checks

## Part VII progress (optional)

- [ ] 56 · Objects, interfaces and SOLID: a tangled order processor pinned by characterization tests, then split behind interfaces
- [ ] 57 · Design patterns that earn their place: a notification sender with strategy, observer, decorator and builder
- [ ] 58 · Concurrency for machine coding: a bounded queue, a thread pool, a deadlock, then a ring buffer two processes share
- [ ] 59 · Machine coding: state machines: an elevator and a vending machine, 90 minutes each, then the interviewer's follow-up
- [ ] 60 · Machine coding: bookings and money: a parking lot, movie booking for many buyers at once, and Splitwise in cents
- [ ] 61 · Machine coding: infrastructure classes: a rate limiter, a logger, pub-sub and a scheduler, then a timed mock interview

## License

All rights reserved, with no AI training and no use by Anthropic or its products: see [LICENSE](LICENSE). The book and its labs are for their author's own use.
