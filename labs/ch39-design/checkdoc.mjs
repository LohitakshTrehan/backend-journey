// Chapter 39: checks the bones of a design doc before people spend time reviewing it.
//   node checkdoc.mjs designs/shared-notes.md
//   node checkdoc.mjs --milestone milestone.md
// It can't tell whether a design is good: that's the review's job. It checks that the doc has what
// every review needs: scope, goals and non-goals, numbers, alternatives with their trade-offs, the
// estimates (recomputed by Chapter 25's checker), and the cross-cutting concerns.
import { readFileSync } from 'node:fs';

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

// Splits a Markdown document at its headings: one { level, title, body } per heading, in order. The
// body is the text up to the next heading of any level, trimmed. A line that starts with # inside a
// fenced code block (```) is code, not a heading. Text before the first heading is ignored.
export function sections(markdown) {
  throw new Error('sections is not written yet (Step 1)');
}

// The sections nested under the first section titled `title`: those after it with a deeper level,
// up to the next heading at its level or higher. Each keeps its own body only.
export function under(list, title) {
  const i = list.findIndex((s) => s.title === title);
  if (i < 0) return [];
  const out = [];
  for (const s of list.slice(i + 1)) {
    if (s.level <= list[i].level) break;
    out.push(s);
  }
  return out;
}

const bullets = (body) => body.split('\n').filter((l) => /^\s*[-*] \S/.test(l));

// The doc's shape: a # title, the "Status:", "Author:" and "Reviewers:" lines before the first ##
// section, every REQUIRED section as a ## heading, in order, none of them empty (a section with
// nothing but subsections isn't empty), and no <placeholder> or TODO left from the template.
export function checkStructure(markdown) {
  throw new Error('checkStructure is not written yet (Step 1)');
}

// Goals and non-goals: a ### Goals and a ### Non-goals part, each with at least two bullets. The
// non-goals bound the scope: what reviewers shouldn't expect, so they don't ask for it.
export function checkGoals(markdown) {
  throw new Error('checkGoals is not written yet (Step 2)');
}

// Numbers, not adjectives. Requirements must state a latency at a percentile (p50, p95, p99...,
// with ms or s), an availability as a percentage with a decimal point (99.9%), and a scale: a number
// of users, or of requests or operations a second. Cross-cutting concerns needs a ### part for each
// of CONCERNS, and Reliability names its SLO as a percentage.
export function checkNumbers(markdown) {
  throw new Error('checkNumbers is not written yet (Step 2)');
}

// Alternatives considered: at least two ### alternatives, each with a "- Pros:" bullet, a "- Cons:"
// bullet and a "- Why not:" bullet, each with text after the colon.
export function checkAlternatives(markdown) {
  throw new Error('checkAlternatives is not written yet (Step 3)');
}

// Estimates: the section holds a ```json block, and Chapter 25's checker agrees with its claims.
// `check` is Chapter 25's check(markdown): one { name, claimed, computed, ok, problem } row per claim.
// A row that isn't ok becomes a problem naming the estimate; if check throws, its message does.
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
// and at least ten rows. Each row has a YYYY-MM-DD date, a drill named only once in the table,
// minutes from 1 to 90, a reference that is a Markdown link, a rubric score from 1.0 to 4.0, and
// what the reference had that you missed. Returns { designs, problems }: designs counts the rows.
export function checkMilestone(markdown) {
  throw new Error('checkMilestone is not written yet (Step 5)');
}

if (import.meta.filename === process.argv[1]) {
  const [flag, file = flag] = process.argv.slice(2);
  if (!file) {
    console.error('usage: node checkdoc.mjs DESIGN.md | node checkdoc.mjs --milestone milestone.md');
    process.exit(2);
  }
  const text = readFileSync(file, 'utf8');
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
