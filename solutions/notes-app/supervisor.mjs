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
  let stopping = false;
  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  const slots = Array.from({ length: copies }, (_, copy) => ({ copy, child: null, pid: null, state: 'starting', restarts: 0, recent: [], timer: null }));

  // Done once every copy is stopped or given up on. Exit code 1 if any was given up on, so whatever
  // runs the supervisor (Docker, systemd) sees that something is wrong.
  function settle() {
    if (slots.every((s) => s.state === 'stopped' || s.state === 'failed')) finish({ code: slots.some((s) => s.state === 'failed') ? 1 : 0 });
  }

  function start(slot) {
    const child = spawn(command, args, { env: { ...process.env, ...env(slot.copy) }, stdio });
    Object.assign(slot, { child, pid: child.pid, state: 'running', timer: null });
    log(`copy ${slot.copy} started, pid ${child.pid}`);
    let handled = false;
    const exited = (why) => {
      if (handled) return; // a failed spawn can report both 'error' and 'exit'
      handled = true;
      slot.child = null;
      if (stopping) {
        slot.state = 'stopped';
        return settle();
      }
      // Count only recent exits: a copy that ran well for a whole window starts over at the shortest wait.
      const now = Date.now();
      slot.recent = slot.recent.filter((at) => now - at < windowMs);
      if (slot.recent.length >= maxRestarts) {
        slot.state = 'failed';
        log(`copy ${slot.copy} ${why}, and it needed ${maxRestarts} restarts in ${windowMs} ms: giving up on it`);
        return settle();
      }
      slot.recent.push(now);
      slot.restarts++;
      const wait = backoffMs(slot.recent.length);
      slot.state = 'waiting';
      log(`copy ${slot.copy} ${why}: restarting it in ${wait} ms`);
      slot.timer = setTimeout(() => start(slot), wait);
    };
    child.on('exit', (code, signal) => exited(signal ? `was killed by ${signal}` : `exited with code ${code}`));
    child.on('error', (err) => exited(`failed to start: ${err.message}`));
  }

  // Sends signal to every copy, and waits until all have exited. Restarts nothing from now on.
  // Copies still running after stopTimeoutMs get SIGKILL.
  async function stop(signal = 'SIGTERM') {
    stopping = true;
    for (const slot of slots) {
      clearTimeout(slot.timer);
      if (slot.state === 'waiting') slot.state = 'stopped';
      slot.child?.kill(signal);
    }
    const killer = setTimeout(() => slots.forEach((slot) => slot.child?.kill('SIGKILL')), stopTimeoutMs);
    settle();
    const result = await done;
    clearTimeout(killer);
    return result;
  }

  slots.forEach(start);
  return {
    stop,
    done,
    copies: () => slots.map(({ copy, pid, state, restarts }) => ({ copy, pid, state, restarts })),
  };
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
