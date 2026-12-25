import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check } from './check.mjs';

const doc = (claims, inputs = {}) => `# Test\n\n\`\`\`json\n${JSON.stringify({
  inputs: {
    dailyActiveUsers: 1_000_000, readsPerUser: 10, writesPerUser: 1, peakFactor: 2, bytesPerWrite: 1000, bytesPerRead: 5000,
    years: 1, replication: 3, hotFraction: 0.2, perServerPerSecond: 500, targetUtilization: 0.5, spares: 1, ...inputs,
  },
  claims,
}, null, 2)}\n\`\`\`\n`;

// node check.mjs FILE, with a timeout, so a hang fails instead of blocking the run.
const run = (file, script = 'check.mjs') => new Promise((resolve) => {
  execFile(process.execPath, [script, file], { cwd: import.meta.dirname, timeout: 10_000 }, (error, stdout, stderr) => {
    resolve({ code: error ? error.code : 0, stdout, stderr });
  });
});

test('the worked example in estimates/notes-app.md checks out', () => {
  const rows = check(readFileSync(new URL('./estimates/notes-app.md', import.meta.url), 'utf8'));
  assert.equal(rows.length, 8);
  for (const r of rows) assert.ok(r.ok, `${r.name}: claimed ${r.claimed}, computed ${r.computed}`);
});

test('a claim within 10% passes, one further off fails', () => {
  // 10 million reads a day is 115.7 a second, and 231.5 at a peak factor of 2. 106 is 8.4% low.
  const rows = check(doc({ readsPerSecond: 106, peakReadsPerSecond: 115.7 }));
  assert.deepEqual(rows.map((r) => [r.name, r.ok]), [['readsPerSecond', true], ['peakReadsPerSecond', false]]);
  assert.ok(Math.abs(rows[1].computed - 231.48) < 0.01, `computed ${rows[1].computed}`);
  // 1.8 million users make 458.3 requests a second at the peak, on servers that do 50 each: 9.2, so 10.
  for (const servers of [9, 11]) {
    const [row] = check(doc({ servers }, { dailyActiveUsers: 1_800_000, perServerPerSecond: 100, spares: 0 }));
    assert.deepEqual([row.computed, row.ok], [10, true], `a claim of ${servers} is exactly 10% off 10, so it passes: 11 / 10 - 1 is 0.10000000000000009 until you trim it`);
  }
});

test('claims with units are read, and binary units count as different numbers', () => {
  // 1 million writes a day × 1 KB × 365 × 3 copies = 1.095 TB.
  const rows = check(doc({ storageBytes: '1.1 TB', cacheBytes: '10 GB' }));
  assert.deepEqual(rows.map((r) => r.ok), [true, true]);
  const binary = check(doc({ storageBytes: '1.1 TiB' }));
  assert.equal(binary[0].ok, false, '1.1 TiB is 1.21 TB, more than 10% over');
  // One claim nobody can read, in bits here, is reported in its own row, and the others are still checked.
  const [bits, next] = check(doc({ peakEgressBytesPerSecond: '9.3 Mb/s', servers: 3 }));
  assert.equal(bits.ok, false, 'a claim that parseQuantity can\'t read is wrong');
  assert.match(bits.problem ?? '', /9\.3 Mb\/s/, 'its row should have parseQuantity\'s message as the problem');
  assert.equal(next.ok, true, 'the claims after it should still be checked');
  // An API's example response before the estimate, and Windows line ends.
  const long = `\`\`\`json\n{ "id": 7 }\n\`\`\`\n\n${doc({ servers: 3 })}`.replaceAll('\n', '\r\n');
  assert.deepEqual(check(long).map((r) => r.ok), [true], 'the estimate is the first json block with "inputs"');
});

test('a claim that names no estimate is reported, not ignored', () => {
  const rows = check(doc({ reads: 115, servers: 3 }));
  assert.equal(rows[0].ok, false);
  assert.match(rows[0].problem, /no such estimate: reads/);
  assert.equal(rows[0].computed, null, 'computed is null for a claim that names no estimate');
  assert.match(check(doc({ constructor: 1 }))[0].problem, /no such estimate: constructor/, 'only the model\'s own results count');
  const none = check(doc({ writesPerSecond: 0, peakWritesPerSecond: 1 }, { writesPerUser: 0 }));
  assert.deepEqual(none.map((r) => r.ok), [true, false], 'a claim of 0 is right when the model says 0, and 1 is wrong');
  assert.equal(rows[1].ok, true, '231.5 + 23.1 at the peak, on servers that do 250 each: 2 servers, plus 1 spare is 3');
});

test('the command prints each claim and fails when one is wrong', { timeout: 20_000 }, async () => {
  const good = await run('estimates/notes-app.md');
  assert.equal(good.code, 0, good.stderr);
  assert.match(good.stdout, /^ok {4}servers: you wrote 12, the model says 12$/m);
  assert.match(good.stdout, /^ok {4}storageBytes: you wrote 219 TB, the model says 219 TB$/m);
  const bad = await run('testdata/forgot-the-peak.md');
  assert.equal(bad.code, 1, bad.stderr);
  assert.match(bad.stdout, /^WRONG peakReadsPerSecond: you wrote 2315, the model says 6,944$/m);

  const dir = mkdtempSync(join(tmpdir(), 'ch25-'));
  try {
    // An estimate that claims nothing hasn't been checked, so it must not pass. One that leaves some
    // results out passes, and names them.
    writeFileSync(join(dir, 'empty.md'), doc({}));
    const empty = await run(join(dir, 'empty.md'));
    assert.equal(empty.code, 1, 'an estimate with no claims should fail');
    assert.match(empty.stdout, /^no claim for readsPerSecond, .*, servers: /m);
    writeFileSync(join(dir, 'some.md'), doc({ servers: 3, cacheBytes: '10 GB' }));
    const some = await run(join(dir, 'some.md'));
    assert.equal(some.code, 0, some.stderr);
    assert.match(some.stdout, /^no claim for .*storageBytes/m);
    assert.doesNotMatch(some.stdout, /no claim for .*(servers|cacheBytes)/);

    // Run through a symbolic link, as anything under /tmp is on a Mac: it must still check the file.
    symlinkSync(import.meta.dirname, join(dir, 'lab'), 'dir');
    const linked = await run('testdata/forgot-the-peak.md', join(dir, 'lab', 'check.mjs'));
    assert.equal(linked.code, 1, `run through a symbolic link, the command printed ${JSON.stringify(linked.stdout)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
