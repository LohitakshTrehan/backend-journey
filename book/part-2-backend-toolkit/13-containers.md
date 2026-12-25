# 13 · Containers, scaling and how services run

Your app becomes one image that runs the same way wherever containers run: on your laptop, in CI and in the cloud. You'll run three copies of it behind a load balancer, keep every process running with a supervisor, and watch a copy crash in the middle of traffic without a single read failing.

## You already ship bundles

A frontend build turns your source into a bundle, and a lockfile pins every dependency, so the same commit builds the same app. A container image does that for a whole server: your code, `node_modules`, Node itself, and the Linux libraries under it, in one artifact.

| On the frontend | On the backend |
| --- | --- |
| `package-lock.json` pins your dependencies | An image pins everything: the operating system's files, Node, `node_modules` and your code |
| A CDN serves your bundle from many servers | A load balancer spreads requests over many copies of your app |
| You reload a tab that crashed | A supervisor restarts a process that crashed |

A running container is an ordinary Linux process with a private view of the machine. Linux **namespaces** give it its own process ids, filesystem, network and hostname, and **cgroups** (control groups) cap how much CPU and memory it may use. So your app can be process 1 inside its container, while the machine knows it as process 48213.

A container isn't a virtual machine, which imitates a whole computer and boots an operating system of its own. The **kernel** is the core of an operating system, the part that runs processes and talks to the hardware. Every container shares the kernel of its host, the machine it runs on, so there's nothing to boot, and it starts in about a second. A Mac has no Linux kernel to share. So Colima or Docker Desktop runs one small Linux virtual machine, and your containers run inside it.

Look for the kernel in each of these. Containers share one, and on a Mac it's the virtual machine's.

![Containers share one kernel; on a Mac it belongs to a virtual machine](../images/ch13-kernel.png)

## Images and layers

A Dockerfile is a list of steps for building an image, and each step that changes files makes a **layer**, which holds just the files it added or changed. An image is its layers stacked in order, as a branch is its commits. In the lab's image, the layer from `npm ci` is 69 MB, and the one with your code is under half a megabyte. Docker caches layers, and reuses one as long as that step and everything before it are unchanged. So order matters: copy `package.json` and `package-lock.json`, run `npm ci`, and only then copy your code. A code change then reuses the dependency layer. In this lab's sandbox, a rebuild after a one-line change took 0.36 seconds in that order, and 7.2 seconds with the code copied first, because every rebuild ran `npm ci` again.

Here are both orders after that one-line change. Count what rebuilds, then try **Add a dependency**.

![A changed layer rebuilds, and so does every layer on top of it](../images/ch13-layers.png)

*[Click here to play with this interaction](../assets/ch13-layers/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5345c507-42ce).*

The first step names a **base image** to start from. `node:22-slim` comes from Docker Hub, a public registry, which is to images what npm is to packages. The part after the colon is its tag, which picks a version: here Node 22 on a small Debian Linux.

These are the steps you'll meet in the lab, and the [reference](https://docs.docker.com/reference/dockerfile/) has the rest:

| Step | What it does |
| --- | --- |
| `FROM <image>` | Starts from that image |
| `WORKDIR <folder>` | Sets the folder that later steps work in, and makes it if it's missing |
| `ENV <name>=<value>` | Sets an environment variable, for later steps and for the running app |
| `COPY <from> <to>` | Copies files from your folder into the image |
| `RUN <command>` | Runs a command once, while the image is being built, and keeps the files it leaves |
| `USER <name>` | Runs later steps, and the app, as that user |
| `EXPOSE <port>` | Notes which port the app listens on. It opens nothing: `docker run -p` does that |
| `CMD <command>` | The command a container runs each time it starts |

Three more rules from the lab's Dockerfile:

- **A `.dockerignore`.** It keeps `node_modules`, tests, `.env` files and `.git` out of the build. Some packages contain compiled code, which runs on one operating system only. Your Mac's `node_modules` were installed for macOS, and the image installs its own, for Linux.
- **`npm ci --omit=dev`.** It installs exactly what the lockfile says, without the test tools.
- **`USER node`.** The `node` image comes with an unprivileged user. If an attacker gets code running inside your app, they shouldn't be root, even inside a container. Unless you set Docker up otherwise, root in a container counts as root to the host's kernel too, so a bug that lets them out would give them the whole machine.

The lab's image is 408 MB, most of it the `node:22-slim` base it starts from.

An image is also built for one kind of processor. Built on your M1, it's for ARM, while Cloud Run runs only images for x86-64, the Intel and AMD kind. `docker build --platform linux/amd64` makes one of those. Chapter 5's deploy command doesn't need it, because Cloud Run builds the image itself, from now on with your Dockerfile.

## PID 1 and signals

PID is short for process id, and the first process in a container gets number 1. `docker stop` sends SIGTERM to that PID 1, waits 10 seconds, then sends SIGKILL. Chapter 5's graceful shutdown works only if that SIGTERM reaches Node. How you write `CMD` decides whether it does:

| `CMD` | What runs as PID 1 | `docker stop`, measured |
| --- | --- | --- |
| `["node", "server.mjs"]`, the exec form | Node | 0.19 s, exit code 0, after a graceful shutdown |
| `node server.mjs`, the shell form | `/bin/sh -c node server.mjs` | 10.2 s, exit code 137: Docker gave up and killed it |
| `["npm", "start"]` | npm, which runs a shell, which runs Node | 0.7 s, exit code 1, and Node never saw SIGTERM |

Follow the signal down each of these three containers, and find the last process it reaches. The paragraphs below say why it stops there.

![SIGTERM goes to process 1, and only one of these gets it to Node](../images/ch13-pid-1.png)

An exit code of 0 means success. One above 128 usually means that a signal ended the process: 137 is 128 + 9, and 9 is SIGKILL's number.

Normally, SIGTERM ends a process that has no handler for it. Linux makes an exception for PID 1, which receives only the signals it has handlers for, apart from a SIGKILL from outside. The shell has none for SIGTERM, so as PID 1 it never notices it, and never passes it on to Node.

npm does have a handler, and it passes SIGTERM to the shell it started. That shell isn't PID 1, so it dies, and then npm exits. When PID 1 exits, Linux kills every other process in the container, so Node goes down mid-request. Of these three, only the exec form lets your shutdown code run.

PID 1 has a second job. When a process ends, it stays in the kernel's process table as a **zombie** until its parent collects its exit status, which is called reaping. A zombie runs nothing, but it takes a place in the table, and once that's full, no new process can start. If a parent exits first, its children are orphans, and Linux makes PID 1 their new parent, so PID 1 must reap them. Node reaps only the children it started itself, so dead orphans would pile up.

`compose.yaml` is the file that tells Docker Compose which containers to run together, and how. In it, `init: true` puts a tiny init process, Unix's name for the first process, in front of Node. It passes signals on and reaps zombies.

## Supervisors and restart policies

A process that crashes stays down until something starts it again. That something is a **supervisor**, and every platform has one: systemd, which starts and watches the programs on most Linux servers, Docker's restart policy, Kubernetes, Cloud Run, and Borg at Google. They share three ideas, and you'll build all three into `supervisor.mjs`:

- **Restart, but not at once.** A program that crashes on startup would otherwise restart hundreds of times a second. Docker waits 100 ms before the first restart, then doubles the wait each time, up to a minute. Once a container has run for 10 seconds, its next wait is 100 ms again.
- **Notice a crash loop.** A restart helps when the crash was bad luck. It can't fix a missing setting or a broken build: that program crashes again every time. After too many restarts in a short time, stop and say so. Docker's `on-failure:5` policy gives up after 5 attempts. Kubernetes never gives up: it keeps trying, up to 5 minutes apart, and shows the state as `CrashLoopBackOff`.
- **Stop cleanly.** On shutdown, pass SIGTERM to every child, wait for them to finish, and kill only the ones that don't.

The lab's containers use the policy `unless-stopped`: start again after any exit, unless you stopped the container yourself. Docker's restart policies apply to containers that exit on their own. `docker stop` and `docker kill` count as you stopping the container, so it stays down: in the lab, `docker kill` left a copy exited with code 137 and 0 restarts. Killing the Node process inside the container counts as a crash, and Docker had the copy running again 0.2 seconds later.

Health checks are a separate question. In `compose.yaml`, a copy's health check calls `/health` every 5 seconds. Docker marks a copy that fails it `unhealthy`, but doesn't restart it: a test container that failed every check kept running, with 0 restarts. Compose uses health to decide start-up order, and Kubernetes, which calls a health check a probe, gives each kind its own action. A failed liveness probe restarts the container, and a failed readiness probe only takes it out of the load balancer, as Chapter 5 described.

## Many copies behind a load balancer

Chapter 3 promised this: because the app keeps nothing between requests, any copy can serve any request. Notes and sessions live in Postgres, and the cache and the queue live in Redis. So you can run three copies, and put a load balancer in front of them. Running more copies is scaling out, or horizontal scaling; a bigger machine is scaling up, or vertical scaling. Scaling out is easy for a stateless service like this app, because any copy can answer any request. It is hard for a stateful system like Postgres, because a second copy needs the same data, and a note written to one must reach the other. That's why every copy of the app still shares one database (Ref: DDIA: chapter 1 page 17-18). Chapters 19 and 20 spread a database over several machines.

In `compose.yaml`, `deploy.replicas: 3` starts three copies of the app. Compose puts all the containers on one private network, where the name of each entry in the file, such as `app` or `redis`, works as a host name. Docker's own DNS answers the name `app` with all three addresses. Finding a service's running copies by name is called **service discovery**.

nginx (say "engine x") is a web server, and here it's the reverse proxy from Chapter 1. It takes each request on port 8080, passes it to one copy of the app, and passes the answer back. It hands requests to the copies in turn, which is called round robin. In the lab, 9 requests went 3 to each copy.

![Three copies behind one door, restarted when they crash](../images/ch13-compose.png)

nginx doesn't see Docker's health checks. It learns that a copy is down when a request to it fails, and then leaves that copy out for 10 seconds. A copy that hangs does more harm than one that crashed: it accepts its third of the requests, and each one waits 60 seconds before nginx gives up on it.

When a request fails, nginx sends it to the next copy, but only when that's safe. If it can't connect to a copy, it sends the request to the next, whatever the method. If it had already sent the request when the copy died, it tries again for any method except POST, PATCH and LOCK, the ones nginx treats as not idempotent. (LOCK belongs to WebDAV, an HTTP extension for editing files on a server.) It won't resend a POST that it already sent, because the dead copy may have created the note before it died. A resent DELETE does no harm, though it can answer 404 if the dying copy had already deleted the note. That's the retry problem from Chapter 10, and an idempotency key is what makes a client's own retry safe. In one measured run, 3,000 GETs ran while one copy was killed, and all 3,000 got a 200; the Docker test and Hard problem 1 use 300.

Running copies changes a few things that earlier chapters promised:

| What | With one process | With three copies |
| --- | --- | --- |
| Sessions, idempotency keys (Chapters 6 and 10) | In Postgres | Shared by every copy: nothing changes |
| The cache's stampede guard (Chapter 8) | One load per key | Up to three loads per key: one per copy |
| Queue depth (Chapter 11) | Reported once | Reported by each copy: use `max`, not `sum` |
| The worker (Chapter 9) | One process | Two copies share the stream through the consumer group |
| Postgres | One | Still one: every copy's queries meet there |

## How services run in production

`compose.yaml` runs everything on one machine. In production, an **orchestrator** does the same jobs across many machines. It also picks a machine for each container, and starts it on another one when that machine dies. The ideas map one to one:

| In this lab | Kubernetes | Cloud Run |
| --- | --- | --- |
| A container from the image | A pod | An instance |
| `deploy.replicas: 3` | A Deployment's replicas | Instances, added and removed with traffic |
| nginx and Docker's DNS | A Service | Its own load balancing |
| `restart: unless-stopped` | A restart policy, and `CrashLoopBackOff` | Restarts a failed instance |
| The `/health` check | Liveness and readiness probes | Its own health checks |

In Kubernetes, you write down what should be running, and it keeps changing what is running until the two match. A **pod** is one or more containers that run together on one machine and share an address. A **Deployment** keeps a set number of identical pods running, and replaces them when you ship a new image. A **Service** gives those pods one fixed name and address, and spreads connections over them.

Kubernetes grew out of lessons from Borg, which runs Google's services, as the paper "Borg, Omega, and Kubernetes" describes. For example, Kubernetes gives each pod its own IP address, because on Borg the jobs on a machine shared its address and needed unique ports. Your team's service runs on systems built on the same ideas: an image, a number of copies, a health check, and a supervisor that restarts what fails.

## Read alongside

**Core, this week:**

- **DDIA** chapter 1, section "Scalability", subsection "Approaches for Coping with Load", page 17-18, on scaling up, scaling out and stateless services. Then the introduction to Part II, "Distributed Data", page 145-148, sections "Scaling to Higher Load" and "Shared-Nothing Architectures".
- **AlgoMaster** Operating Systems: [Containers vs Virtual Machines](https://algomaster.io/learn/operating-systems/containers-vs-virtual-machines), [Linux Namespaces](https://algomaster.io/learn/operating-systems/namespaces), [Control Groups](https://algomaster.io/learn/operating-systems/cgroups) and [PID 1 and Signal Handling](https://algomaster.io/learn/operating-systems/pid-1-and-signal-handling). System Design: [What are Load Balancers?](https://algomaster.io/learn/system-design/load-balancers) and [Load Balancing Algorithms](https://algomaster.io/learn/system-design/load-balancing-algorithms).
- **Free:** Docker's [best practices for building images](https://docs.docker.com/build/building/best-practices/), and its page on [restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/).

**Go deeper:**

- **DDIA** chapter 8, section "Faults and Partial Failures", page 274-277, on why one failed part shouldn't take down the rest.
- **AlgoMaster** System Design Interviews: [Docker Deep Dive](https://algomaster.io/learn/system-design-interviews/docker) and [Kubernetes Deep Dive](https://algomaster.io/learn/system-design-interviews/kubernetes). Operating Systems: [Container File Systems](https://algomaster.io/learn/operating-systems/container-file-systems), [Container Resource Failures](https://algomaster.io/learn/operating-systems/container-resource-failures) and [Container Security](https://algomaster.io/learn/operating-systems/container-security). System Design: [Service Discovery](https://algomaster.io/learn/system-design/service-discovery) and [Rolling Deployments](https://algomaster.io/learn/system-design/rolling-deployments). Newsletter: [How Load Balancers Actually Work](https://blog.algomaster.io/p/how-load-balancers-actually-work) and [HeartBeats: How Distributed Systems Stay Alive](https://blog.algomaster.io/p/heartbeats-in-distributed-systems).
- **Free:** Google's [Large-scale cluster management at Google with Borg](https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/) and [Borg, Omega, and Kubernetes](https://research.google/pubs/borg-omega-and-kubernetes/). Kubernetes on [liveness, readiness and startup probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/). nginx's [upstream module](https://nginx.org/en/docs/http/ngx_http_upstream_module.html). The Twelve-Factor App on [processes](https://12factor.net/processes) and [disposability](https://12factor.net/disposability).
- **Jordan has no life** (YouTube): [Load Balancing](https://www.youtube.com/watch?v=PERKHUJYotM), [Monolith vs. Microservices + Docker + Kubernetes](https://www.youtube.com/watch?v=kDHb99gTByU), and [Borg](https://www.youtube.com/watch?v=49rLFlcm6U8), a walk through the Borg paper above.

## Lab

You installed Docker in Chapter 11. This lab also needs Compose: check that `docker compose version` prints a version. If Docker says `compose` isn't a docker command, go back to Chapter 11's install step for the Compose and Buildx plugins. Then, from the repo root:

```bash
cp -R starters/ch13/. notes-app/
cd notes-app
npm test
```

The copy adds these files and replaces none:

- `supervisor.mjs`, the starter, and `fixtures/supervised-child.mjs`, a stand-in server for its tests
- `Dockerfile`, a starter, and `.dockerignore`, which is complete
- `compose.yaml` and `deploy/nginx.conf`, which are complete
- `test/ch13.test.mjs`, the 8 supervisor tests
- `test/ch13-docker.test.mjs`, 4 tests that build the image and start `compose.yaml`. They take a minute or two, so they run only when you ask.

All 100 earlier tests still pass. The 8 supervisor tests fail, and the 4 Docker tests are reported as skipped.

### Step 1: the supervisor

`supervisor.mjs`, the starter:

```js
// Runs copies of a program and keeps them running: a small version of what Docker's restart policy,
// systemd and Kubernetes do for every service. Run it as a program, from notes-app/:
//   COPIES=3 BASE_PORT=8081 node supervisor.mjs server.mjs
// That runs three copies of `node server.mjs`, on ports 8081, 8082 and 8083. SIGTERM stops them all.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';

export function supervise({
  command,
  args = [],
  copies = 1,
  env = () => ({}), // extra environment variables for copy i, such as { PORT: String(8081 + i) }
  backoffMs = (restart) => Math.min(30_000, 1000 * 2 ** (restart - 1)), // the wait before restart 1, 2, 3...
  maxRestarts = 5, // a copy that needs more restarts than this within windowMs is crash-looping: give up on it
  windowMs = 60_000,
  stopTimeoutMs = 10_000, // how long stop() waits before it kills what's still running
  log = console.log,
  stdio = 'inherit',
}) {
  // TODO: start `copies` copies of the program, and keep them running.
  //   - Copy i runs spawn(command, args, { env: { ...process.env, ...env(i) }, stdio }).
  //   - When a copy exits by itself, whatever its exit code or signal, restart it after backoffMs(n)
  //     milliseconds, where n counts that copy's exits within the last windowMs, this one included: 1
  //     for the first, 2 for the second... An exit leaves the count once it is windowMs old.
  //   - A copy that would need more than maxRestarts restarts within windowMs is crash-looping:
  //     log it and give up on it (state 'failed') instead of restarting it.
  //   - A failed spawn, such as a command that doesn't exist, can emit both 'error' and 'exit':
  //     handle each exit once.
  //   - stop(signal = 'SIGTERM') sends signal to every running copy and restarts nothing from then on,
  //     not even copies waiting out a backoff. Copies still running after stopTimeoutMs get SIGKILL.
  //     It resolves to the same value as done. Calling it twice is safe.
  //   - done resolves once every copy is 'stopped' or 'failed': to { code: 1 } if any copy failed,
  //     otherwise { code: 0 }.
  //   - copies() returns [{ copy, pid, state, restarts }], where state is 'running', 'waiting'
  //     (out a backoff), 'stopped' or 'failed', and restarts counts every restart so far.
  throw new Error('not implemented');
}

// Run as a program: supervise COPIES copies of `node <args>`, and stop them all on SIGTERM or Ctrl-C.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) { // also through a symbolic link
  const basePort = process.env.BASE_PORT ? Number(process.env.BASE_PORT) : null;
  // Before the first copy starts: a signal that finds no handler kills the supervisor and leaves its copies running.
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => supervisor.stop('SIGTERM'));
  const supervisor = supervise({
    command: process.execPath,
    args: process.argv.slice(2),
    copies: Number(process.env.COPIES ?? 1),
    env: (i) => ({ COPY: String(i), ...(basePort && { PORT: String(basePort + i) }) }),
  });
  const { code } = await supervisor.done;
  console.log(`supervisor exiting with code ${code}`);
  process.exit(code);
}
```

The tests run the fixture in four moods: steady, crashing once, crashing every time, and ignoring SIGTERM. When they pass, run three copies of the real server on ports 8081 to 8083, with your usual `DATABASE_URL` and `REDIS_URL` set, but not `GRPC_PORT`: three copies can't share one gRPC port, so two of them would crash at start until the supervisor gave up on them.

```bash
COPIES=3 BASE_PORT=8081 node supervisor.mjs server.mjs
```

In another terminal, kill copy 1, the one on port 8082. The reference logs each copy's pid as it starts; if yours doesn't, `lsof -t -i tcp:8082 -sTCP:LISTEN` prints it. `kill -9 <pid>` sends SIGKILL. The reference then logs `copy 1 was killed by SIGKILL: restarting it in 1000 ms`, and a second later that copy is listening again. Ctrl-C stops all three cleanly, and the supervisor exits with code 0.

### Step 2: the Dockerfile

`Dockerfile`, the starter:

```dockerfile
# The notes app as a container image. Build it from notes-app/ with: docker build -t notes-app .
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
# TODO: copy package.json and package-lock.json, then RUN npm ci --omit=dev. Doing that before you copy
#   the code puts the dependencies in a layer of their own, which Docker reuses until package*.json change.
# TODO: copy the rest of the code. .dockerignore keeps node_modules, tests and secrets out.
# TODO: switch to the unprivileged user that the node image provides: USER node.
EXPOSE 8080
# TODO: use the exec form, a JSON array, so that node is the main process and receives SIGTERM itself.
CMD node server.mjs
```

Finish it, then build and try it. `/health` needs no database, so any well-formed `DATABASE_URL` will do. Stop your app from `npm start` first, because this container uses port 8080 too. If the `until` loop never ends, press Ctrl-C, and `docker logs notes-try` says why:

```bash
docker build -t notes-app .
docker run --rm notes-app id -u
docker run -d --name notes-try -p 127.0.0.1:8080:8080 -e DATABASE_URL=postgres://nobody@localhost/none notes-app
until curl -sf localhost:8080/health; do sleep 0.2; done
docker stop notes-try
docker logs notes-try
docker rm notes-try
```

`docker build` makes an image from this folder, the `.`, and `-t` names it. The first build downloads the base image; later ones print `CACHED` for each layer they reuse. `docker run` starts a container: `--rm` deletes it when it exits, `-e` sets an environment variable, and a command after the image's name replaces `CMD`.

`id -u` prints 1000, the number of the `node` user; root is 0. The loop ends by printing `{"ok":true}`. `docker stop` returns in well under a second, and the log ends with `shutdown complete`. `docker history notes-app` lists the image's layers and their sizes.

The `until` loop waits for the server to answer before anything stops it. A container takes a moment to start, and until `server.mjs` has set up its SIGTERM handler, Node, as PID 1, ignores SIGTERM. Stop it in that moment, and `docker stop` waits 10 seconds and kills it, just like Break it 1, even with a correct Dockerfile.

### Step 3: three copies behind nginx

Read `compose.yaml` first. This is the app's part of it:

```yaml
  app:
    build: .
    init: true          # a tiny init process as PID 1: it passes signals on and reaps zombie processes
    restart: unless-stopped
    deploy:
      replicas: 3
    environment: &app-env
      DATABASE_URL: postgres://postgres:dev-only-password@postgres:5432/notes
      REDIS_URL: redis://redis:6379
      PUBLIC_URL: http://localhost:8080
      SECURE_COOKIES: "false"   # plain HTTP on localhost
      OTEL_EXPORTER_OTLP_ENDPOINT: http://lgtm:4318
      SHUTDOWN_TIMEOUT_MS: "8000"
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:8080/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
      interval: 5s
      timeout: 2s
      retries: 3
    depends_on:
      migrate: { condition: service_completed_successfully }
      redis: { condition: service_healthy }
```

Five things in this file are new:

- **Host names.** Inside a container, `localhost` is the container itself, not your Mac. So the app reaches Postgres at `postgres:5432` and Redis at `redis:6379`, by their names in this file.
- **`&app-env`** is YAML's way to name a block. The worker reuses the same settings with `*app-env`.
- **`healthcheck`** runs a one-line Node program inside the container, because the slim image has no curl. After 3 failures in a row, Docker marks the copy `unhealthy`.
- **`127.0.0.1` in `ports`**, further down the file, means that only your Mac can reach the app and Grafana. A port published without it is open to everyone on the same network, and this Grafana lets any visitor in as an admin.
- **Volumes**, further down the file, are folders that Docker keeps outside the containers. A container's own files are deleted with it, so Postgres and Redis keep theirs in volumes. `docker compose down` keeps the volumes, and `docker compose down -v` deletes your data too.

`depends_on` sets the order: `migrate` runs the migrations once and exits, and the app waits until it has succeeded. Two workers share the job queue, nginx listens on port 8080, and Grafana's stack listens on port 3000. Stop anything else using those ports first: your app from `npm start`, and Chapter 11's Grafana container (`docker stop lgtm`). The whole stack used about 1.1 GB of memory while idle in the lab, so if Colima's machine still has its default 2 GiB, give it more: `colima stop`, then `colima start --memory 4`. Then:

```bash
docker compose up --build -d --wait
docker compose ps
for i in 1 2 3 4 5 6 7 8 9; do curl -s -o /dev/null -D - localhost:8080/health | grep -i x-upstream; done
```

`--build` builds the image first, and `--wait` returns once each container is running or healthy. `docker compose ps` lists nine: three copies of the app, marked `(healthy)`, two workers, nginx, Postgres, Redis and Grafana's. `migrate` has finished, so it isn't there. The loop prints nine lines such as `X-Upstream: 172.23.0.9:8080`, three for each of three addresses.

Upstream is nginx's word for the servers behind it. `deploy/nginx.conf` sets them up in 25 commented lines, so read it next. nginx adds an `X-Upstream` header with the address of the copy that answered, so you can watch it take turns; a request it retried lists two addresses. Sign up at `http://localhost:8080` and use the app, then open Grafana on port 3000: the metrics now come from three instances. In Explore, `sum by (instance) (rate(http_server_request_duration_seconds_count[5m]))` draws a line for each copy, because Docker's health checks alone keep all three busy. If nginx fails to start, complaining about `resolve`, your `nginx:alpine` image is older than nginx 1.27.3: run `docker compose pull`, and start again.

Now run the Docker tests:

```bash
DOCKER_TESTS=1 node --test test/ch13-docker.test.mjs
```

They build the image, check it as you did by hand, start their own copy of the stack, which Compose calls a project, under the name `notes-test`, and remove its containers and volumes when they finish. The images stay, so the next run is faster. Stop your own stack first, with `docker compose down`, because both use port 8080.

### Step 4: crash a copy

Start your stack again, and send it traffic from a second terminal. Every line should say 200, whatever you do next:

```bash
while true; do curl -s -o /dev/null -w "%{http_code}\n" localhost:8080/health; sleep 0.1; done
```

Then crash one copy's Node process. `docker compose exec` runs a command inside a running container, here in the second copy. There, `pidof node` prints Node's process id, and `kill -9` sends it SIGKILL:

```bash
docker compose exec --index 2 app sh -c 'kill -9 $(pidof node)'
docker compose ps
docker inspect --format '{{.RestartCount}}' notes-app-app-2
```

Docker restarts the copy, and its restart count goes up by one. nginx leaves a copy that failed out for 10 seconds, so it may take that long to show up in `X-Upstream` again. `docker compose ps` shows that copy up for only a second or two, with `(health: starting)`. Then try `docker kill notes-app-app-2`, and see that Docker leaves it down: you stopped it, it didn't crash. Plain `ps` lists only running containers, so use `docker compose ps -a`, which shows the copy as `Exited (137)`. `docker compose up -d` brings it back. The container names start with your project's name, which Compose takes from the folder, so check them with `docker compose ps`.

<details><summary>Hint 1: each exit, handled once</summary>

A child that fails to start, because its command doesn't exist, emits `error`, and may emit `exit` as well. Route both into one function, with a flag that makes the second call do nothing. Otherwise one failure counts as two crashes and schedules two restarts.

</details>

<details><summary>Hint 2: what stop() has to cancel</summary>

A copy can be waiting out its backoff when `stop()` is called. Clear that timer, and count the copy as stopped, or it will start again after you stopped everything. Then `done` can settle as soon as no copy is running or waiting.

</details>

<details><summary>Hint 3: when a Docker test fails</summary>

Each test's message says what to fix. `the app runs as root` means a missing `USER` line. `the app itself never got SIGTERM` means `CMD` isn't in the exec form. A compose test that times out usually means a port is taken: check `docker ps` for your own stack or Chapter 11's Grafana container.

</details>

## Break it

1. **The shell form.** Change the last line of the Dockerfile to `CMD node server.mjs`, rebuild, and run the Docker tests. The graceful-stop test fails with `the app itself never got SIGTERM: is it PID 1? Use the exec form of CMD`, after 11 seconds. By hand, `docker stop` takes 10.2 seconds and `docker inspect` shows exit code 137. PID 1 was `/bin/sh -c node server.mjs`, which ignored SIGTERM, so Docker waited out its 10 seconds and killed everything.
2. **`npm start`.** Use `CMD ["npm", "start"]`. The same test fails with the same message, but after only 2 seconds. The container stops quickly, which looks fine, but the log shows `npm error signal SIGTERM` instead of your app's shutdown lines: npm's shell died of the signal, and Node was killed mid-request.
3. **Run as root.** Delete the `USER node` line. The first Docker test fails with `the app runs as root: add a USER line`.
4. **Restart at once.** In `supervise`, start the crashed copy again straight away, without waiting for `backoffMs(...)`. The restart test fails with `it crashed after 50 ms, then waited 300 ms, but came back after 85 ms`, and the crash-loop test reports gaps of about 80 ms. Two more tests fail: the one on stopping during a backoff times out, and the window test says `copy 0 never had more than maxRestarts crashes within windowMs, and each copy has its own count`. An app that crashes on startup now uses up its 5 restarts in under a second, so a database that's away for 2 seconds takes the app down for good. Without `maxRestarts`, it would restart about 12 times a second, forever.

## Check

**1. Your app handles SIGTERM, but `docker stop` still takes 10 seconds and exits 137. What's wrong, and how do you fix it?**

<details><summary>Answer</summary>

Node isn't PID 1. With the shell form of `CMD`, a shell is PID 1, and it doesn't pass SIGTERM on to Node. Docker waits 10 seconds, then sends SIGKILL, and 137 is 128 plus SIGKILL's number, 9. Use the exec form, `CMD ["node", "server.mjs"]`, and an init such as `init: true` if you need zombies reaped. A wrapper such as `npm start` fails differently: it stops fast, but Node never runs its shutdown.

</details>

**2. Why copy `package.json` and run `npm ci` before copying the rest of the code?**

<details><summary>Answer</summary>

Docker reuses a cached layer only while that step, and every step before it, is unchanged. Your code changes on every commit, and your dependencies rarely do. With the dependencies installed first, a code change rebuilds only the last layers: 0.36 seconds instead of 7.2 in this lab's sandbox.

</details>

**3. `docker kill` left a copy down, but killing its Node process from inside got it restarted. Why the difference?**

<details><summary>Answer</summary>

Docker treats `docker stop` and `docker kill` as a person stopping the container on purpose, so its restart policy doesn't apply until someone starts it again. A process that dies by itself is a crash, which is exactly what `restart: unless-stopped` is for.

</details>

**4. nginx retried the GETs on another copy when one copy died. Why won't it do that for a POST?**

<details><summary>Answer</summary>

nginx can't know whether the dead copy acted on the POST before it died. Resending it might create the note twice. A GET changes nothing, so trying it again is safe. Making a POST safe to repeat is the client's job, with an idempotency key, as in Chapter 10. nginx does resend the other methods, DELETE and PUT included, because HTTP defines them as idempotent; only POST, PATCH and LOCK are held back.

</details>

**5. With three copies of the app, the cache's stampede guard lets up to three loads of one note through. Why, and what would stop it?**

<details><summary>Answer</summary>

The guard is a map of promises in one process's memory. Each copy has its own map, so each lets one load through for the same key. Guarding across processes needs something they all share, such as a lock or a lease in Redis, as Chapter 8 mentioned. Chapters 22 and 23 build one with leases and fencing tokens.

</details>

## Hard problems

**1. A load balancer of your own.** Write `balancer.mjs`: an HTTP proxy that sends requests to the supervisor's copies in turn. If connecting to a copy fails, skip that copy for 10 seconds, and retry the request on the next copy, whatever its method, because the dead copy never saw it. If a copy dies after it received a request, retry only a GET or a HEAD. Done when a test kills one copy during 300 GETs and all 300 succeed, while a POST that was in flight to the dead copy gets a 502.

**2. A rolling deploy.** Replace the app's three copies with a new image, one at a time, so that no request fails: start a new copy, wait until it's healthy, then stop an old one. Compose won't do that for you, so write a script around `docker compose`. Done when Chapter 12's load test, running at 100 requests a second through the whole deploy, reports 0 failed requests.

**3. Limits, and the out-of-memory kill.** cgroups let Docker cap each container's memory and CPU. A container at its CPU limit only slows down. One that needs more memory than its limit is out of memory (OOM), and the kernel kills a process in it with SIGKILL. Give the app's copies limits in `compose.yaml`, under `deploy.resources.limits`. Find the smallest memory limit at which Chapter 12's milestone run still passes through nginx, then go below it. Done when your write-up shows the limit you chose, and, for one that's too small, the restart count, and the `oom` events that `docker events --since 10m --until 0s --filter event=oom` lists. (`docker inspect` shows `OOMKilled` as true only until Docker restarts the container.)

**4. The milestone on three copies.** With Colima, first give its Linux machine more than the default 2 CPUs: `colima stop`, then `colima start --cpu 4 --memory 4`. Postgres isn't published in `compose.yaml`, so publish it on a free port, such as `127.0.0.1:5439:5432`, for the seed script to reach. Seed the compose stack's database with Chapter 12's seed script, then run the load test through nginx. Done when your write-up gives the knee with one copy and with three, and names what stopped three copies from taking three times the load. On one laptop, every copy shares the same CPU and the same Postgres.

**5. Two restart policies.** A program crashes 1 second after every start. Docker's restart policy waits 100 ms before the first restart, doubles the wait each time, and never waits more than a minute. How many restarts happen in the first 10 minutes? Your supervisor, with its defaults, waits 1 second and doubles up to 30 seconds, but gives up on a copy that needs more than 5 restarts within a minute. When does it give up?

<details><summary>Answer</summary>

Each of Docker's cycles is the 1-second run plus the wait. The first 10 restarts wait 0.1 + 0.2 + … + 51.2 = 102.3 seconds in all, so restart 10 happens at 112.3 seconds. From then on each wait is 60 seconds, so each cycle takes 61: restarts 11 to 17 happen by 539.3 seconds, and restart 18 would come at 600.3. That's 17 restarts in 10 minutes. The supervisor restarts at 2, 5, 10, 19 and 36 seconds, and when the copy crashes again at 37 seconds it has already had 5 restarts within the last minute, so it gives up. Docker keeps trying slowly, forever; the supervisor stops quickly and exits with code 1, so whatever runs it can raise an alarm.

</details>

**Interview practice:** AlgoMaster System Design Interviews: [Design Load Balancer](https://algomaster.io/learn/system-design-interviews/design-load-balancer).

## Write-up

In `notes/ch13.md`, draw the compose setup. Then tell what happens, step by step, when one copy crashes in the middle of a request: what nginx sees, what Docker does, what the user sees for a GET and for a POST, and which earlier chapter's work made each step safe.

## At work

For the service behind the request you traced in Chapter 1:

1. Find what runs its processes, and how many copies run in each place.
2. Find its health checks: what each one checks, and what happens when it fails.
3. Find how a deploy replaces old copies with new ones, and how long a copy gets to shut down.
4. Ask its owner what happens when a copy crashes in a loop.

Log what you found, without system names.
