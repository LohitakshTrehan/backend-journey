# 5 · Shipping it

Your notes app goes live: configured from the environment, shut down gracefully, tested on every push and deployed with your UI. When it's live, Part I is done.

## Configuration lives in the environment

The code is the same everywhere, while ports, database URLs and keys differ between your laptop, CI and production. Read those settings from environment variables once, at startup, and validate them. If anything is missing or malformed, crash immediately with a message that lists every problem. A server that starts with bad config fails later instead, on the first request that needs the missing value, possibly at 3 a.m.

## Secrets never go in git

Passwords and API keys live in a secret manager, Google Cloud Secret Manager in this chapter, and reach the app as environment variables at runtime. Treat anything ever committed to git as leaked, even in a private repo and even if deleted a minute later, because the history keeps it. If it happens, rotate the secret. Add `.env` to `.gitignore` on day one, and keep secrets out of error messages and logs.

## Graceful shutdown

Platforms stop instances all the time: on every deploy, when scaling down, and when moving work between machines. They send `SIGTERM`, wait a grace period, then kill the process. Pressing Ctrl-C sends `SIGINT`, which a server should treat the same way. Cloud Run, for example, waits 10 seconds. A graceful server uses that window to:

1. stop accepting new connections,
2. finish the requests already in flight, closing each keep-alive connection once it goes idle,
3. close its database pool, then
4. exit.

Cloud Run itself sends new requests elsewhere and lets in-flight ones finish before it sends `SIGTERM`, so there the handler mostly covers the exceptions. Kubernetes and many VM setups can send `SIGTERM` while requests are still arriving. A server that skips this drops those requests on every deploy, and users see random failures that nobody can reproduce.

## Health checks

Platforms poll health endpoints, and the two kinds of failure do different things. A failed **liveness** check (`/health` here: the process is up and responding) makes the platform restart the instance. A failed **readiness** check (it can do useful work, for example reach the database) stops new traffic to that instance until it passes again. Keep both cheap. If every instance's readiness check queries a slow database, they all fail at once, and no instance gets traffic: a slowdown becomes an outage.

## Migrations at deploy time

Run migrations as their own step, before new code takes traffic. Each migration must also work with the code that's still running, because old and new versions overlap during a rollout. New code must read rows that old code wrote, which is backward compatibility. Old code must keep working on rows that new code wrote, for example by ignoring a column it doesn't know, which is forward compatibility (Ref: DDIA: chapter 4 page 111-112). The data also outlives every version of the code: today's code still reads rows written years ago, unless a migration rewrites them (Ref: DDIA: chapter 4 page 129-131). To rename a column with no downtime, use expand and contract, one deploy per step:

1. Add the new column.
2. Write to both columns.
3. Copy the old data into the new column.
4. Read from the new column.
5. Stop writing the old column, then drop it.

## Continuous integration

CI runs your tests on every push, on a clean machine with its own Postgres, so a broken change is caught before it merges. It's the same idea as your team's presubmit checks.

## The deploy pipeline

1. Push a commit.
2. CI installs dependencies and runs all tests.
3. Migrations run against the production database.
4. The platform builds and starts the new version.
5. Health checks pass on the new instances.
6. Traffic moves to the new version.
7. Old instances get `SIGTERM`, finish their requests and exit.

## Read alongside

**Core, this week:**

- **Free:** [The Twelve-Factor App](https://12factor.net/), especially factors III (Config), IX (Disposability), X (Dev/prod parity) and XI (Logs). It's short, and it shaped how every modern platform runs apps.
- **AlgoMaster** System Design, Deployment Patterns: [CI/CD Pipelines](https://algomaster.io/learn/system-design/ci-cd-pipelines), [Deployment Strategies Overview](https://algomaster.io/learn/system-design/deployment-strategies-overview), [Rolling Deployments](https://algomaster.io/learn/system-design/rolling-deployments) and [Schema Migrations](https://algomaster.io/learn/system-design/schema-migrations).
- **Free:** Google SRE book, [Release Engineering](https://sre.google/sre-book/release-engineering/): how Google itself builds and ships binaries.
- **Free:** Cloud Run's [container runtime contract](https://docs.cloud.google.com/run/docs/container-contract): the exact rules for `PORT`, `SIGTERM` and the grace period your server is relying on.

**Go deeper:**

- **DDIA** chapter 4: the opening pages, 111-112, and "Dataflow Through Databases", page 129-131, under "Modes of Dataflow". They cover backward and forward compatibility during rolling upgrades, and why data outlives code. That's the theory behind expand and contract. Chapter 18 reads the encoding formats in between.
- **AlgoMaster** System Design: [Blue-Green Deployments](https://algomaster.io/learn/system-design/blue-green-deployments), [Canary Releases](https://algomaster.io/learn/system-design/canary-releases), [Feature Flags](https://algomaster.io/learn/system-design/feature-flags), [Rollbacks & Immutable Infrastructure](https://algomaster.io/learn/system-design/rollbacks-and-immutable-infrastructure) and [Logging Best Practices](https://algomaster.io/learn/system-design/logging).
- **AlgoMaster** Operating Systems: [Signals](https://algomaster.io/learn/operating-systems/signals), the mechanism behind `SIGTERM` and graceful shutdown. Microservices: [Metrics, Health Checks, and Monitoring](https://algomaster.io/learn/microservices/metrics-health-checks-monitoring) and [Configuration Management and Feature Flags](https://algomaster.io/learn/microservices/configuration-and-feature-flags). System Design: [Secrets Management](https://algomaster.io/learn/system-design/secrets-management).
- **Free:** Google SRE workbook, [Canarying Releases](https://sre.google/workbook/canarying-releases/).
- **Free:** Stripe's [Online migrations at scale](https://stripe.com/blog/online-migrations), expand and contract on a live payments system.
- **Free:** [Kubernetes best practices: terminating with grace](https://cloud.google.com/blog/products/containers-kubernetes/kubernetes-best-practices-terminating-with-grace), from the Google Cloud blog.

## Lab

Five steps take the notes app from your laptop to a public URL. Steps 1 to 3 have tests. After Step 3, all 28 tests from Chapters 3 to 5 should pass.

This chapter's files are in your repo at `starters/ch05/`, and the code below is the same, so you can read it here. From the repo root, copy them into the app:

```bash
cp -R starters/ch05/. notes-app/
```

### Step 1: validated config

`config.mjs`, the starter:

```js
// Reads every setting from environment variables, once, at startup.
// Returns a frozen { port, databaseUrl, shutdownTimeoutMs }.
//   PORT                 optional, default 8080, a whole number from 1 to 65535
//   DATABASE_URL         required, must start with postgres:// or postgresql://
//   SHUTDOWN_TIMEOUT_MS  optional, default 10000
// If anything is wrong, throw ONE Error listing every problem, so a bad deploy fails
// at startup with a clear message. Never put a secret's value in that message.
export function loadConfig(env = process.env) {
  throw new Error('not implemented');
}
```

### Step 2: graceful shutdown

`start-server.mjs`, the starter:

```js
// Starts `app` on `port` and logs "listening on port <n>".
// On SIGTERM or SIGINT, shut down gracefully:
//   1. stop accepting new connections (server.close does this),
//   2. let requests already in flight finish. server.close's callback runs once every connection
//      has closed, but a keep-alive connection stays open after its response, so keep closing
//      idle connections (server.closeIdleConnections) until that callback runs,
//   3. run onShutdown (for example, closing the database pool), log "shutdown complete", exit 0.
// If that takes longer than timeoutMs, log "shutdown timed out" and exit 1.
export function startServer({ app, port, onShutdown = async () => {}, timeoutMs = 10000, log = console.log }) {
  const server = app.listen(port, () => log(`listening on port ${server.address().port}`));
  // TODO: handle SIGTERM and SIGINT as described above. Make a second signal do nothing.
  return server;
}
```

`fixtures/slow-server.mjs`, complete. The tests run it as a real process and send it signals:

```js
// A tiny app used by test/ch05.test.mjs to check graceful shutdown.
import express from 'express';
import { startServer } from '../start-server.mjs';

const app = express();
app.get('/slow', (req, res) => setTimeout(() => {
  res.send('finished');
  console.log('slow request finished');
}, 500));
app.get('/hang', () => {}); // never answers
startServer({
  app,
  port: 0,
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 5000),
  onShutdown: async () => console.log('cleanup ran'),
});
```

`server.mjs`, replacing the Chapter 4 version, complete:

```js
import pg from 'pg';
import { loadConfig } from './config.mjs';
import { createApp } from './app.mjs';
import { createPgStore } from './store-pg.mjs';
import { startServer } from './start-server.mjs';

const config = loadConfig(); // crashes now, with a clear message, if the environment is wrong
const pool = new pg.Pool({ connectionString: config.databaseUrl });
// An idle client can lose its connection, for example when Neon scales to zero. Without a
// listener, that error crashes the process; with one, the pool just opens a new connection.
pool.on('error', (err) => console.error('idle database client failed:', err.message));
pool.on('connect', (client) => client.on('error', () => {})); // a client in use: its query fails, not the process

startServer({
  app: createApp({ store: createPgStore(pool) }),
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  onShutdown: () => pool.end(),
});
```

From now on, `npm start` needs `DATABASE_URL`, and it listens on port 8080 unless you set `PORT`. Locally, run `DATABASE_URL=postgres://localhost/notes_dev PORT=3000 npm start`.

`test/ch05.test.mjs`, the tests:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { loadConfig } from '../config.mjs';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';

test('loadConfig applies defaults and parses numbers', () => {
  const config = loadConfig({ DATABASE_URL: 'postgres://u:p@db/notes' });
  assert.equal(config.port, 8080);
  assert.equal(config.shutdownTimeoutMs, 10000);
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT: '3000' }).port, 3000);
  assert.ok(Object.isFrozen(config));
  // Neon and many hosts write postgresql://, and numbers must be whole numbers, not just start with one.
  assert.equal(loadConfig({ DATABASE_URL: 'postgresql://db/notes', SHUTDOWN_TIMEOUT_MS: '500' }).shutdownTimeoutMs, 500);
  assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT: '80abc' }), /PORT/);
});

test('loadConfig lists every problem at once', () => {
  assert.throws(() => loadConfig({ PORT: 'eighty' }), (err) => /DATABASE_URL/.test(err.message) && /PORT/.test(err.message));
});

test('loadConfig never puts a secret in its error message', () => {
  assert.throws(
    () => loadConfig({ DATABASE_URL: 'mysql://admin:hunter2@db/notes' }),
    (err) => /DATABASE_URL/.test(err.message) && !err.message.includes('hunter2'),
  );
});

test('the app serves the UI from public/', async (t) => {
  const server = createApp({ store: createMemoryStore(), log: () => {} }).listen(0);
  await once(server, 'listening');
  t.after(() => server.close());
  const res = await fetch(`http://localhost:${server.address().port}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
});

// Starts fixtures/slow-server.mjs and resolves with its port, its output so far, and a promise of its exit code.
async function startFixture(t, env = {}) {
  const child = spawn('node', ['fixtures/slow-server.mjs'], { env: { ...process.env, ...env } });
  t.after(() => child.kill('SIGKILL'));
  let out = '', err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  let exitedAt;
  const exited = once(child, 'exit').then(([code]) => { exitedAt = Date.now(); return code; });
  while (!/listening on port (\d+)/.test(out)) {
    if (exitedAt) throw new Error(`the fixture exited before it was listening:\n${err}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  return { child, port: Number(/listening on port (\d+)/.exec(out)[1]), output: () => out, exited, exitedAt: () => exitedAt };
}

// GET over a keep-alive connection, the way browsers and most HTTP clients send requests.
function keepAliveGet(t, url) {
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  return new Promise((resolve, reject) => {
    http.get(url, { agent }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body, at: Date.now() }));
    }).on('error', reject);
  });
}

test('SIGTERM refuses new connections, lets an in-flight request finish, then exits 0', { timeout: 10000 }, async (t) => {
  const { child, port, output, exited, exitedAt } = await startFixture(t);
  const inFlight = keepAliveGet(t, `http://localhost:${port}/slow`);
  await new Promise((r) => setTimeout(r, 100));
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 50));
  await assert.rejects(fetch(`http://localhost:${port}/`), 'a new connection after SIGTERM must be refused');
  const res = await inFlight;
  assert.equal(res.status, 200);
  assert.equal(res.body, 'finished');
  assert.equal(await exited, 0);
  assert.ok(exitedAt() - res.at < 1000, 'exit soon after the last response, even when the client keeps its connection open');
  assert.match(output(), /slow request finished[\s\S]*cleanup ran[\s\S]*shutdown complete/, 'finish requests, then clean up');
});

test('a request that never finishes cannot block shutdown forever', { timeout: 10000 }, async (t) => {
  const { child, port, output, exited } = await startFixture(t, { SHUTDOWN_TIMEOUT_MS: '300' });
  fetch(`http://localhost:${port}/hang`).catch(() => {});
  await new Promise((r) => setTimeout(r, 100));
  const started = Date.now();
  child.kill('SIGTERM');
  assert.equal(await exited, 1);
  assert.ok(Date.now() - started < 2000);
  assert.match(output(), /shutdown timed out/);
});
```

### Step 3: your UI

This part is yours: you're the frontend expert. In `app.mjs`, add `import { fileURLToPath } from 'node:url';` at the top, and add this line just before the 404 handler:

```js
app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
```

Then build the UI in `public/`: list notes, add one, filter by tag and delete. Plain HTML and JavaScript is enough. If you use a framework, build its output into `public/`.

### Step 4: CI on every push

Commit `package-lock.json`. The `.gitignore` at the repo root already covers `node_modules` and `.env`. Then move the workflow you copied to the root of your repo, where GitHub looks for it, by running `mv notes-app/.github .` from the repo root. It contains:

```yaml
name: ci
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: notes_test
        ports: ["5432:5432"]
        options: >-
          --health-cmd pg_isready --health-interval 5s --health-timeout 5s --health-retries 10
    defaults:
      run:
        working-directory: notes-app
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: notes-app/package-lock.json
      - run: npm ci
      - run: npm test
        env:
          TEST_DATABASE_URL: postgres://postgres:postgres@localhost:5432/notes_test
```

Push, then open the repo's **Actions** tab and watch all 28 tests run on a fresh machine.

### Step 5: deploy

This uses Cloud Run for the app and Neon for Postgres, because both have free tiers. Check their current limits before you start. Any platform that runs Node and offers Postgres works, such as Render, Fly.io or Railway.

1. Create a free Postgres database at [neon.tech](https://neon.tech) and copy two connection strings: the pooled one, whose host contains `-pooler`, for the app, and the direct one, with pooling turned off, for migrations. The pooled one goes through PgBouncer, which shares a few Postgres connections among many clients and lends one to each transaction in turn. Migrations need the direct one because `migrate.mjs` takes a session-level advisory lock, a lock on a number the app picks rather than on a row, which Neon's pooler doesn't support. In both strings, change `sslmode=require` to `sslmode=verify-full`: pg already treats them the same, and prints a `SECURITY WARNING` for the first.
2. From `notes-app/`, migrate with the direct string. `read -rs` reads it without showing it, so the password stays off your screen and out of your shell history:

   ```bash
   read -rs NEON_DIRECT_URL   # paste the direct string, then press Enter
   DATABASE_URL="$NEON_DIRECT_URL" npm run migrate
   ```
3. In a personal Google Cloud project with billing turned on, store the pooled URL as a secret and give Cloud Run access to it. The last command lets the default service account build from source, a role that newer organizations no longer grant it automatically:

   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
   read -rs NEON_POOLED_URL   # paste the pooled string, then press Enter
   printf '%s' "$NEON_POOLED_URL" | gcloud secrets create notes-db-url --data-file=-
   PROJECT_NUMBER=$(gcloud projects describe $(gcloud config get-value project) --format='value(projectNumber)')
   gcloud secrets add-iam-policy-binding notes-db-url --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor
   gcloud projects add-iam-policy-binding $(gcloud config get-value project) --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/run.builder
   ```
4. Deploy from source. Cloud Run builds the app from `package.json`, so no Dockerfile is needed yet:

   ```bash
   gcloud run deploy notes-app --source . --region us-central1 --allow-unauthenticated --set-secrets DATABASE_URL=notes-db-url:latest --set-env-vars SHUTDOWN_TIMEOUT_MS=8000
   ```

   Cloud Run sends `SIGKILL` 10 seconds after `SIGTERM`, so the deploy sets `SHUTDOWN_TIMEOUT_MS` to 8000: your own timeout then fires, and logs, before the kill.
5. Open the URL it prints and use your app.
6. Check a redeploy under load. In one terminal, run this request loop against your service. In another, deploy again. Every line should read `200`:

   ```bash
   URL=$(gcloud run services describe notes-app --region us-central1 --format='value(status.url)')
   while true; do curl -s -o /dev/null -w "%{http_code}\n" "$URL/notes"; sleep 0.2; done
   ```

   On Cloud Run this mostly tests the rollout, because Cloud Run moves new requests to the new revision and lets old instances finish before it sends `SIGTERM`. To see your own handler run, look in the old revision's logs for `shutdown complete` after Cloud Run retires its instances.

<details><summary>Hint: what server.close() does</summary>

`server.close(callback)` stops accepting new connections at once, and closes the connections that are idle right then. Its `callback` runs only when every connection has closed. A keep-alive connection that was busy stays open after its response, until the client hangs up, so call `server.closeIdleConnections()` every 100 ms or so until the callback runs. Start your timeout before calling `close`, and call `.unref()` on the timer so it doesn't keep a finished process alive.

</details>

## Break it

1. **Start without config.** Unset `DATABASE_URL` and run `npm start`. It refuses to start, with an error that names `DATABASE_URL` (the reference prints `Invalid configuration:` and `- DATABASE_URL is required`). Now temporarily replace `loadConfig()` with a plain read of `process.env.DATABASE_URL` and start again. The server starts happily, then `GET /notes` answers 500, and the log shows an error from pg's fallback settings. With no URL, pg signs in as your system user, to a database of the same name, so on a Mac you'll see `database "<your user name>" does not exist`. Restore `loadConfig()`.
2. **Skip graceful shutdown.** Comment out your signal handlers and run the Chapter 5 tests. The in-flight request dies with `socket hang up`, which is what users see on every deploy of a server without them. The timeout test fails with `null !== 1`: the signal killed the process, so it has no exit code. Restore the handlers.
3. **Leak a secret, locally only.** On a throwaway branch that you never push, commit a file such as `leak.txt` containing `FAKE_KEY=abc123`. Don't name it `.env`, because the repo's `.gitignore` already ignores that name. Then delete the file in a second commit. Run `git log -p -S abc123`: the value is still in the history. Delete the branch. That's why a leaked secret must be rotated, not just deleted.

## Check

**1. Why crash at startup over missing config, rather than when the value is first used?**

<details><summary>Answer</summary>

A startup crash fails the deploy right away, before any traffic arrives, with a clear message. A late failure shows up hours later as errors for real users, far from its cause.

</details>

**2. An API key was committed, and you removed it in the next commit. Are you safe?**

<details><summary>Answer</summary>

No. The key is still in the git history and in every clone and fork. Revoke and rotate it, then check whether it was used.

</details>

**3. What does a platform do when it stops an instance, and what should your server do in response?**

<details><summary>Answer</summary>

The platform sends `SIGTERM`, waits a grace period such as 10 seconds, then kills the process. The server should stop accepting connections, finish in-flight requests, close its resources and exit before the grace period ends.

</details>

**4. How do you rename a column with zero downtime?**

<details><summary>Answer</summary>

Expand and contract, one deploy per step. Add the new column, write both, copy the old data across, read the new column, then stop writing the old one and drop it. At every step, the running code and the schema stay compatible.

</details>

**5. Why can a health check that queries the database turn a slowdown into an outage?**

<details><summary>Answer</summary>

When the database slows down, every instance's check fails at the same moment. The load balancer then removes every instance, so nothing serves at all, including requests that didn't need the database.

</details>

## Hard problems

**1. Readiness that drains.** Add `/ready`. It checks the database with a 200 ms timeout and caches the result for 2 seconds, so a burst of health checks costs one query. On `SIGTERM`, it must start answering 503 before the server stops accepting connections, so the load balancer stops sending new traffic while in-flight requests finish. Every instance shares the database, so a slow database fails them all at once: the outage in Check 5. Decide how your check avoids that, for example by failing only after several timeouts in a row. Done when a test shows `/ready` answering 503 after `SIGTERM` while a slow request still completes, 100 quick readiness checks run one query, and your write-up explains your choice.

**2. A zero-downtime rename.** Rename `notes.title` to `notes.heading` with expand and contract, on real infrastructure you can throw away: a Neon branch, a second Cloud Run service and a git branch you never merge. Every later chapter's code and tests use `title`, so the rename must not reach `main`. Use at least three deploys, keep CI green at each by updating the tests that use `title` as you go, and make every migration safe for the code running at the time. Keep the request loop from the lab running across all the deploys: it must show zero errors. Record each step's migration and code change in your write-up. Done when `notes.heading` is live, `notes.title` is gone, and the loop logged zero errors across every deploy.

**3. A canary with automatic rollback.** Deploy a new revision with `gcloud run deploy --no-traffic`, then send it 10% of traffic with `gcloud run services update-traffic`. Write a script that watches the new revision's 5xx rate for five minutes and moves all traffic back if it passes 1%. Break the revision inside a request handler, not at startup: a revision that fails its startup check never gets traffic at all. When you're done, run `gcloud run services update-traffic notes-app --to-latest --region us-central1`, because after `--no-traffic`, later deploys don't get traffic on their own. Done when a deliberately broken revision gets 10% of traffic, and your script moves all traffic back within five minutes, unattended.

**4. Continuous deployment without keys.** Extend the GitHub Actions workflow so that a push to `main` runs the tests, then the migrations, then the deploy. Authenticate to Google Cloud with Workload Identity Federation, so no long-lived service account key is stored in GitHub. Done when a push to `main` deploys with no key stored in GitHub, and a failing test stops the workflow before the migrations run.

**5. Logs you can query.** Switch to structured logs: one JSON object per line with severity, request id, method, path, status and latency. Keep the old text line as the `message` field: Cloud Logging shows that field as each entry's summary, and Chapter 3's log test still finds the text there. This is a first pass, and Chapter 11 does structured logging properly. Done when every line your server logs parses as JSON with those fields, and a saved Cloud Logging query, such as `jsonPayload.latencyMs > 500`, lists the last hour's slow requests.

## Write-up

In `notes/ch05.md`, record your app's URL, the deploy steps you actually ran, and everything that broke on the way, with how you fixed it.

## At work

Find out how your team's service ships, and draw its pipeline next to the seven steps in this chapter:

1. Where config and flags live, and how they differ between environments.
2. How secrets reach the running binary.
3. The release process: presubmit checks, canaries, and rollout stages.
4. What the health checks test.
5. What the server does on `SIGTERM`, and how long its grace period is.

Pick one difference from this chapter's pipeline and ask your backend contact why it's there. Log the work in general terms, as in Chapter 1.

## Part I milestone

Part I is done when all four of these are true:

- [ ] The app is live at a public URL.
- [ ] Your UI lists, adds, filters and deletes notes.
- [ ] CI is green on your latest push.
- [ ] A redeploy under a request loop drops no requests.

Then set Chapters 1 to 5 to Done in the contents table on Start here, and start Part II.
