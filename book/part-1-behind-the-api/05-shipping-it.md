# 5 · Shipping it

Your notes app goes live: configured from the environment, shut down gracefully, tested on every push and deployed with your UI. When it's live, Part I is done.

## Configuration lives in the environment

The code is the same everywhere, while ports, database URLs and keys differ between your laptop, CI and production. So they live outside the code, in **environment variables**: names with text values that a process gets when it starts. `PORT=3000 npm start` sets one for that run, and Node reads it as `process.env.PORT`. A frontend build writes values such as Vite's `import.meta.env` into the bundle. A server reads its own at every start, so the same code runs everywhere, and a new value needs only a restart. Read those settings once, at startup, and validate them. If anything is missing or malformed, crash immediately with a message that lists every problem. A server that starts with bad config fails later instead, on the first request that needs the missing value, possibly at 3 a.m.

## Secrets never go in git

Passwords and API keys live in a secret manager, a service that stores them encrypted and gives each one only to the programs you allow. This chapter uses Google Cloud's Secret Manager. The secrets reach the app as environment variables at runtime. Treat anything ever committed to git as leaked, even in a private repo and even if deleted a minute later, because the history keeps it. If it happens, rotate the secret: make a new one, switch the app to it, and turn the old one off. Add `.env` to `.gitignore` on day one, and keep secrets out of error messages and logs.

## Graceful shutdown

A platform is a service that runs your code on its own machines, such as Google's Cloud Run in this chapter. It runs one or more **instances**, identical copies of your server, and it stops them all the time: on every deploy, when traffic falls, and when it moves work between machines. To stop one, it sends `SIGTERM`. That's a **signal**, a short message the operating system delivers to a process, and this one asks it to stop. After a grace period, 10 seconds on Cloud Run, it sends `SIGKILL`, which ends the process at once and which no program can catch. Pressing Ctrl-C sends `SIGINT`, which a server should treat like `SIGTERM`. A graceful server uses the grace period to:

1. stop accepting new connections,
2. finish the requests already in flight, closing each keep-alive connection once it goes idle,
3. close its database pool, then
4. exit, with code 0.

In Node, a signal arrives as an event, as in `process.on('SIGTERM', handler)`. With no handler, the process ends at once, in the middle of a request. With one, it keeps running until your code calls `process.exit(0)`. That number is the **exit code**: 0 says all went well, and any other number says something failed, which is how CI and platforms can tell. Say `SIGTERM` arrives 200 ms into a request that takes 500 ms. Without a handler, that user gets a network error. With a graceful one, the user gets an answer 300 ms later, and the process exits well within its 10 seconds.

The picture draws the graceful one. Pick **No handler** and watch what the signal cuts off. **Graceful, but a request hangs** shows why the server also needs a time limit of its own, 8 seconds in this chapter's deploy.

![The same signal at the same moment: a handler decides who notices](../images/ch05-sigterm.png)

*[Click here to play with this interaction](../assets/ch05-sigterm/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#c729c047-14d5).*

Cloud Run itself sends new requests elsewhere and lets in-flight ones finish before it sends `SIGTERM`, so there the handler mostly covers the exceptions. Kubernetes, which runs services across many machines (Chapter 13), can send `SIGTERM` while requests are still arriving. So can many setups on virtual machines (VMs), whole computers imitated in software. A server that skips this drops those requests on every deploy, and users see random failures that nobody can reproduce.

## Health checks

Platforms poll health endpoints, and the two kinds of failure do different things. A failed **liveness** check (`/health` here: the process is up and responding) makes the platform restart the instance. A failed **readiness** check (it can do useful work, for example reach the database) stops new traffic to that instance until it passes again. Keep both cheap. If every instance's readiness check queries a slow database, they all fail at once, and no instance gets traffic: a slowdown becomes an outage. Cloud Run makes neither check until you set one up: by default, it only waits for a new instance to accept a connection on its port.

## Migrations at deploy time

Run migrations as their own step, before new code takes traffic. Each migration must also work with the code that's still running, because old and new versions overlap during a rollout, while new instances replace old ones. New code must read rows that old code wrote, which is backward compatibility. Old code must keep working on rows that new code wrote, for example by ignoring a column it doesn't know, which is forward compatibility (Ref: DDIA: chapter 4 page 111-112). The data also outlives every version of the code: today's code still reads rows written years ago, unless a migration rewrites them (Ref: DDIA: chapter 4 page 129-131). Rename a column in one migration, and you break the old code: from that moment, every old instance that asks for `title` gets the error `column "title" does not exist`. To rename one with no downtime, use **expand and contract**. The table first grows to hold both columns, then shrinks to the new one, one step at a time, each a deploy or a change to the database:

1. Add the new column, which may be empty for now.
2. Write to both columns.
3. Copy the old data into the new column.
4. Read from the new column.
5. Let the old column be empty (drop its `NOT NULL`), then stop writing it.
6. Drop the old column, once no instance writes to it.

Start the copy only when every instance writes to both columns. Otherwise, a note saved by code that knows only the old column can miss the copy, and from step 4 on its title is gone from the app.

The picture stops in the middle of step 2, with two versions running. Go through the steps with **Next**, checking that both versions can work with the table as it is. Then press **Back** until step 2, press **Start the copy too early**, and go through the steps again, watching Buy milk.

![Two versions overlap in a rollout, so each step must suit both](../images/ch05-rename.png)

*[Click here to play with this interaction](../assets/ch05-rename/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#c729c047-14d5).*

## Continuous integration

CI runs your tests on every push, on a clean machine with its own Postgres, so a broken change is caught before it merges. It's the same idea as your team's presubmit checks. A clean machine also finds what yours hides, such as a package you installed but never added to `package.json`.

## The deploy pipeline

1. Push a commit.
2. CI installs dependencies and runs all tests.
3. Migrations run against the production database.
4. The platform builds the new version into an **image**, a package that holds your code, Node and everything else it needs, and starts **containers** from it. A container is a program running with its own private files and network (Chapter 13).
5. Health checks pass on the new instances.
6. Traffic moves to the new version.
7. Old instances get `SIGTERM`, finish their requests and exit.

In this chapter, a push starts only steps 1 and 2. You run the migrations and the deploy yourself, and Hard problem 4 automates them.

Step 6 above can happen in three ways. A **rolling** deploy replaces the instances a few at a time. A **blue-green** deploy starts a full second set, moves all the traffic to it at once, and keeps the old set ready in case you need to go back. A **canary** release gives the new version a small share of the traffic first, such as 5%. If its errors don't rise, it gets the rest, so a bad version hurts few users.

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

At first 6 of the 28 fail: 3 for Step 1, 2 for Step 2 and 1 for Step 3.

### Step 1: validated config

`config.mjs`, the starter:

```js
// Reads every setting from environment variables, once, at startup.
// Returns a frozen { port, databaseUrl, shutdownTimeoutMs }.
//   PORT                 optional, default 8080, a whole number from 1 to 65535
//   DATABASE_URL         required, must start with postgres:// or postgresql://
//   SHUTDOWN_TIMEOUT_MS  optional, default 10000, a whole number of milliseconds, 1 or more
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
//      idle connections (server.closeIdleConnections) until that callback runs. That skips a
//      connection that hasn't sent a request yet, and browsers open spare ones. So keep a list of
//      those (the server's 'connection' and 'request' events), and destroy any left after half a second,
//   3. run onShutdown (for example, closing the database pool), log "shutdown complete", exit 0.
// If that takes longer than timeoutMs, log "shutdown timed out" and exit 1.
export function startServer({ app, port, onShutdown = async () => {}, timeoutMs = 10000, log = console.log }) {
  const server = app.listen(port, (err) => {
    if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
    log(`listening on port ${server.address().port}`);
  });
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
}, 1000));
app.get('/hang', () => {}); // never answers
startServer({
  app,
  port: 0,
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 5000),
  onShutdown: async () => {
    console.log('cleanup started');
    await new Promise((r) => setTimeout(r, Number(process.env.CLEANUP_MS ?? 50))); // as closing a pool takes time
    console.log('cleanup ran');
  },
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

From now on, `npm start` needs `DATABASE_URL`, and it listens on port 8080 unless you set `PORT`. Cloud Run sets `PORT` itself, to the port it sends requests to. Neon, in the comment above, is the Postgres host you'll use in Step 5. It stops a database after 5 minutes without queries, which it calls scaling to zero, and starts it again at the next one. Locally, run `DATABASE_URL=postgres://localhost/notes_dev PORT=3000 npm start`.

`test/ch05.test.mjs`, the tests:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { loadConfig } from '../config.mjs';
import { createApp } from '../app.mjs';
import { createMemoryStore } from '../store-memory.mjs';

test('loadConfig applies defaults and parses numbers', () => {
  const config = loadConfig({ DATABASE_URL: 'postgres://u:p@db/notes' });
  assert.equal(config.port, 8080);
  assert.equal(config.databaseUrl, 'postgres://u:p@db/notes');
  assert.equal(config.shutdownTimeoutMs, 10000);
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT: '3000' }).port, 3000);
  assert.ok(Object.isFrozen(config));
  // Neon and many hosts write postgresql://, and numbers must be whole numbers, not just start with one.
  assert.equal(loadConfig({ DATABASE_URL: 'postgresql://db/notes', SHUTDOWN_TIMEOUT_MS: '500' }).shutdownTimeoutMs, 500);
  for (const PORT of ['1', '65535']) assert.equal(loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT }).port, Number(PORT));
  for (const PORT of ['80abc', '0', '65536', '-1', '3000.5']) {
    assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://db/notes', PORT }), /PORT/, `PORT=${PORT} must be refused`);
  }
  for (const SHUTDOWN_TIMEOUT_MS of ['10s', '-1', '0']) {
    assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://db/notes', SHUTDOWN_TIMEOUT_MS }), /SHUTDOWN_TIMEOUT_MS/, `SHUTDOWN_TIMEOUT_MS=${SHUTDOWN_TIMEOUT_MS} must be refused`);
  }
});

test('loadConfig lists every problem at once', () => {
  assert.throws(() => loadConfig({ PORT: 'eighty', SHUTDOWN_TIMEOUT_MS: 'soon' }),
    (err) => ['DATABASE_URL', 'PORT', 'SHUTDOWN_TIMEOUT_MS'].every((name) => err.message.includes(name)));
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
  const url = `http://localhost:${server.address().port}`;
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal((await fetch(`${url}/package.json`)).status, 404, 'serve public/ and nothing else');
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
  const spare = net.connect(port, 'localhost').on('error', () => {}); // open, with no request sent: browsers keep spares
  t.after(() => spare.destroy());
  const inFlight = keepAliveGet(t, `http://localhost:${port}/slow`);
  await new Promise((r) => setTimeout(r, 100));
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 50));
  await assert.rejects(fetch(`http://localhost:${port}/`), 'a new connection after SIGTERM must be refused');
  child.kill('SIGTERM'); // a second signal must change nothing: people press Ctrl-C twice
  child.kill('SIGINT');
  const res = await inFlight;
  assert.equal(res.status, 200);
  assert.equal(res.body, 'finished');
  assert.equal(await exited, 0);
  assert.ok(exitedAt() - res.at < 1000, 'exit soon after the last response, even when the client keeps its connection open');
  assert.match(output(), /slow request finished[\s\S]*cleanup ran[\s\S]*shutdown complete/, 'finish requests, then clean up');
  assert.equal(output().match(/cleanup started/g)?.length, 1, 'clean up once, however many signals come');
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
  // Nor can a cleanup that never finishes. Ctrl-C sends SIGINT, which must work the same way.
  const stuck = await startFixture(t, { SHUTDOWN_TIMEOUT_MS: '300', CLEANUP_MS: '60000' });
  stuck.child.kill('SIGINT');
  assert.equal(await stuck.exited, 1);
  assert.match(stuck.output(), /shutdown timed out/);
});
```

### Step 3: your UI

This part is yours: you're the frontend expert. In `app.mjs`, add `import { fileURLToPath } from 'node:url';` at the top, and add this line just before the 404 handler:

```js
app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
```

`express.static` is middleware that serves the files in a folder, so `GET /` answers with `public/index.html`. When no file matches, it calls `next()`, and your 404 handler answers. The rest of the line makes the folder's path absolute, so it works whichever folder you start Node from. Your page and your API now share one origin, so `fetch('/notes')` needs no CORS headers. Now build the UI in `public/`: list notes, add one, filter by tag and delete. Plain HTML and JavaScript is enough. If you use a framework, build its output into `public/`. To see it, run the app as in Step 2 and open `http://localhost:3000`.

### Step 4: CI on every push

Commit `package-lock.json`. The `.gitignore` at the repo root already covers `node_modules` and `.env`. GitHub Actions, GitHub's CI service, runs every workflow file it finds in `.github/workflows/` at the root of a repo. Part VII's workflow is already there, so move yours in beside it. From the repo root:

```bash
mkdir -p .github/workflows
mv notes-app/.github/workflows/ci.yml .github/workflows/
rm -r notes-app/.github
```

It contains:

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

For each push and pull request, this starts a fresh Linux machine. `services` runs Postgres beside your tests, from `postgres:16`, a ready-made image of Postgres 16. `pg_isready` asks Postgres whether it accepts connections, and `options` repeats that every 5 seconds until it says yes, so your tests never start too early. `ports` makes it answer on `localhost:5432`, the address in `TEST_DATABASE_URL`. The password may sit in this file, because that database holds only test data and is gone when the run ends. Each `uses` line runs a step someone else wrote: here, fetching your code and installing Node. `npm ci` installs exactly what `package-lock.json` lists, which is why you commit it.

Commit, and push your `ch05` branch:

```bash
git add -A
git commit -m "Run the tests on every push"
git push -u origin ch05
```

Then open the repo's **Actions** tab and the run called `ci`. All 28 tests run on a fresh machine, and the run ends with a green check mark.

### Step 5: deploy

This uses two hosted services, because both have free tiers: Google's Cloud Run runs the app, and Neon runs Postgres. Check their current limits before you start. Any platform that runs Node and offers Postgres works, such as Render, Fly.io or Railway.

The commands below touch six services, and the map shows which command reaches which. The items below introduce each one. Come back to it when a step fails.

![What your deploy commands set in motion](../images/ch05-deploy.png)

1. Create a free Postgres database at [neon.tech](https://neon.tech) and copy two connection strings: the pooled one, whose host contains `-pooler`, for the app, and the direct one, with pooling turned off, for migrations. Pick a Neon region close to Cloud Run's, not to you: `us-central1` is in Iowa, and every query makes that round trip. The pooled one goes through PgBouncer, which shares a few Postgres connections among many clients and lends one to each transaction in turn. Migrations need the direct one because of `migrate.mjs`'s advisory lock, Chapter 4's lock on a number. It belongs to one connection until that connection closes. The pooler may run your next statement on another connection, so it doesn't support such locks. In both strings, change `sslmode=require` to `sslmode=verify-full`, which encrypts the connection and checks the server's certificate and name, as in Chapter 2. pg already treats the two the same, and prints a `SECURITY WARNING` for the first.
2. From `notes-app/`, migrate with the direct connection string. `read -rs` waits while you paste the string and press Enter. It shows nothing, so the password stays off your screen and out of your shell history. The second command then prints `applied 001_init.sql`:

   ```bash
   read -rs NEON_DIRECT_URL
   DATABASE_URL="$NEON_DIRECT_URL" npm run migrate
   ```
3. Install `gcloud`, Google Cloud's command-line tool, and sign in with your personal account. `gcloud init` opens your browser, then asks which project to use. Pick or create a personal one, and [turn on billing](https://docs.cloud.google.com/billing/docs/how-to/modify-project) for it:

   ```bash
   brew install --cask gcloud-cli
   gcloud init
   ```

   Then store the pooled URL as a secret and give Cloud Run access to it. When it stops at `read`, paste the pooled string and press Enter:

   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
   read -rs NEON_POOLED_URL
   printf '%s' "$NEON_POOLED_URL" | gcloud secrets create notes-db-url --data-file=-
   PROJECT_NUMBER=$(gcloud projects describe $(gcloud config get-value project) --format='value(projectNumber)')
   gcloud secrets add-iam-policy-binding notes-db-url --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor
   gcloud projects add-iam-policy-binding $(gcloud config get-value project) --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/run.builder
   ```

   The first command turns on four services: Cloud Run, Cloud Build, which builds your image, Artifact Registry, which stores it, and Secret Manager. The third passes the URL to `gcloud` through a pipe, so it never shows in your shell history. The last two decide what your app may do. It runs as a **service account**, an account for a program instead of a person. By default, that's one whose name starts with the project's number, which the fourth command looks up. Each of the last two grants it a role, a named set of permissions: to read this secret, and to build from source, which newer organizations no longer grant automatically.
4. Deploy from source. Cloud Run builds the image for you, so you need no Dockerfile, the recipe for an image, until Chapter 13. Do add two small files, and commit them. A [Procfile](https://docs.cloud.google.com/docs/buildpacks/about-procfile) names the command to start. Without it, Cloud Run uses `npm start`, and then `SIGTERM` never reaches Node, as Chapter 13 explains. `.gcloudignore` lists what not to upload. `gcloud` doesn't see the `.gitignore` at the repo root, so without this file it uploads any `.env` you have, and `node_modules`:

   ```bash
   echo 'web: node server.mjs' > Procfile
   printf '%s\n' node_modules/ .env '.env.*' > .gcloudignore
   gcloud run deploy notes-app --source . --region us-central1 --allow-unauthenticated --max 2 --set-secrets DATABASE_URL=notes-db-url:latest --set-env-vars SHUTDOWN_TIMEOUT_MS=8000
   ```

   `--source .` uploads this folder, and `--region` picks Google's data centers in Iowa. `--allow-unauthenticated` lets anyone open the URL, as a public site needs. `--max 2` runs at most two instances, which caps the bill if someone floods your app. `--set-secrets` fills `DATABASE_URL` from the newest version of your secret, and `--set-env-vars` sets an ordinary variable. The first deploy asks to create a repository for your images: answer `y`. It takes a few minutes, and ends with `Service URL:` and your app's address. If it fails, or the page answers 500, the command in item 6 shows your app's log. Every deploy makes a new **revision**, one version of your code and its settings.

   The app has no sign-in until Chapter 6, so anyone who finds the address can read and delete your notes. Put nothing private in it.

   Cloud Run sends `SIGKILL` 10 seconds after `SIGTERM`, so the deploy sets `SHUTDOWN_TIMEOUT_MS` to 8000: your own timeout then fires, and logs, before the kill.
5. Open the URL it prints and use your app. The first request after a quiet spell is slower, because Cloud Run scales to zero too. The time to start an instance for a waiting request is called a **cold start**.
6. Check a redeploy under load. In one terminal, run this request loop, which asks your service for the notes about five times a second and prints each status code. In another, from `notes-app/`, run item 4's `gcloud run deploy` command again. Every line should read `200`. Ctrl-C stops the loop:

   ```bash
   URL=$(gcloud run services describe notes-app --region us-central1 --format='value(status.url)')
   while true; do curl -s -o /dev/null -w "%{http_code}\n" "$URL/notes"; sleep 0.2; done
   ```

   On Cloud Run this mostly tests the rollout, because Cloud Run moves new requests to the new revision and lets old instances finish before it sends `SIGTERM`. To see your own handler run, wait until Cloud Run stops the old revision's idle instances, which can take 15 minutes. Then look for `shutdown complete` in the logs:

   ```bash
   gcloud run services logs read notes-app --region us-central1 --limit 50
   ```
7. Keep the service, because Chapter 7 deploys to it again. To take it all down one day, delete the project, if it holds nothing else, with `gcloud projects delete` and the project's id. Otherwise delete the service, the secret and the images, then the database in Neon's console:

   ```bash
   gcloud run services delete notes-app --region us-central1
   gcloud secrets delete notes-db-url
   gcloud artifacts repositories delete cloud-run-source-deploy --location us-central1
   ```

<details><summary>Hint: what server.close() does</summary>

`server.close(callback)` stops accepting new connections at once, and closes the connections that are idle right then. Its `callback` runs only when every connection has closed. A keep-alive connection that was busy stays open after its response, until the client hangs up, so call `server.closeIdleConnections()` every 100 ms or so until the callback runs. That skips a connection that hasn't sent any request yet. Chrome keeps a spare one open, so if you don't close those too, Ctrl-C with your page open waits out the whole timeout. Start your timeout before calling `close`, and call `.unref()` on the timer so it doesn't keep a finished process alive. A second Ctrl-C would run all of this again, and pg refuses to end a pool twice, which is why a second signal must do nothing.

</details>

## Break it

1. **Start without config.** Unset `DATABASE_URL` and run `npm start`. It refuses to start, with an error that names `DATABASE_URL` (the reference prints `Invalid configuration:` and `- DATABASE_URL is required`). Now temporarily replace `loadConfig()` with `{ databaseUrl: process.env.DATABASE_URL, port: 3000 }`, and start again. The server starts happily, then `GET /notes` answers 500, and the log shows an error from pg's fallback settings. With no URL, pg signs in as your system user, to a database of the same name, so on a Mac you'll see `database "<your user name>" does not exist`. Restore `loadConfig()`.
2. **Skip graceful shutdown.** Comment out your signal handlers and run the Chapter 5 tests. The in-flight request dies with `socket hang up`, which is what users see on every deploy of a server without them. The timeout test fails with `null !== 1`: the signal killed the process, so it has no exit code. Restore the handlers.
3. **Leak a secret, locally only.** Commit your work first. Then make a throwaway branch that you never push, commit a fake key, delete it in a second commit, and look for it in the history:

   ```bash
   git switch -c leak-test
   echo 'FAKE_KEY=abc123' > leak.txt
   git add leak.txt && git commit -m 'Leak a key'
   git rm leak.txt && git commit -m 'Remove the key'
   git log -p -S abc123 -- leak.txt
   git switch - && git branch -D leak-test
   ```

   `-S` shows every commit that added or removed that text. Both do, so the value is still in the history. That's why a leaked secret must be rotated, not just deleted. The file isn't named `.env`, because the repo's `.gitignore` already ignores that name.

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

Expand and contract, one step at a time. Add the new column, write both, copy the old data across, read the new column, then stop writing the old one. Drop it once no running instance writes to it. At every step, the running code and the schema stay compatible.

</details>

**5. Why can a health check that queries the database turn a slowdown into an outage?**

<details><summary>Answer</summary>

When the database slows down, every instance's check fails at the same moment. The load balancer then removes every instance, so nothing serves at all, including requests that didn't need the database.

</details>

## Hard problems

**1. Readiness that drains.** Add `/ready`. It checks the database with a 200 ms timeout and caches the result for 2 seconds, so a burst of health checks costs one query. On `SIGTERM`, it must start answering 503 before the server stops accepting connections, so the load balancer stops sending new traffic while in-flight requests finish. Make that wait an option of `startServer` that defaults to 0, because the lab's shutdown test expects new connections to be refused at once. Every instance shares the database, so a slow database fails them all at once: the outage in Check 5. Decide how your check avoids that, for example by failing only after several timeouts in a row. Done when a test shows `/ready` answering 503 after `SIGTERM` while a slow request still completes, 100 quick readiness checks run one query, and your write-up explains your choice.

**2. A zero-downtime rename.** Rename `notes.title` to `notes.heading` with expand and contract, on real infrastructure you can throw away: a Neon branch (a copy of your database that you can change without touching the original), a second Cloud Run service and a git branch you never merge. Every later chapter's code and tests use `title`, so the rename must not reach `main`. Use at least three deploys, keep CI green at each by updating the tests that use `title` as you go, and make every migration safe for the code running at the time. Keep the request loop from the lab running across all the deploys: it must show zero errors. Record each step's migration and code change in your write-up. Done when `notes.heading` is live, `notes.title` is gone, and the loop logged zero errors across every deploy.

**3. A canary with automatic rollback.** Deploy a new revision with `gcloud run deploy --no-traffic`, then send it 10% of traffic with `gcloud run services update-traffic`. Write a script that watches the new revision's 5xx rate for five minutes and moves all traffic back if it passes 1%. Break the revision inside a request handler, not at startup: a revision that fails its startup check never gets traffic at all. When you're done, run `gcloud run services update-traffic notes-app --to-latest --region us-central1`, because after `--no-traffic`, later deploys don't get traffic on their own. Done when a deliberately broken revision gets 10% of traffic, and your script moves all traffic back within five minutes, unattended.

**4. Continuous deployment without keys.** Extend the GitHub Actions workflow so that a push to `main` runs the tests, then the migrations, then the deploy. Don't store a service account key in GitHub: it's a file that signs in as that account until someone deletes it. Use Workload Identity Federation instead. GitHub signs a short-lived token that says which repository is running, and Google Cloud trades it for access that soon expires. Done when a push to `main` deploys with no key stored in GitHub, and a failing test stops the workflow before the migrations run.

**5. Logs you can query.** Switch to structured logs: one JSON object per line with severity, request id, method, path, status and latency. Keep the old text line as the `message` field: Cloud Logging, the searchable store that collects what your app prints on Cloud Run, shows that field as each entry's summary, and Chapter 3's log test still finds the text there. This is a first pass, and Chapter 11 does structured logging properly. Done when every line your server logs parses as JSON with those fields, and a saved Cloud Logging query, such as `jsonPayload.latencyMs > 500`, lists the last hour's slow requests (`jsonPayload` holds the fields of your JSON line).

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
