// Checks an estimate document: it recomputes every number you claim from the inputs you wrote down.
//   node check.mjs estimates/my-product.md
// The document holds a ```json block with "inputs" and "claims". Each claim is the name of one of
// model()'s results, and the number you worked out by hand, such as 6944 or "219 TB".
import { readFileSync, realpathSync } from 'node:fs';
import { formatBytes, model, parseQuantity } from './estimate.mjs';

export const TOLERANCE = 0.1; // a claim within 10% of the model passes: estimates round

// The first ```json block of a Markdown document that holds "inputs", parsed: { inputs, claims }, with
// claims {} when it has none. Other json blocks, such as an API's example response, are skipped, and
// Windows line ends (\r\n) are read as plain ones.
export function jsonBlock(markdown) {
  let broken = null;
  for (const [, text] of markdown.replaceAll('\r\n', '\n').matchAll(/```json[ \t]*\n([\s\S]*?)\n```/g)) {
    try {
      const block = JSON.parse(text);
      if (block?.inputs) return { inputs: block.inputs, claims: block.claims ?? {} };
    } catch (err) {
      broken ??= err;
    }
  }
  if (broken) throw new Error(`a \`\`\`json block isn't valid JSON: ${broken.message}`);
  throw new Error('no ```json block with "inputs" in the document');
}

// One row per claim: { name, claimed, computed, ok }, plus a `problem` when the claim can't be checked.
export function check(markdown) {
  const { inputs, claims } = jsonBlock(markdown);
  const results = model(inputs);
  return Object.entries(claims).map(([name, claimed]) => {
    if (!Object.hasOwn(results, name)) return { name, claimed, computed: null, ok: false, problem: `no such estimate: ${name}` };
    const computed = results[name];
    let value;
    try {
      value = typeof claimed === 'number' ? claimed : parseQuantity(claimed);
    } catch (err) {
      return { name, claimed, computed, ok: false, problem: err.message };
    }
    // Trimmed as in serversNeeded: 11 / 10 - 1 is 0.10000000000000009.
    const off = Number(Math.abs(value / computed - 1).toPrecision(12));
    return { name, claimed, computed, ok: computed === 0 ? value === 0 : off <= TOLERANCE };
  });
}

const BYTES = new Set(['storageBytes', 'peakEgressBytesPerSecond', 'cacheBytes']);
const show = (name, n) => (BYTES.has(name) ? formatBytes(n) + (name.endsWith('PerSecond') ? '/s' : '')
  : Number(n.toPrecision(4)).toLocaleString('en-US'));

// Run as a command, not imported. realpathSync: through a symbolic link, argv[1] keeps the link's path.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const markdown = readFileSync(process.argv[2], 'utf8');
  const rows = check(markdown);
  for (const r of rows) {
    if (r.problem) console.log(`WRONG ${r.name}: ${r.problem}`);
    else console.log(`${r.ok ? 'ok   ' : 'WRONG'} ${r.name}: you wrote ${r.claimed}, the model says ${show(r.name, r.computed)}`);
  }
  const { inputs, claims } = jsonBlock(markdown);
  const unclaimed = Object.keys(model(inputs)).filter((name) => !Object.hasOwn(claims, name));
  if (unclaimed.length) console.log(`no claim for ${unclaimed.join(', ')}: work them out by hand too`);
  // A document that claims nothing hasn't been checked, so it fails too.
  process.exitCode = rows.length > 0 && rows.every((r) => r.ok) ? 0 : 1;
}
