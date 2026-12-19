// Prints how many seconds of CPU some processes have used, to measure what one request costs.
// It's complete: you only run it. Name each thing to measure as label=PID or label=command-name.
//   node cpu-seconds.mjs app=12345 postgres=postgres > before.json
//   ... run k6 ...
//   node cpu-seconds.mjs --since before.json app=12345 postgres=postgres
// The second run prints the CPU seconds each one used in between. A command name adds up every process
// with that name, such as all of Postgres's backends.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename } from 'node:path';

// ps prints CPU time as [[DD-]HH:]MM:SS[.ss]: Linux as 00:01:23, macOS as 1:23.45.
export function parseCpuTime(text) {
  const [days, rest] = text.includes('-') ? text.split('-') : ['0', text];
  const parts = rest.split(':').map(Number);
  while (parts.length < 3) parts.unshift(0);
  const [h, m, s] = parts;
  return Number(days) * 86400 + h * 3600 + m * 60 + s;
}

// Every process: its id, its command's name and its CPU seconds. Linux's /proc counts hundredths of a second;
// elsewhere, ps does (Linux's ps rounds to whole seconds).
function processes() {
  if (existsSync('/proc/self/stat')) {
    return readdirSync('/proc').filter((d) => /^\d+$/.test(d)).flatMap((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
        const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' '); // after "pid (name) "
        return [{ pid, name: readFileSync(`/proc/${pid}/comm`, 'utf8').trim(), seconds: (Number(fields[11]) + Number(fields[12])) / 100 }];
      } catch {
        return []; // it exited while we looked
      }
    });
  }
  return execFileSync('ps', ['-A', '-o', 'pid=,time=,comm='], { encoding: 'utf8' }).trim().split('\n').map((line) => {
    const [pid, time, ...comm] = line.trim().split(/\s+/);
    return { pid, seconds: parseCpuTime(time), name: basename(comm.join(' ')) };
  });
}

// For each label, the CPU seconds of every matching process, by process id.
export function snapshot(specs, rows = processes()) {
  const out = {};
  for (const spec of specs) {
    const [label, what] = spec.split('=');
    const matches = /^\d+$/.test(what) ? rows.filter((r) => r.pid === what) : rows.filter((r) => r.name === what);
    if (matches.length === 0) throw new Error(`no process matches ${spec}`);
    out[label] = Object.fromEntries(matches.map((r) => [r.pid, r.seconds]));
  }
  return out;
}

// CPU seconds each label used between two snapshots. A process that started in between counts in full;
// one that exited in between drops out, so keep both snapshots inside one run.
export function used(before, now) {
  return Object.fromEntries(Object.entries(now).map(([label, pids]) => {
    const seconds = Object.entries(pids).reduce((sum, [pid, s]) => sum + s - (before[label]?.[pid] ?? 0), 0);
    return [label, Number(seconds.toFixed(2))];
  }));
}

// Run as a command, not imported. realpathSync: through a symbolic link, argv[1] keeps the link's path.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const args = process.argv.slice(2);
  const sinceAt = args.indexOf('--since');
  const before = sinceAt === -1 ? null : JSON.parse(readFileSync(args.splice(sinceAt, 2)[1], 'utf8'));
  const now = snapshot(args);
  console.log(JSON.stringify(before ? used(before, now) : now));
}
