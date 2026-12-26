// Checks a serving estimate, as Chapter 25's check.mjs checks a web server's: it recomputes every number
// you claim with your own plan(). Everything here is complete.
//   node check.mjs estimates/million-users.md
// It always counts H100s running Llama 3.1 8B: for another GPU or model, call plan() yourself.
import { readFileSync, realpathSync } from 'node:fs';
import { plan } from './plan.mjs';

export const TOLERANCE = 0.1; // a claim within 10% passes: estimates round

// Compared to 12 significant digits, as in Chapter 25: 11 / 10 - 1 comes out 0.10000000000000009, and 11 is
// exactly 10% over 10.
const within = (claimed, want) => (want === 0 ? claimed === 0 : Number(Math.abs(claimed / want - 1).toPrecision(12)) <= TOLERANCE);

// One row per claim in the document's first ```json block: { name, claimed, computed, ok }.
export function check(markdown) {
  const block = /```json\r?\n([\s\S]*?)\r?\n```/.exec(markdown);
  if (!block) throw new Error('no ```json block in the document');
  const { inputs, claims } = JSON.parse(block[1]);
  for (const [name, value] of Object.entries(inputs)) {
    if (typeof value !== 'number') throw new Error(`inputs.${name} needs a number`);
  }
  if (inputs.sharedTokens > inputs.promptTokens) {
    throw new Error("inputs.sharedTokens can't be more than inputs.promptTokens: the shared start is part of the prompt");
  }
  if (Object.keys(claims).length === 0) throw new Error('no claims to check: add the numbers you worked out');
  const computed = plan(inputs);
  return Object.entries(claims).map(([name, claimed]) => {
    if (!Object.hasOwn(computed, name)) return { name, claimed, computed: null, ok: false };
    const want = computed[name];
    return { name, claimed, computed: want, ok: within(claimed, want) };
  });
}

// Run as a command, not imported. realpathSync: through a symbolic link, argv[1] keeps the link's path.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const rows = check(readFileSync(process.argv[2], 'utf8'));
  for (const r of rows) {
    const says = r.computed === null ? 'plan() has no such number' : `plan() says ${Number(r.computed.toPrecision(4)).toLocaleString('en-US')}`;
    console.log(`${r.ok ? 'ok   ' : 'WRONG'} ${r.name}: you wrote ${r.claimed.toLocaleString('en-US')}, ${says}`);
  }
  process.exitCode = rows.every((r) => r.ok) ? 0 : 1;
}
