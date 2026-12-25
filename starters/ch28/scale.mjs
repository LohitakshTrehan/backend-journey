// Runs the scaler against Chapter 13's Compose stack (Chapter 28). Every INTERVAL_MS it reads nginx's
// request counter, works out requests a second, asks scaler.mjs how many app copies to run, and tells
// Docker Compose. It also takes warnings: POST /warn?copies=6&seconds=120 on 127.0.0.1:8090.
// Usage, from notes-app/, with the stack up from compose.yaml and compose.spike.yaml:
//   node scale.mjs [schedule.json]
// schedule.json: [{ "name": "final", "start": "2027-10-24T14:00:00Z", "end": "2027-10-24T17:30:00Z",
//   "copies": 6, "leadMinutes": 30, "graceMinutes": 15 }]
// Optional: PER_COPY (requests a second one copy should take, default 150), MIN (3), MAX (6),
//   INTERVAL_MS (15000), COOLDOWN_MS (120000), STEP_DOWN_EVERY_MS (30000), STATUS_URL (http://127.0.0.1:8081/).
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { createScaler } from './scaler.mjs';

const run = promisify(execFile);
const env = (name, fallback) => Number(process.env[name] ?? fallback);
const STATUS_URL = process.env.STATUS_URL ?? 'http://127.0.0.1:8081/';
const INTERVAL_MS = env('INTERVAL_MS', 15_000);
const COMPOSE = ['compose', '-f', 'compose.yaml', '-f', 'compose.spike.yaml'];

const schedule = process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], 'utf8')).map((e) => ({
    name: e.name, start: Date.parse(e.start), end: Date.parse(e.end), copies: e.copies,
    leadMs: (e.leadMinutes ?? 0) * 60_000, graceMs: (e.graceMinutes ?? 0) * 60_000,
  }))
  : [];
const scaler = createScaler({
  min: env('MIN', 3), max: env('MAX', 6), perCopy: env('PER_COPY', 150), schedule,
  cooldownMs: env('COOLDOWN_MS', 120_000), stepDownEveryMs: env('STEP_DOWN_EVERY_MS', 30_000),
});

// nginx's stub_status page: the third number on its third line counts every request it has handled.
async function requestsSoFar() {
  const text = await (await fetch(STATUS_URL)).text();
  return Number(text.split('\n')[2].trim().split(/\s+/)[2]);
}

async function runningCopies() {
  const { stdout } = await run('docker', [...COMPOSE, 'ps', '--status', 'running', '-q', 'app']);
  return stdout.split('\n').filter(Boolean).length;
}

const log = (message) => console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
let last = { at: Date.now(), requests: await requestsSoFar() };
let rps = 0; // requests a second, over the last interval we measured

let busy = false; // a warning and the timer can both call tick(): one at a time
let again = false; // a call that came while one ran: run once more, or a warning would wait for the timer
async function tick() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  await decideAndScale().catch((err) => log(`tick failed: ${err.message}`));
  busy = false;
  if (again) {
    again = false;
    await tick();
  }
}

async function decideAndScale() {
  const now = Date.now();
  const requests = await requestsSoFar();
  // A warning can come just after the timer. Over less than a second, a few requests more or fewer
  // change the rate a lot, so keep the last one.
  if (now - last.at >= 1000) {
    const since = requests < last.requests ? 0 : last.requests; // nginx restarted: it counts from 0 again
    rps = ((requests - since) * 1000) / (now - last.at);
    last = { at: now, requests };
  }
  const current = await runningCopies();
  const { copies, reason } = scaler.decide({ now, current, rps });
  log(`${rps.toFixed(0)} req/s, ${current} copies -> ${copies} (${reason})`);
  if (copies !== current) {
    // --no-recreate keeps the copies that are running; --no-deps leaves Postgres and Redis alone.
    await run('docker', [...COMPOSE, 'up', '-d', '--no-recreate', '--no-deps', '--scale', `app=${copies}`, 'app']);
  }
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'POST' || url.pathname !== '/warn') return res.writeHead(404).end();
  const copies = Number(url.searchParams.get('copies'));
  const seconds = Number(url.searchParams.get('seconds') ?? 120);
  if (!(Number.isInteger(copies) && copies >= 1 && seconds > 0)) return res.writeHead(400).end('send copies, a whole number, and seconds\n');
  scaler.warn({ now: Date.now(), copies, forMs: seconds * 1000 });
  log(`warning: at least ${copies} copies for ${seconds} s`);
  res.writeHead(202).end();
  tick(); // act on a warning now, not at the next tick
}).listen(8090, '127.0.0.1');

setInterval(tick, INTERVAL_MS);
log(`scaling app between ${env('MIN', 3)} and ${env('MAX', 6)} copies, every ${INTERVAL_MS / 1000} s`);
