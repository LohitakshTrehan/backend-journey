// Checks an estimate document: it recomputes every number you claim from the inputs you wrote down.
//   node check.mjs estimates/my-product.md
// The document holds one ```json block with "inputs" and "claims". Each claim is the name of one of
// model()'s results, and the number you worked out by hand, such as 6944 or "219 TB".
import { readFileSync, realpathSync } from 'node:fs';
import { formatBytes, model, parseQuantity } from './estimate.mjs';

export const TOLERANCE = 0.1; // a claim within 10% of the model passes: estimates round

// The first ```json block of a Markdown document, parsed.
export function jsonBlock(markdown) {
  const m = /```json\n([\s\S]*?)\n```/.exec(markdown);
  if (!m) throw new Error('no ```json block in the document');
  return JSON.parse(m[1]);
}

// One row per claim: { name, claimed, computed, ok }, plus a `problem` when the claim can't be checked.
// A claim is either a number or a string for parseQuantity. It's ok when it's within TOLERANCE of the
// model's number: |claimed / computed - 1| <= TOLERANCE, or, when the model's number is 0, when it's 0
// too. A claim whose name isn't one of model()'s own results (Object.hasOwn) gets ok: false, computed:
// null and problem: `no such estimate: <name>`.
export function check(markdown) {
  throw new Error('TODO: check');
}

const BYTES = new Set(['storageBytes', 'peakEgressBytesPerSecond', 'cacheBytes']);
const show = (name, n) => (BYTES.has(name) ? formatBytes(n) + (name.endsWith('PerSecond') ? '/s' : '')
  : Number(n.toPrecision(4)).toLocaleString('en-US'));

// Run as a command, not imported. realpathSync: through a symbolic link, argv[1] keeps the link's path.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const rows = check(readFileSync(process.argv[2], 'utf8'));
  for (const r of rows) {
    if (r.problem) console.log(`WRONG ${r.name}: ${r.problem}`);
    else console.log(`${r.ok ? 'ok   ' : 'WRONG'} ${r.name}: you wrote ${r.claimed}, the model says ${show(r.name, r.computed)}`);
  }
  process.exitCode = rows.every((r) => r.ok) ? 0 : 1;
}
