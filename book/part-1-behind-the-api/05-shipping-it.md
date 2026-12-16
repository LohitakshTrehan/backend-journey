# 5 · Shipping it

Your notes app goes live: configured from the environment, shut down gracefully, tested on every push and deployed with your UI. When it's live, Part I is done.

## Configuration lives in the environment

The code is the same everywhere, while ports, database URLs and keys differ between your laptop, CI and production. Read those settings from environment variables once, at startup, and validate them. If anything is missing or malformed, crash immediately with a message that lists every problem. A server that starts with bad config fails later instead, on the first request that needs the missing value, possibly at 3 a.m.

## Secrets never go in git

Passwords and API keys live in a secret manager, Google Cloud Secret Manager in this chapter, and reach the app as environment variables at runtime. Treat anything ever committed to git as leaked, even in a private repo and even if deleted a minute later, because the history keeps it. If it happens, rotate the secret. Add `.env` to `.gitignore` on day one, and keep secrets out of error messages and logs.

## Graceful shutdown

Platforms stop instances all the time: on every deploy, when scaling down, and when moving work between machines. They send `SIGTERM`, wait a grace period, then kill the process. Cloud Run, for example, waits 10 seconds. A graceful server uses that window to:

1. stop accepting new connections,
2. finish the requests already in flight,
3. close its database pool, then
4. exit.

A server that skips this drops in-flight requests on every deploy, and users see random failures that nobody can reproduce.

## Health checks

Load balancers poll a health endpoint before and during sending traffic. **Liveness** (`/health` here) means the process is up and responding. **Readiness** means it can do useful work, for example it can reach the database. Keep health checks cheap. If every instance's check queries a slow database, they can all fail at once, and the load balancer pulls every instance out, turning a slowdown into an outage.

## Migrations at deploy time

Run migrations as their own step, before new code takes traffic. Each migration must also work with the code that's still running, because old and new versions overlap during a rollout. To rename a column with no downtime, use expand and contract, one deploy per step:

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

- **DDIA** chapter 4, the opening pages and "Formats for Encoding Data": backward and forward compatibility during rolling upgrades. That's the theory behind expand and contract.
- **AlgoMaster** System Design: [Blue-Green Deployments](https://algomaster.io/learn/system-design/blue-green-deployments), [Canary Releases](https://algomaster.io/learn/system-design/canary-releases), [Feature Flags](https://algomaster.io/learn/system-design/feature-flags), [Rollbacks & Immutable Infrastructure](https://algomaster.io/learn/system-design/rollbacks-and-immutable-infrastructure) and [Logging Best Practices](https://algomaster.io/learn/system-design/logging).
- **Free:** Google SRE workbook, [Canarying Releases](https://sre.google/workbook/canarying-releases/).
- **Free:** Stripe's [Online migrations at scale](https://stripe.com/blog/online-migrations), expand and contract on a live payments system.
- **Free:** [Kubernetes best practices: terminating with grace](https://cloud.google.com/blog/products/containers-kubernetes/kubernetes-best-practices-terminating-with-grace), from the Google Cloud blog.

## Lab

Five steps take the notes app from your laptop to a public URL. Steps 1 and 2 have tests. After Step 2, all 28 tests from Chapters 3 to 5 should pass.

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
//   2. let requests already in flight finish (server.close's callback runs when they have),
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
app.get('/slow', (req, res) => setTimeout(() => res.send('finished'), 500));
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

startServer({
  app: createApp({ store: createPgStore(pool) }),
  port: config.port,
  timeoutMs: config.shutdownTimeoutMs,
  onShutdown: () => pool.end(),
});
```

`test/ch05.test.mjs`, the tests:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { loadConfig } from '../config.mjs';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';

test('loadConfig applies defaults and parses numbers', () => {
  const config = loadConfig({ DATABASE_URL: 'postgres://u:p@db/notes' });
  assert.equal(config.port, 8080);
  assert.equal(config.shutdownTimeoutMs, 10000);
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT: '3000' }).port, 3000);
  assert.ok(Object.isFrozen(config));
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

// Starts fixtures/slow-server.mjs and resolves with its port and output so far.
async function startFixture(t, env = {}) {
  const child = spawn('node', ['fixtures/slow-server.mjs'], { env: { ...process.env, ...env } });
  t.after(() => child.kill('SIGKILL'));
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  while (!/listening on port (\d+)/.test(out)) await new Promise((r) => setTimeout(r, 20));
  return { child, port: Number(/listening on port (\d+)/.exec(out)[1]), output: () => out };
}

test('SIGTERM lets an in-flight request finish, then exits 0', async (t) => {
  const { child, port, output } = await startFixture(t);
  const inFlight = fetch(`http://localhost:${port}/slow`);
  await new Promise((r) => setTimeout(r, 100));
  child.kill('SIGTERM');
  const res = await inFlight;
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'finished');
  const [code] = await once(child, 'exit');
  assert.equal(code, 0);
  assert.match(output(), /cleanup ran/);
  assert.match(output(), /shutdown complete/);
});

test('a request that never finishes cannot block shutdown forever', async (t) => {
  const { child, port, output } = await startFixture(t, { SHUTDOWN_TIMEOUT_MS: '300' });
  fetch(`http://localhost:${port}/hang`).catch(() => {});
  await new Promise((r) => setTimeout(r, 100));
  const started = Date.now();
  child.kill('SIGTERM');
  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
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

1. Create a free Postgres database at [neon.tech](https://neon.tech) and copy its connection string.
2. From `notes-app/`, migrate it: `DATABASE_URL='<your Neon URL>' npm run migrate`.
3. In a personal Google Cloud project with billing turned on, store the URL as a secret and give Cloud Run access to it:

   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
   printf '%s' '<your Neon URL>' | gcloud secrets create notes-db-url --data-file=-
   PROJECT_NUMBER=$(gcloud projects describe $(gcloud config get-value project) --format='value(projectNumber)')
   gcloud secrets add-iam-policy-binding notes-db-url --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor
   ```
4. Deploy from source. Cloud Run builds the app from `package.json`, so no Dockerfile is needed yet:

   ```bash
   gcloud run deploy notes-app --source . --region us-central1 --allow-unauthenticated --set-secrets DATABASE_URL=notes-db-url:latest
   ```
5. Open the URL it prints and use your app.
6. Test the graceful shutdown for real. In one terminal, run a request loop against your URL. In another, deploy again. Every line should read `200`:

   ```bash
   while true; do curl -s -o /dev/null -w "%{http_code}\n" "$URL/notes"; sleep 0.2; done
   ```

<details><summary>Hint: what server.close() does</summary>

`server.close(callback)` stops accepting new connections immediately and calls `callback` once every open request has finished. Start your timeout before calling it, and call `.unref()` on the timer so it doesn't keep a finished process alive.

</details>

## Break it

1. **Start without config.** Unset `DATABASE_URL` and run `npm start`. It refuses to start and lists the problem. Now temporarily replace `loadConfig()` with a plain read of `process.env.DATABASE_URL` and start again. The server starts happily, then fails on the first request that needs the database. Restore `loadConfig()`.
2. **Skip graceful shutdown.** Comment out your signal handlers and run the Chapter 5 tests. The in-flight request dies with a network error, which is what users see on every deploy of a server without them. Restore the handlers.
3. **Leak a secret, locally only.** On a throwaway branch that you never push, commit a file containing `FAKE_KEY=abc123`, then delete the file in a second commit. Run `git log -p -S abc123`: the value is still in the history. Delete the branch. That's why a leaked secret must be rotated, not just deleted.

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

**1. Readiness that drains.** Add `/ready`. It checks the database with a 200 ms timeout and caches the result for 2 seconds, so a burst of health checks costs one query. On `SIGTERM`, it must start answering 503 before the server stops accepting connections, so the load balancer stops sending new traffic while in-flight requests finish. Done when a test shows `/ready` answering 503 after `SIGTERM` while a slow request still completes, and 100 quick readiness checks run one query.

**2. A zero-downtime rename.** Rename `notes.title` to `notes.heading` in production with expand and contract. Use at least three deploys, keep CI green at each, and make every migration safe for the code running at the time. Keep the request loop from the lab running across all the deploys: it must show zero errors. Record each step's migration and code change in your write-up. Done when `notes.heading` is live, `notes.title` is gone, and the loop logged zero errors across every deploy.

**3. A canary with automatic rollback.** Deploy a new revision with `gcloud run deploy --no-traffic`, then send it 10% of traffic with `gcloud run services update-traffic`. Write a script that watches the new revision's 5xx rate for five minutes and moves all traffic back if it passes 1%. Done when a deliberately broken revision gets 10% of traffic, and your script moves all traffic back within five minutes, unattended.

**4. Continuous deployment without keys.** Extend the GitHub Actions workflow so that a push to `main` runs the tests, then the migrations, then the deploy. Authenticate to Google Cloud with Workload Identity Federation, so no long-lived service account key is stored in GitHub. Done when a push to `main` deploys with no key stored in GitHub, and a failing test stops the workflow before the migrations run.

**5. Logs you can query.** Switch to structured logs: one JSON object per line with severity, request id, method, path, status and latency. Then, in Cloud Logging, find your slowest request from the last hour by filtering on those fields. Done when every log line parses as JSON with those fields, and one saved Cloud Logging query finds that request.

## Write-up

In `notes/ch05.md`, record your app's URL, the deploy steps you actually ran, and everything that broke on the way, with how you fixed it.

## At work

Find out how your team's service ships, and draw its pipeline next to the seven steps in this chapter:

1. Where config and flags live, and how they differ between environments.
2. How secrets reach the running binary.
3. The release process: presubmit checks, canaries, and rollout stages.
4. What the health checks test.
5. What the server does on `SIGTERM`, and how long its grace period is.

Pick one difference from this chapter's pipeline and ask your backend contact why it's there. Log the answer.

## Part I milestone

Part I is done when all four of these are true:

- [ ] The app is live at a public URL.
- [ ] Your UI lists, adds, filters and deletes notes.
- [ ] CI is green on your latest push.
- [ ] A redeploy under a request loop drops no requests.

Then set Chapters 1 to 5 to Done in the contents table on Start here, and start Part II.
