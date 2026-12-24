// A stand-in for a server, for test/ch13.test.mjs to run under the supervisor. It records what
// happens to it in $DIR/events.log. MODE decides how it behaves:
//   steady      runs until SIGTERM, then spends 100 ms "finishing" and exits 0
//   crash-once  ends after 50 ms the first time, then behaves like steady: copy 0 exits with code 1,
//               copy 1 with code 0, and copy 2 is killed by SIGKILL
//   crash       always exits with code 1 after 50 ms
//   stubborn    ignores SIGTERM
import fs from 'node:fs';
import path from 'node:path';

const { MODE = 'steady', DIR, COPY = '0' } = process.env;
const record = (event) => fs.appendFileSync(path.join(DIR, 'events.log'), `${event} ${COPY} ${process.pid} ${Date.now()}\n`);
const marker = path.join(DIR, `crashed-${COPY}`);
if (MODE === 'crash' || (MODE === 'crash-once' && !fs.existsSync(marker))) {
  fs.writeFileSync(marker, '');
  setTimeout(() => {
    if (MODE === 'crash-once' && COPY === '2') process.kill(process.pid, 'SIGKILL');
    else process.exit(MODE === 'crash-once' && COPY === '1' ? 0 : 1);
  }, 50);
} else {
  const alive = setInterval(() => {}, 1000);
  process.on('SIGTERM', () => {
    record('sigterm');
    if (MODE === 'stubborn') return;
    setTimeout(() => {
      clearInterval(alive);
      process.exit(0);
    }, 100);
  });
}
console.log(`output of copy ${COPY}`);
// Recorded last, so a test that signals as soon as it sees 'start' finds the SIGTERM handler in place.
record('start');
