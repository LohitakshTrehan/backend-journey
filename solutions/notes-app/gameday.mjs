// Chapter 38: a game day. It sends steady traffic through nginx, breaks a dependency through toxiproxy
// on a schedule, and prints what users saw every 10 seconds, and when Prometheus's SLO alert fired.
//   node gameday.mjs redis-slow      Redis answers 300 ms late for two minutes
//   node gameday.mjs postgres-down   Postgres is unreachable for 90 seconds
//   node gameday.mjs postgres-hang   Postgres answers nothing for two minutes, and refuses nothing either
// With the stack of compose.yaml and compose.gameday.yaml running. Optional: APP_URL (default
// http://localhost:8080), TOXIPROXY_URL (http://localhost:8474), PROMETHEUS_URL (http://localhost:9090),
// RATE (requests a second, default 40), and SPEED (default 1; 2 runs every phase twice as fast).
// Ctrl-C stops it at once, and undoes the fault first.
const APP = process.env.APP_URL ?? 'http://localhost:8080';
const TOXIPROXY = process.env.TOXIPROXY_URL ?? 'http://localhost:8474';
const PROMETHEUS = process.env.PROMETHEUS_URL ?? 'http://localhost:9090';
const RATE = Number(process.env.RATE ?? 40);
const SPEED = Number(process.env.SPEED ?? 1);

// Calls to toxiproxy go one after another, so a reset can't overtake a fault that's still on its way.
let previous = Promise.resolve();
function toxiproxy(method, path, body) {
  const call = previous.then(async () => {
    const res = await fetch(`${TOXIPROXY}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`toxiproxy ${method} ${path}: ${res.status} ${await res.text()}`);
  });
  previous = call.catch(() => {});
  return call;
}

// A game day must be able to stop at once, and never leave the app broken: Ctrl-C (SIGINT), or a
// SIGTERM, undoes the fault, then exits. It waits at most 2 seconds for toxiproxy.
let stopping = false;
function stopOn(signal, exitCode) {
  process.once(signal, async () => {
    stopping = true;
    const undone = toxiproxy('POST', '/reset').then(() => 'the fault is undone', (err) => `could not undo the fault: ${err.message}`);
    const late = new Promise((resolve) => setTimeout(resolve, 2_000, `toxiproxy didn't answer: undo the fault yourself, with curl -X POST ${TOXIPROXY}/reset`));
    console.log(`\n${clock()} ${signal}: ${await Promise.race([undone, late])}`);
    process.exit(exitCode);
  });
}
stopOn('SIGINT', 130);
stopOn('SIGTERM', 143);

// Each scenario: phases in order, each with a name, a length in seconds and what to do as it starts.
const SCENARIOS = {
  'redis-slow': [
    { name: 'steady', seconds: 60 },
    { name: 'redis slow', seconds: 120, start: () => toxiproxy('POST', '/proxies/redis/toxics', { name: 'slow', type: 'latency', stream: 'downstream', attributes: { latency: 300 } }) },
    { name: 'recovered', seconds: 60, start: () => toxiproxy('DELETE', '/proxies/redis/toxics/slow') },
  ],
  'postgres-down': [
    { name: 'steady', seconds: 60 },
    { name: 'postgres down', seconds: 90, start: () => toxiproxy('POST', '/proxies/postgres', { enabled: false }) },
    { name: 'recovered', seconds: 180, start: () => toxiproxy('POST', '/proxies/postgres', { enabled: true }) },
  ],
  // The timeout toxic, with a timeout of 0, drops everything Postgres sends back while it's in place: new
  // connections open and never finish signing in, and queries arrive but get no answer. Removing it
  // closes every connection that was open through it, so no late answer ever arrives.
  'postgres-hang': [
    { name: 'steady', seconds: 60 },
    { name: 'postgres hangs', seconds: 120, start: () => toxiproxy('POST', '/proxies/postgres/toxics', { name: 'hang', type: 'timeout', stream: 'downstream', attributes: { timeout: 0 } }) },
    { name: 'recovered', seconds: 180, start: () => toxiproxy('DELETE', '/proxies/postgres/toxics/hang') },
  ],
};

const clock = (t = Date.now()) => new Date(t).toISOString().slice(11, 19); // UTC, as a postmortem's timeline
const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);

async function signIn() {
  const email = `gameday-${Date.now()}@example.com`;
  const res = await fetch(`${APP}/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'gameday-password-1' }) });
  if (res.status !== 201) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const ids = [];
  for (let i = 0; i < 50; i++) {
    const made = await fetch(`${APP}/notes`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ title: `game day ${i}`, body: 'a note to read', tags: ['gameday'] }) });
    if (made.status !== 201) throw new Error(`creating a note failed: ${made.status} ${await made.text()}`);
    ids.push((await made.json()).id);
  }
  return { cookie, ids };
}

// One request: its latency, and whether a user would call it a failure (a 5xx, or no answer in 5 s).
async function readNote({ cookie, ids }) {
  const start = performance.now();
  try {
    const res = await fetch(`${APP}/notes/${ids[Math.floor(Math.random() * ids.length)]}`, { headers: { cookie }, signal: AbortSignal.timeout(5_000) });
    await res.arrayBuffer();
    return { ms: performance.now() - start, bad: res.status >= 500 };
  } catch {
    return { ms: performance.now() - start, bad: true };
  }
}

async function alertState() {
  try {
    const res = await fetch(`${PROMETHEUS}/api/v1/alerts`, { signal: AbortSignal.timeout(2_000) });
    const { data } = await res.json();
    const ours = data.alerts.filter((a) => a.labels.alertname.startsWith('NotesErrorBudget'));
    return ours.map((a) => `${a.labels.alertname} ${a.state}`).sort().join(', ') || 'none';
  } catch {
    return 'unknown (is Prometheus on 9090?)';
  }
}

async function main() {
  const phases = SCENARIOS[process.argv[2]];
  if (!phases) throw new Error(`usage: node gameday.mjs ${Object.keys(SCENARIOS).join('|')}`);
  await toxiproxy('POST', '/reset'); // every proxy on, no toxics
  const user = await signIn();
  console.log(`${clock()} signed in, 50 notes made; ${RATE} reads a second from now on`);
  let window = [];
  const all = [];
  const inFlight = new Set();
  const send = () => {
    const sent = { at: Date.now(), phase }; // when it was sent: a read that hangs ends seconds later, maybe in the next phase
    const p = readNote(user).then((r) => {
      window.push(r);
      all.push({ ...r, ...sent });
      inFlight.delete(p);
    });
    inFlight.add(p);
  };
  let phase = phases[0].name;
  const sender = setInterval(send, 1000 / RATE); // open model: requests keep coming whatever the answers
  let lastAlerts = '';
  const report = setInterval(async () => {
    const rows = window;
    window = [];
    const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
    const bad = rows.filter((r) => r.bad).length;
    const alerts = await alertState();
    const note = alerts !== lastAlerts ? `  alerts: ${alerts}` : '';
    lastAlerts = alerts;
    console.log(`${clock()} ${phase.padEnd(14)} ${String(rows.length).padStart(4)} reads ${String(bad).padStart(4)} failed  p50 ${percentile(ms, 0.5).toFixed(0).padStart(5)} ms  p99 ${percentile(ms, 0.99).toFixed(0).padStart(5)} ms${note}`);
  }, 10_000 / SPEED);
  try {
    for (const p of phases) {
      if (stopping) return; // the signal's handler is undoing the fault, and exits
      phase = p.name;
      await p.start?.();
      console.log(`${clock()} --- ${p.name} ---`);
      await new Promise((resolve) => setTimeout(resolve, (p.seconds * 1000) / SPEED));
    }
  } finally {
    clearInterval(sender);
    await Promise.all(inFlight);
    clearInterval(report);
    await toxiproxy('POST', '/reset').catch(() => {});
  }
  const bad = all.filter((r) => r.bad);
  console.log(`\n${all.length} reads, ${bad.length} failed: ${(100 * (1 - bad.length / all.length)).toFixed(2)}% succeeded`);
  if (bad.length) {
    const times = bad.map((r) => r.at).sort((a, b) => a - b); // they ended in another order
    console.log(`first failed read sent at ${clock(times[0])}, last at ${clock(times.at(-1))} (UTC)`);
  }
  for (const p of phases) {
    const ms = all.filter((r) => r.phase === p.name).map((r) => r.ms).sort((a, b) => a - b);
    console.log(`${p.name.padEnd(14)} p50 ${percentile(ms, 0.5).toFixed(0)} ms, p99 ${percentile(ms, 0.99).toFixed(0)} ms`);
  }
  console.log(`alerts now: ${await alertState()}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
