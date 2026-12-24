// Checks the Dockerfile and compose.yaml for real, with Docker. These tests build images and start
// containers, which takes a minute or two, so they run only when you ask:
//   DOCKER_TESTS=1 node --test test/ch13-docker.test.mjs
// They need port 8080 free. They remove the containers, networks and volumes they start, and keep the
// images they build, so the next run is faster.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const skip = process.env.DOCKER_TESTS === '1' ? false : 'set DOCKER_TESTS=1 to run the Docker tests';
const IMAGE = 'notes-app:test';
const PROJECT = 'notes-test';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const compose = (...args) => docker('compose', '-p', PROJECT, ...args);
// The compose tests share one stack, removed with its volumes once every test has run.
after(() => {
  if (!skip) spawnSync('docker', ['compose', '-p', PROJECT, 'down', '-v', '--remove-orphans']);
});

async function waitFor(check, what, ms = 30_000) {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(250)) {
    try {
      if (await check()) return;
    } catch {} // not up yet
  }
  assert.fail(`timed out waiting for ${what}`);
}

// One container of the image, with just enough configuration to start: /health needs no database.
function runImage(t) {
  const name = `notes-test-${process.pid}-${Date.now()}`;
  docker('run', '-d', '--name', name, '-p', '127.0.0.1::8080', '-e', 'DATABASE_URL=postgres://nobody@127.0.0.1:1/none', IMAGE);
  t.after(() => spawnSync('docker', ['rm', '-f', name]));
  const port = docker('port', name, '8080').split('\n')[0].split(':').pop();
  return { name, url: `http://127.0.0.1:${port}` };
}

test('the image builds, runs as a user that is not root, and answers /health', { skip, timeout: 600_000 }, async (t) => {
  docker('build', '-t', IMAGE, '.');
  assert.notEqual(docker('run', '--rm', IMAGE, 'id', '-u'), '0', 'the app runs as root: add a USER line');
  const { url } = runImage(t);
  await waitFor(async () => (await fetch(`${url}/health`)).status === 200, '/health to answer 200');
  const steps = fs.readFileSync('Dockerfile', 'utf8').replaceAll(/^\s*#.*$/gm, '');
  const install = steps.search(/^RUN .*npm ci\b/m);
  assert.ok(install > 0, 'install the dependencies with RUN npm ci --omit=dev, which installs exactly what package-lock.json says');
  assert.doesNotMatch(steps.slice(0, install), /^(COPY|ADD) .*(?<=\s)\.\/?\s+\S+$/m, 'copy only package.json and package-lock.json before RUN npm ci: with the code copied first, every change to it installs the dependencies again');
});

test('docker stop shuts the app down gracefully, with exit code 0, in under 5 seconds', { skip, timeout: 120_000 }, async (t) => {
  const { name, url } = runImage(t);
  await waitFor(async () => (await fetch(`${url}/health`)).ok, '/health to answer');
  const started = Date.now();
  docker('stop', name); // SIGTERM, then SIGKILL after 10 seconds
  const took = Date.now() - started;
  const code = docker('inspect', '-f', '{{.State.ExitCode}}', name);
  assert.match(docker('logs', name), /SIGTERM received/, 'the app itself never got SIGTERM: is it PID 1? Use the exec form of CMD');
  assert.equal(code, '0', `the app exited with code ${code}`);
  assert.ok(took < 5000, `docker stop took ${took} ms, so Docker had to kill the app`);
});

test('compose runs three copies of the app behind nginx, which spreads requests evenly', { skip, timeout: 600_000 }, async () => {
  compose('up', '-d', '--build', '--wait', 'nginx', 'worker');
  const upstreams = {};
  for (let i = 0; i < 9; i++) {
    const res = await fetch('http://localhost:8080/health');
    assert.equal(res.status, 200);
    const upstream = res.headers.get('x-upstream');
    upstreams[upstream] = (upstreams[upstream] ?? 0) + 1;
  }
  assert.deepEqual(Object.values(upstreams), [3, 3, 3], `9 requests should go 3 to each copy, but went ${JSON.stringify(upstreams)}`);
  assert.equal(compose('ps', '-q', 'worker').split('\n').length, 2, 'two workers');
});

// Uses the stack the previous test started.
test('a copy that crashes is restarted by Docker, and nginx keeps every request working meanwhile', { skip, timeout: 120_000 }, async () => {
  const container = compose('ps', '-q', 'app').split('\n')[0];
  const restartsBefore = Number(docker('inspect', '-f', '{{.RestartCount}}', container));
  const statuses = {};
  const traffic = (async () => {
    for (let i = 0; i < 300; i++) {
      const status = await fetch('http://localhost:8080/health').then((r) => r.status, () => 'connection failed');
      statuses[status] = (statuses[status] ?? 0) + 1;
    }
  })();
  await sleep(100);
  docker('exec', container, 'sh', '-c', 'kill -9 $(pidof node)'); // a crash, as far as Docker can tell
  await traffic;
  assert.deepEqual(statuses, { 200: 300 }, 'nginx should send every request to a live copy');
  await waitFor(() => Number(docker('inspect', '-f', '{{.RestartCount}}', container)) === restartsBefore + 1, 'Docker to restart the copy');
  await waitFor(() => docker('inspect', '-f', '{{.State.Health.Status}}', container) === 'healthy', 'the restarted copy to be healthy');
});
