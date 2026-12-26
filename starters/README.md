# Starters

Files to add to `notes-app/` when you reach a chapter. Run the commands from the repo root.

**Chapter 4** adds the schema, the migration runner, the Postgres store starter, its tests, `test/db.mjs` (which gives each test file its own database) and a Postgres `server.mjs`. It needs the `pg` package, a `migrate` script and two databases:

```bash
cp -R starters/ch04/. notes-app/
cd notes-app
npm install pg
npm pkg set scripts.migrate='node migrate.mjs'
createdb notes_dev
createdb notes_test
```

**Chapter 5** adds the config and shutdown starters, the shutdown test fixture, the final `server.mjs`, a placeholder UI, its tests and the CI workflow:

```bash
cp -R starters/ch05/. notes-app/
```

The workflow belongs at the repo root, where GitHub looks for it. Chapter 5's Step 4 tells you when and how to move it there, so CI doesn't fail on every push before then.

**Chapter 6** adds the users-and-sessions migration, the `passwords.mjs`, `auth.mjs` and `oidc.mjs` starters, the Google sign-in routes, a new `server.mjs`, a memory store that records owners, and the tests. It also replaces the Chapter 3 to 5 tests with versions that sign in through `fakeAuth()`:

```bash
cp -R starters/ch06/. notes-app/
```

**Chapter 7** adds the `security.mjs` starter and its tests:

```bash
cp -R starters/ch07/. notes-app/
```

From Chapter 8 on, a chapter only adds files. It never replaces one you already have, and the chapter shows the lines to add to files you own, such as `server.mjs` and `config.mjs`.

**Chapter 8** adds the cache starter, the benchmark and its percentile starter, and the tests, with a helper that gives each test file its own Redis key prefix. It needs the `redis` package:

```bash
cp -R starters/ch08/. notes-app/
cd notes-app && npm install redis
```

**Chapter 9** adds the queue and job-handler starters, the worker process and the tests:

```bash
cp -R starters/ch09/. notes-app/
cd notes-app && npm pkg set scripts.worker='node worker.mjs'
```

**Chapter 10** adds the idempotency-keys migration, the cursor, idempotency and gRPC starters, `notes.proto`, a partial `openapi.yaml` and three test files:

```bash
cp -R starters/ch10/. notes-app/
cd notes-app
npm install @grpc/grpc-js @grpc/proto-loader
npm install --save-dev @apidevtools/swagger-parser ajv ajv-formats
```

**Chapter 11** adds the `telemetry.mjs` starter, `otel.mjs`, which starts OpenTelemetry, and the tests with their in-memory helper. It needs Docker, for Grafana's stack (with Colima, also Homebrew's Compose and Buildx plugins: the chapter's Lab says how), and these packages, pinned to the versions the chapter was tested with:

```bash
cp -R starters/ch11/. notes-app/
cd notes-app
npm install @opentelemetry/api@1.10 @opentelemetry/sdk-trace@3.1 @opentelemetry/sdk-metrics@3.1 @opentelemetry/context-async-hooks@3.1 @opentelemetry/core@3.1 @opentelemetry/resources@3.1 @opentelemetry/exporter-trace-otlp-http@0.302 @opentelemetry/exporter-metrics-otlp-http@0.302
```

**Chapter 12** adds the load test's seed script, the k6 script starter and the tests. It needs k6 (`brew install k6`):

```bash
cp -R starters/ch12/. notes-app/
```

**Chapter 13** adds the supervisor starter and its test fixture, a `Dockerfile` starter, `.dockerignore`, `compose.yaml`, the nginx config, and the tests. The Docker tests run only with `DOCKER_TESTS=1`:

```bash
cp -R starters/ch13/. notes-app/
```

**Chapter 15** adds a Go module in `go/`: a second server for `GET /notes/{id}`, its starters and its tests. It needs Go 1.25 or later (`brew install go`), and changes no file you already have:

```bash
cp -R starters/ch15/. notes-app/
```

**Chapter 26** adds the outbox migration, the outbox, relay, bus and CDC relay starters, the `history/` service, `compare.mjs`, a Compose file with one Kafka broker, and the tests. You add an optional `outbox` parameter to `store-pg.mjs`, and an `OUTBOX` line to `server.mjs` and `worker.mjs`, as the chapter shows. The Kafka tests run only with `KAFKA_BROKERS` set, and the CDC tests only with `CDC_TESTS=1`:

```bash
cp -R starters/ch26/. notes-app/
cd notes-app && npm install kafkajs@2.2.4 pg-logical-replication@2.7.0
```

**Chapter 27** adds the rate limiter starter, a Compose override that turns the limits on in Chapter 13's stack, and the tests. You add an optional `rateLimit` option to `createApp` in `app.mjs`, and the limits to `server.mjs`, as the chapter shows. No new packages:

```bash
cp -R starters/ch27/. notes-app/
```

**Chapter 28** adds the concurrency limit, backoff and scaler starters, the scaler's runner `scale.mjs`, a k6 spike script, a Compose override and nginx config for the spike, and the tests. You add an optional `concurrency` option to `createApp`, and the limit to `server.mjs`, as the chapter shows. No new packages; the spike needs Docker and k6:

```bash
cp -R starters/ch28/. notes-app/
```

**Chapter 32** adds the in-memory bus, the `notifications/` service (its own database, like `history/`), with the dispatcher's starter, and the tests. It changes no existing file and needs no new packages. The Redis bus test runs only with `REDIS_BUS_TESTS=1`:

```bash
cp -R starters/ch32/. notes-app/
```

**Chapter 35** adds the `search/` service (its own database, like `history/`), with the store's starter, its server, its reindex, seed and lag scripts, and the tests. It changes no existing file and needs no new packages; its database needs the `btree_gin` extension, which ships with Postgres. Its first week is a Go lab in `labs/ch35-search/`, whose corpus `seed.mjs` reads:

```bash
cp -R starters/ch35/. notes-app/
```

**Chapter 36** adds the `attachments/` module with its starters, migration `006_attachments.sql`, a Compose file that runs SeaweedFS and an nginx edge, their configs in `deploy/`, and the tests. You add an optional `attachments` option to `createApp` in `app.mjs`, and the router to `server.mjs`, as the chapter shows. Ten of its tests need the media stack, and one of those Redis too. They run only with `MEDIA_TESTS=1`:

```bash
cp -R starters/ch36/. notes-app/
cd notes-app && npm install @aws-sdk/client-s3@3.1193.0 @aws-sdk/s3-request-presigner@3.1193.0 sharp@0.35.6
docker compose -f compose.media.yaml up -d --wait
```

**Chapter 38** adds the resilience and SLO starters, a circuit breaker for the cache's Redis calls, the SLO's Prometheus rules and their promtool tests, the game day (a Compose file that adds toxiproxy and loads the rules into Prometheus, its configs in `deploy/` and `gameday.mjs`), the SLO document, the postmortem template and checker, and the tests. You add the breaker to `server.mjs`, as the chapter shows. It needs no new packages; the promtool test runs only with `PROMTOOL` set:

```bash
cp -R starters/ch38/. notes-app/
```

**Chapter 41** adds `models/` (a small interface to Ollama, Gemini and a fake model, with the stream parsers you write), `ai/` (the ask route, its budget and cost), migration `007_ai_usage.sql`, `public/ask.html`, the tests and the fake model server they run against. You add the `ai` option to `app.mjs` and the route's lines to `server.mjs`, as the chapter shows. It needs no new packages; its tests need Postgres, and never a real model:

```bash
cp -R starters/ch41/. notes-app/
```

**Chapter 42** adds `models/embeddings.mjs` (Ollama, Gemini and fake embedders), the `vectors/` service (its own database in pgvector, fed by Chapter 26's events, with semantic and hybrid search on port 8084), `compose.vectors.yaml` (pgvector on port 5442) and the tests. It changes no earlier file and needs no new packages. Seven of its 11 tests need pgvector, and run only with `VECTOR_TESTS=1`:

```bash
cp -R starters/ch42/. notes-app/
```

**Chapter 43** adds the `rag/` module (chunking, re-rankers, evidence, citations, the `POST /ai/ask` route, an ingest script for the book, and a comparison of re-rankers) and its tests. It changes no earlier file; you add the `RAG` lines to `server.mjs`, as the chapter shows. It needs one package, transformers.js, for the cross-encoder. One of its 12 tests needs pgvector, and runs only with `VECTOR_TESTS=1`:

```bash
cp -R starters/ch43/. notes-app/
cd notes-app
npm install @huggingface/transformers@4.3.2
```

**Chapter 44** adds `evals/`: an eval set of 53 questions about the book with gold passages, the metrics, Cohen's kappa, a judge, a regression gate, and the scripts that run the eval, label answers by hand and calibrate the judge. It changes no earlier file and needs no new package; its 10 tests need no database or model:

```bash
cp -R starters/ch44/. notes-app/
```

**Chapter 45** adds `models/openai.mjs` (OpenAI's chat format, streamed) and `finetune/`: the knowledge and form tasks' data (with the pairs and labels Gemma 4 E4B wrote in the sandbox), the contamination check, the form task's scoring, and the comparison of prompting, long prompts, RAG and fine-tuning. It changes no earlier file and needs no new package; its 15 tests need no database or model:

```bash
cp -R starters/ch45/. notes-app/
```

**Chapter 46** adds `models/ollama-tools.mjs`, `agent/` (the tools, the loop with approval, the runs, the routes and the evals), `mcp/server.mjs` (an MCP server over stdio, written by hand), migration `008_agent_runs.sql` and `public/agent.html`. It changes no earlier file; you add its lines to `server.mjs`. Its 17 tests need Postgres, and the MCP test the two official TypeScript clients:

```bash
cp -R starters/ch46/. notes-app/
cd notes-app && npm install --save-dev @modelcontextprotocol/sdk@1.32.3 @modelcontextprotocol/client@2.6.0
```

**Chapter 47** adds `ship/` (redaction, screening, grounding, structured output, the fallback chain, flags, spans and feedback), migration `009_shipping_ai.sql` and `public/ask-notes.html`. It changes no earlier file and needs no new package; you add its lines to `server.mjs`. Its 17 tests need Postgres:

```bash
cp -R starters/ch47/. notes-app/
```

Each chapter in the book says which of these files are complete and which you finish.
