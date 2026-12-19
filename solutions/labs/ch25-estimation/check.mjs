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
export function check(markdown) {
  const { inputs, claims } = jsonBlock(markdown);
  const computed = model(inputs);
  return Object.entries(claims).map(([name, claimed]) => {
    if (!Object.hasOwn(computed, name)) return { name, claimed, computed: null, ok: false, problem: `no such estimate: ${name}` };
    const value = typeof claimed === 'number' ? claimed : parseQuantity(claimed);
    const want = computed[name];
    return { name, claimed, computed: want, ok: want === 0 ? value === 0 : Math.abs(value / want - 1) <= TOLERANCE };
  });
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
