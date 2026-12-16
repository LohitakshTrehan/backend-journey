// 40 sign-ins arrive 5 ms apart, and each hashes a password. How late does the event loop run?
// Run it two ways:
//   node event-loop-demo.mjs          scrypt on libuv's thread pool: the loop stays free
//   node event-loop-demo.mjs sync     scryptSync on the main thread: the loop waits for every hash
// monitorEventLoopDelay runs a timer every `resolution` ms (here 1) and records, in nanoseconds, how
// long each run took to come round. So an idle loop reads about 1.1 ms; anything above that is time
// the loop spent busy.
import { scrypt, scryptSync, randomBytes } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { promisify } from 'node:util';

const sync = process.argv[2] === 'sync';
const scryptAsync = promisify(scrypt);
const hash = sync
  ? async (password, salt) => scryptSync(password, salt, 64) // async in name only: it blocks until done
  : (password, salt) => scryptAsync(password, salt, 64);

const delay = monitorEventLoopDelay({ resolution: 1 });
delay.enable();
const start = performance.now();
const signIn = (i) => new Promise((resolve, reject) => {
  setTimeout(() => hash('correct horse battery staple', randomBytes(16)).then(resolve, reject), i * 5);
});
await Promise.all(Array.from({ length: 40 }, (_, i) => signIn(i)));
delay.disable();
const ms = (ns) => (ns / 1e6).toFixed(1);
console.log(`${sync ? 'scryptSync' : 'scrypt'}: 40 sign-ins in ${(performance.now() - start).toFixed(0)} ms; ` +
  `event loop delay p50 ${ms(delay.percentile(50))} ms, p99 ${ms(delay.percentile(99))} ms, max ${ms(delay.max)} ms`);
