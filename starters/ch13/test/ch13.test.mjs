import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { supervise } from '../supervisor.mjs';

const CHILD = 'fixtures/supervised-child.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A fresh folder for one test's events.log. When the test ends, every process the fixture recorded
// there gets SIGKILL, even if the supervisor under test never stopped it, and the folder is deleted.
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch13-'));
  t.after(() => {
    for (const { pid } of starts(dir)) {
      try { process.kill(pid, 'SIGKILL'); } catch {} // already gone: fine
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

// What the children recorded: [{ event, copy, pid, at }], oldest first.
function events(dir) {
  const file = path.join(dir, 'events.log');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => {
    const [event, copy, pid, at] = line.split(' ');
    return { event, copy: Number(copy), pid: Number(pid), at: Number(at) };
  });
}
const starts = (dir, copy) => events(dir).filter((e) => e.event === 'start' && (copy === undefined || e.copy === copy));

async function waitFor(check, what, ms = 5000) {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(20)) if (check()) return;
  assert.fail(`timed out waiting for ${what}`);
}

// Supervises copies of the fixture. Whatever happens in the test, no child outlives it.
function superviseChild(t, dir, mode, options = {}) {
  const supervisor = supervise({
    command: process.execPath,
    args: [CHILD],
    env: (i) => ({ MODE: mode, DIR: dir, COPY: String(i) }),
    log: () => {},
    stdio: 'ignore',
    ...options,
  });
  t.after(() => Promise.race([supervisor.stop('SIGKILL'), sleep(2000)])); // a broken stop() can't hang the run
  return supervisor;
}

test('starts each copy with its own environment', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const supervisor = superviseChild(t, dir, 'steady', { copies: 3 });
  await waitFor(() => starts(dir).length === 3, 'three copies to start');
  assert.deepEqual(starts(dir).map((e) => e.copy).sort(), [0, 1, 2], 'copy i gets COPY=i from env(i)');
  assert.equal(new Set(starts(dir).map((e) => e.pid)).size, 3, 'three separate processes');
  assert.deepEqual(supervisor.copies().map(({ copy, state, restarts }) => ({ copy, state, restarts })), [
    { copy: 0, state: 'running', restarts: 0 },
    { copy: 1, state: 'running', restarts: 0 },
    { copy: 2, state: 'running', restarts: 0 },
  ]);
  assert.deepEqual(supervisor.copies().map((c) => c.pid).sort(), starts(dir).map((e) => e.pid).sort());
});

test('restarts a copy that crashes, after waiting backoffMs', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const supervisor = superviseChild(t, dir, 'crash-once', { copies: 2, backoffMs: () => 300 });
  await waitFor(() => starts(dir, 0).length === 2 && starts(dir, 1).length === 2, 'both copies to crash and come back');
  for (const copy of [0, 1]) {
    const [first, second] = starts(dir, copy);
    assert.notEqual(second.pid, first.pid, 'a new process');
    assert.ok(second.at - first.at >= 340, `it crashed after 50 ms, then waited 300 ms, but came back after ${second.at - first.at} ms`);
  }
  await sleep(200);
  assert.equal(starts(dir).length, 4, 'a copy that stays up is left alone');
  assert.deepEqual(supervisor.copies().map(({ state, restarts }) => ({ state, restarts })), [
    { state: 'running', restarts: 1 },
    { state: 'running', restarts: 1 },
  ]);
});

test('waits longer after each crash, then gives up on a crash loop', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const waits = [];
  const supervisor = superviseChild(t, dir, 'crash', { backoffMs: (restart) => (waits.push(restart), 100 * 2 ** (restart - 1)), maxRestarts: 3 });
  const result = await supervisor.done;
  assert.deepEqual(waits, [1, 2, 3], 'backoffMs is called with the restart number: 1, 2, then 3');
  const at = starts(dir).map((e) => e.at);
  assert.equal(at.length, 4, 'the first start and 3 restarts, then no more');
  const gaps = at.slice(1).map((time, i) => time - at[i]);
  assert.ok(gaps[0] >= 140 && gaps[1] >= 240 && gaps[2] >= 440, `each wait doubles (100, 200, 400 ms, after a 50 ms run), but the gaps were ${gaps.join(', ')} ms`);
  assert.deepEqual(supervisor.copies().map(({ state, restarts }) => ({ state, restarts })), [{ state: 'failed', restarts: 3 }]);
  assert.deepEqual(result, { code: 1 }, 'with no copy left running, done resolves with code 1');
});

test('stop() sends SIGTERM to every copy, waits for them to finish, and restarts nothing', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const supervisor = superviseChild(t, dir, 'steady', { copies: 2 });
  await waitFor(() => starts(dir).length === 2, 'two copies to start');
  const started = Date.now();
  const result = await supervisor.stop();
  assert.ok(Date.now() - started >= 90, 'stop() waits while each copy finishes its 100 ms of work');
  assert.deepEqual(result, { code: 0 });
  assert.deepEqual(events(dir).filter((e) => e.event === 'sigterm').map((e) => e.copy).sort(), [0, 1], 'every copy got SIGTERM');
  assert.deepEqual(supervisor.copies().map((c) => c.state), ['stopped', 'stopped']);
  await sleep(300);
  assert.equal(starts(dir).length, 2, 'a copy that exits because you stopped it is not restarted');
});

test('a copy that ignores SIGTERM is killed after stopTimeoutMs', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const supervisor = superviseChild(t, dir, 'stubborn', { stopTimeoutMs: 400 });
  await waitFor(() => starts(dir).length === 1, 'the copy to start');
  const started = Date.now();
  await supervisor.stop();
  const took = Date.now() - started;
  assert.ok(took >= 380 && took < 3000, `stop() should take about 400 ms, then kill it; it took ${took} ms`);
  assert.equal(events(dir).filter((e) => e.event === 'sigterm').length, 1, 'it was asked nicely first');
  assert.deepEqual(supervisor.copies().map((c) => c.state), ['stopped']);
  const [{ pid }] = starts(dir);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'and the process is really gone: stop() killed it with SIGKILL');
});

test('stop() during a backoff cancels the restart', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const supervisor = superviseChild(t, dir, 'crash-once', { backoffMs: () => 1000 });
  await waitFor(() => supervisor.copies()[0].state === 'waiting', 'the copy to crash and wait out its backoff');
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('stop() never resolved: a copy waiting out its backoff counts as stopped')), 3000);
  });
  assert.deepEqual(await Promise.race([supervisor.stop(), late]).finally(() => clearTimeout(timer)), { code: 0 });
  assert.deepEqual(supervisor.copies().map((c) => c.state), ['stopped']);
  await sleep(1300);
  assert.equal(starts(dir).length, 1, 'the restart that was waiting must never happen');
});

test('only crashes within windowMs count: a copy that crashes rarely is never given up on', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const waits = [];
  // Each copy crashes 50 ms after it starts, then waits 400 ms: more than windowMs since its last crash.
  const supervisor = superviseChild(t, dir, 'crash', { copies: 2, backoffMs: (restart) => (waits.push(restart), 400), maxRestarts: 1, windowMs: 300 });
  await waitFor(() => starts(dir, 0).length >= 4 && starts(dir, 1).length >= 4, 'both copies to restart 3 times');
  assert.ok(waits.every((restart) => restart === 1), `every crash is the only one in its window, so each wait is backoffMs(1); the calls were backoffMs(${waits.join('), backoffMs(')})`);
  for (const copy of supervisor.copies()) {
    assert.notEqual(copy.state, 'failed', `copy ${copy.copy} never had more than maxRestarts crashes within windowMs, and each copy has its own count`);
    assert.ok(copy.restarts >= 3, `restarts counts every restart since the start, not only recent ones; copy ${copy.copy} reports ${copy.restarts}`);
  }
});

test('run as a program, it supervises COPIES copies and exits 0 after SIGTERM', { timeout: 10_000 }, async (t) => {
  const dir = tempDir(t);
  const program = spawn(process.execPath, ['supervisor.mjs', CHILD], { env: { ...process.env, COPIES: '2', MODE: 'steady', DIR: dir }, stdio: 'ignore' });
  t.after(() => program.kill('SIGKILL'));
  const exited = once(program, 'exit');
  await waitFor(() => starts(dir).length === 2, 'two copies to start');
  program.kill('SIGTERM');
  const [code] = await exited;
  assert.equal(code, 0);
  assert.equal(events(dir).filter((e) => e.event === 'sigterm').length, 2, 'both copies got SIGTERM before the supervisor exited');
});
