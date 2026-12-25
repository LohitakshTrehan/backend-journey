// Chapter 39: checks the bones of a design doc before people spend time reviewing it.
//   node checkdoc.mjs designs/shared-notes.md
//   node checkdoc.mjs --milestone milestone.md
// It can't tell whether a design is good: that's the review's job. It checks that the doc has what
// every review needs: scope, goals and non-goals, numbers, alternatives with their trade-offs, the
// estimates (recomputed by Chapter 25's checker), and the cross-cutting concerns.
import { readFileSync, realpathSync } from 'node:fs';

// The sections a design doc has, in this order, as ## headings.
export const REQUIRED = [
  'Context and scope',
  'Goals and non-goals',
  'Requirements',
  'Estimates',
  'Design',
  'Alternatives considered',
  'Cross-cutting concerns',
  'Rollout',
  'Open questions',
];
// The ### parts of Cross-cutting concerns.
export const CONCERNS = ['Security and privacy', 'Reliability', 'Observability', 'Cost'];

// Splits a Markdown document at its headings: one { level, title, body } per heading, in order. A
// heading is 1 to 6 #, a space, and the title, trimmed. The body is the text up to the next heading
// of any level, trimmed. Lines inside a fenced code block are code, not headings: a fence is a line
// that starts, after any indentation, with three or more ` or ~, and it ends at the next line that
// starts with at least as many of the same character. Text before the first heading is ignored;
// \r\n line ends work too.
export function sections(markdown) {
  throw new Error('sections is not written yet (Step 1)');
}

// The sections nested under the first ## section titled `title` (or the given level): those after it
// with a deeper level, up to the next heading at its level or higher. Each keeps its own body only.
export function under(list, title, level = 2) {
  const i = list.findIndex((s) => s.title === title && s.level === level);
  if (i < 0) return [];
  const out = [];
  for (const s of list.slice(i + 1)) {
    if (s.level <= list[i].level) break;
    out.push(s);
  }
  return out;
}

const bullets = (body) => body.split('\n').filter((l) => /^\s*[-*] \S/.test(l));
// The prose of a document: fenced code blocks and inline code removed, so they can't hold placeholders.
function prose(markdown) {
  const kept = [];
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f && !fence) {
      fence = f[1];
      continue;
    }
    if (f && f[1][0] === fence[0] && f[1].length >= fence.length) {
      fence = null;
      continue;
    }
    if (!fence) kept.push(line);
  }
  return kept.join('\n').replace(/`[^`\n]*`/g, '');
}

// The doc's shape: a # title first, the "Status:", "Author:" and "Reviewers:" lines, each with text,
// between it and the first ## section, every REQUIRED section as a ## heading, in order (reported
// only when none is missing), none of them empty (a section whose only text is in its subsections
// isn't empty), and no <placeholder>, even one that spans lines, or TODO left from the template. A
// placeholder has a letter or a dot right after its <, so a comparison such as "p99 < 60 s", an
// arrow such as <-> and a <!-- comment --> aren't one; neither are code (fenced blocks and inline
// code), <https://...> links, or the HTML tags details, summary, br, kbd, sub, sup and img written
// as tags: the name, any attributes (open, or name="value"), then > or />. So <summary> and
// <img src="chart.png"> are tags, while <summary of the impact> and <sub-cause> are placeholders.
export function checkStructure(markdown) {
  throw new Error('checkStructure is not written yet (Step 1)');
}

// Goals and non-goals: a ### Goals and a ### Non-goals part, each with at least two bullets. The
// non-goals bound the scope: what reviewers shouldn't expect, so they don't ask for it.
export function checkGoals(markdown) {
  throw new Error('checkGoals is not written yet (Step 2)');
}

// Numbers, not adjectives. Requirements (its ## body and its subsections) must state, each on one
// line: a latency, a percentile (p99, or the 99th percentile) and a time (ms, s, seconds) together;
// an availability, a percentage of at least two digits with a decimal point (99.9%); and a scale, a
// number (with k, M, B, thousand, million or billion if you like, but not a %), then at most two
// words, then what it counts: users, requests, QPS, RPS, operations, ops, reads, writes, edits,
// batches, events or messages. Cross-cutting concerns needs a ### part with text for each of
// CONCERNS, and its Reliability part names its SLO as a percentage.
export function checkNumbers(markdown) {
  throw new Error('checkNumbers is not written yet (Step 2)');
}

// Alternatives considered: at least two ### alternatives, each with a "- Pros:" bullet, a "- Cons:"
// bullet and a "- Why not:" bullet (a * bullet counts too), each with text after the colon.
export function checkAlternatives(markdown) {
  throw new Error('checkAlternatives is not written yet (Step 3)');
}

// Estimates: the ## Estimates section holds a ```json block, and Chapter 25's checker agrees with its
// claims. `check` is Chapter 25's check(markdown), which reads the first ```json block that holds
// "inputs" in what it's given, so give it the section's own text, "## Estimates" and its body: a json
// example elsewhere in the doc can't be mistaken for the estimates. It returns one { name, claimed,
// computed, ok, problem } row per claim. No rows is a problem: the block claims nothing. A row that
// isn't ok becomes a problem naming the estimate; if check throws, its message does.
export function checkEstimates(markdown, check) {
  throw new Error('checkEstimates is not written yet (Step 4)');
}

// Every check, in order. `check` is Chapter 25's estimate checker.
export function checkDoc(markdown, { check }) {
  return [
    ...checkStructure(markdown),
    ...checkGoals(markdown),
    ...checkNumbers(markdown),
    ...checkAlternatives(markdown),
    ...checkEstimates(markdown, check),
  ];
}

// The Part IV milestone: a table with the columns Date, Drill, Minutes, Reference, Score and Missed,
// found by name in any order, and at least ten rows below the header and its separator (a row of
// dashes, with or without colons). The table ends at its first line that isn't a table row, and
// other tables in the file are ignored. Each row has a real date, as YYYY-MM-DD, a drill named only
// once in the table (ignoring case), whole minutes from 1 to 90, a reference that is a Markdown link
// with a text and a URL, a rubric score from 1 to 4, and what the reference had that you missed. A
// file with no such table is a problem, not an error. Returns { designs, problems }: designs counts
// the rows.
export function checkMilestone(markdown) {
  throw new Error('checkMilestone is not written yet (Step 5)');
}

// Run as a command, not imported. realpathSync: through a symbolic link, argv[1] keeps the link's path.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const args = process.argv.slice(2);
  const flag = args[0] === '--milestone' ? args.shift() : null;
  const file = args[0];
  if (args.length !== 1) {
    console.error('usage: node checkdoc.mjs DESIGN.md | node checkdoc.mjs --milestone milestone.md');
    process.exit(2);
  }
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  let problems;
  if (flag === '--milestone') {
    const result = checkMilestone(text);
    problems = result.problems;
    console.log(`${result.designs} designs recorded`);
  } else {
    // Chapter 25's checker recomputes the estimates; it works once you've written its check().
    const { check } = await import('../ch25-estimation/check.mjs');
    problems = checkDoc(text, { check });
  }
  for (const p of problems) console.log(`- ${p}`);
  if (problems.length) process.exit(1);
  console.log(`${file}: ready for review`);
}
