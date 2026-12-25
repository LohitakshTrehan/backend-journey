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
// A claim is either a number or a string for parseQuantity. It's ok when it's within TOLERANCE of the
// model's number: |claimed / computed - 1| <= TOLERANCE, or, when the model's number is 0, when it's 0
// too. Trim the difference to 12 significant digits first, as serversNeeded does: 11 / 10 - 1 comes out
// 0.10000000000000009, and 11 is exactly 10% over 10. Two kinds of claim can't be compared, and must
// not stop the others from being checked:
// - A name that isn't one of model()'s own results (Object.hasOwn): ok: false, computed: null and
//   problem: `no such estimate: <name>`.
// - A string that parseQuantity can't read: ok: false, the model's number as computed, and its error's
//   message as problem.
export function check(markdown) {
  throw new Error('TODO: check');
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
