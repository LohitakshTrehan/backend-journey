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
