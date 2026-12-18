// Chapter 38: runs promtool's unit tests on the SLO's Prometheus rules. Only when PROMTOOL names a
// promtool command (`brew install prometheus` installs one):
//   PROMTOOL=promtool node --test test/ch38-promtool.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const app = fileURLToPath(new URL('..', import.meta.url));
const promtool = process.env.PROMTOOL;

test('the SLO rules pass their promtool tests', { skip: !promtool && 'set PROMTOOL to run it', timeout: 120_000 }, async () => {
  const result = await run(promtool, ['test', 'rules', 'deploy/slo-rules.test.yaml'], { cwd: app, timeout: 110_000 }).catch((err) => err);
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  assert.ok(!(result instanceof Error), `promtool test rules failed:\n${output}`);
  assert.match(output, /SUCCESS/);
});
