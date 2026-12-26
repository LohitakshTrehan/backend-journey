// Chapter 39: a design drill on the clock, as in an interview.
//   node drill.mjs                    a drill you haven't recorded in milestone.md, at random
//   node drill.mjs "Web crawler"      that drill
//   node drill.mjs --list             every drill
// Optional: MINUTES (1 to 90, default 45). It prints each phase as it starts; work on paper or a whiteboard.
import { readFileSync, realpathSync } from 'node:fs';

const here = (file) => new URL(file, import.meta.url);
// The rows of the first Markdown table with a Drill column, as objects keyed by its header's names,
// lowercased. A table is a run of lines that start with |, so other tables in the file are ignored.
export const table = (markdown) => {
  const tables = [];
  let current = null;
  for (const line of markdown.split('\n')) {
    if (!line.trim().startsWith('|')) {
      current = null;
      continue;
    }
    if (!current) tables.push((current = []));
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (!cells.every((c) => /^:?-+:?$/.test(c))) current.push(cells);
  }
  const rows = tables.find((t) => t[0]?.some((h) => h.toLowerCase() === 'drill')) ?? [];
  const header = (rows.shift() ?? []).map((c) => c.toLowerCase());
  return rows.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
};

export const allDrills = () => table(readFileSync(here('drills.md'), 'utf8')).map((r) => ({ name: r.drill, chapter: r.chapter, question: r['the question'], algomaster: r.algomaster, jordan: r['jordan has no life'] }));

// The phases of a 45-minute design interview, scaled to MINUTES.
const PHASES = [
  ['Requirements and scope: ask, then write down what you will and won\'t build', 5],
  ['Estimates: users, requests a second, storage, bandwidth (Chapter 25)', 5],
  ['API and data model', 8],
  ['High-level design: the boxes, and one request through them', 10],
  ['Deep dives: the two hardest parts, with alternatives', 12],
  ['Wrap-up: bottlenecks, failures, what you would do next', 5],
];

function run(arg) {
  const drills = allDrills();
  const done = new Set(table(readFileSync(here('milestone.md'), 'utf8')).map((r) => r.drill?.toLowerCase()));
  if (arg === '--list') {
    for (const d of drills) console.log(`${done.has(d.name.toLowerCase()) ? 'done' : '    '}  ${d.name} (Chapter ${d.chapter}): ${d.question}`);
    return;
  }
  const minutes = Number(process.env.MINUTES ?? 45);
  if (!(minutes >= 1 && minutes <= 90)) {
    console.error(`MINUTES must be a number from 1 to 90, not "${process.env.MINUTES}"`);
    process.exit(1);
  }
  const choices = arg ? drills.filter((d) => d.name.toLowerCase() === arg.toLowerCase()) : drills.filter((d) => !done.has(d.name.toLowerCase()));
  if (!choices.length) {
    console.error(arg ? `no drill named "${arg}": see node drill.mjs --list` : 'every drill is in milestone.md already');
    process.exit(1);
  }
  const drill = choices[Math.floor(Math.random() * choices.length)];
  const scale = minutes / PHASES.reduce((sum, [, m]) => sum + m, 0);
  const clock = () => new Date().toTimeString().slice(0, 8);

  console.log(`\n${drill.name}: ${drill.question}\n${minutes} minutes, starting ${clock()}.\n`);
  let at = 0;
  for (const [phase, m] of PHASES) {
    setTimeout(() => console.log(`${clock()}  ${phase} (${Math.round(m * scale)} min)`), at * 60_000);
    at += m * scale;
  }
  setTimeout(() => {
    console.log(`${clock()}  Time. Now compare with the references, score the rubric, and add a row to milestone.md:`);
    console.log(`  AlgoMaster: ${drill.algomaster}\n  Jordan has no life: ${drill.jordan}`);
  }, at * 60_000);
}

// Run as a command, not imported by checkdoc.mjs, which reads the drills' names.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) run(process.argv[2]);
