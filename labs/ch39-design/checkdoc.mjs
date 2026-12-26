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

// What the checks report, word for word: the tests compare these sentences, so use them as they are.
// Some are strings, and some are functions that take what to name.
export const MESSAGES = {
  // checkStructure
  title: 'the doc starts with a # title',
  field: (name) => `missing "${name}:" line under the title`, // 'Status', 'Author' or 'Reviewers'
  missing: (titles) => `missing sections: ${titles.join(', ')}`, // a list, in REQUIRED's order
  order: (titles) => `sections out of order: ${titles.join(', ')}`, // the ones it has, in its order
  empty: (title) => `the ${title} section is empty`,
  placeholder: 'a <placeholder> from the template is still there',
  todo: 'a TODO is still there',
  // checkGoals
  noGoals: (name) => `Goals and non-goals needs a "### ${name}" part`, // 'Goals' or 'Non-goals'
  fewGoals: (name, count) => `${name} needs at least two bullets, not ${count}`,
  // checkNumbers
  latency: 'Requirements needs a latency at a percentile, such as "p99 under 1 s" or "within 1 s for 99% of requests"',
  availability: 'Requirements needs an availability, such as 99.9%',
  scale: 'Requirements needs a scale: a number and what it counts, such as "1 million users", "5,000 requests a second" or "20 TB a year"',
  noConcern: (name) => `Cross-cutting concerns needs a "### ${name}" part`,
  emptyConcern: (name) => `the "### ${name}" part of Cross-cutting concerns is empty`,
  slo: 'Reliability needs its SLO as a percentage',
  // checkAlternatives
  fewAlternatives: (count) => `Alternatives considered needs at least two ### alternatives, not ${count}`,
  noBullet: (title, label) => `alternative "${title}" needs a "- ${label}: ..." bullet`, // 'Pros', 'Cons' or 'Why not'
  // checkEstimates
  noJson: "Estimates needs a ```json block of inputs and claims, for Chapter 25's checker",
  noClaims: "Estimates needs at least one claim for Chapter 25's checker to recompute",
  unchecked: (error) => `the estimates couldn't be checked: ${error.message}`,
  wrongClaim: (row) => `estimate ${row.name}: you wrote ${row.claimed}, the model says ${row.computed}`,
  badClaim: (row) => `estimate ${row.name}: ${row.problem}`, // a row with a problem of its own
  // checkMilestone: each of a row's starts with its drill's name, or "row 3" when it has none
  columns: (names) => `the table needs the columns ${names.join(', ')}`, // in lowercase
  date: (where) => `${where}: the date must be YYYY-MM-DD`,
  noDrill: (where) => `${where}: name the drill`,
  twice: (where) => `${where}: the same drill twice; ten designs means ten different ones`,
  minutes: (where) => `${where}: minutes must be a whole number from 1 to 90`,
  reference: (where) => `${where}: the reference must be a link to the design you compared against`,
  score: (where) => `${where}: the score must be the rubric's, from 1 to 4`,
  missed: (where) => `${where}: say what the reference had that you missed`,
  fewDesigns: (count) => `${count} of the milestone's 10 designs`,
};

// A line that opens a fenced code block: after any indentation, three or more ` or ~. With backticks,
// no other backtick may follow on the line: ```npm ci``` is code inside a sentence, as in CommonMark.
export const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;

// Splits a Markdown document at its headings, and returns an array with one { level, title, body } per
// heading, in order. A heading is 1 to 6 #, a space or a tab, and the title, trimmed; a run of #s after
// the title and a space closes the heading, and isn't part of the title. The body is the text up to the
// next heading of any level, trimmed. Lines inside a fenced code block are code, not headings: FENCE
// matches the line that opens one, and it ends at the next line that starts with at least as many of
// the same character. Text before the first heading is ignored; \r\n line ends work too.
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

// Is there something to read in `text`? Not when it's empty, only a <!-- comment -->, or only TODO or TBD.
function hasText(text) {
  const words = text.replace(/<!--[\s\S]*?-->/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length > 1 || (words.length === 1 && !/^(todo|tbd)$/i.test(words[0]));
}
// The lines of a body that are bullets with text, each trimmed of its indentation.
const bullets = (body) => body.split('\n').map((l) => l.trim()).filter((l) => /^[-*] /.test(l) && hasText(l));
// The prose of a document: fenced code blocks, inline code and <!-- comments --> removed, so they can't
// hold placeholders. Inline code ends at the next run of as many backticks as began it.
function prose(markdown) {
  const kept = [];
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const f = FENCE.exec(line);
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
  return kept.join('\n').replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, '').replace(/<!--[\s\S]*?-->/g, '');
}

// In the checks below, "text" means what hasText says: a comment, a TODO or a TBD alone isn't text.

// The doc's shape: a # title first, the "Status:", "Author:" and "Reviewers:" lines, each with text,
// between it and the first ## section, every REQUIRED section as a ## heading, in order (reported
// only when none is missing), none of them empty (a section whose only text is in its subsections
// isn't empty), and no <placeholder>, even one that spans lines, or TODO left from the template. A
// placeholder has a letter or a dot right after its <, and no letter or digit right before it. So
// comparisons such as "p99 < 60 s" and "p50<p99", and an arrow such as <->, aren't one; neither are what
// prose leaves out (code and comments), <https://...> links, or the HTML tags details, summary, br, kbd,
// sub, sup and img written as tags: the name, any attributes (open, or name="value"), then > or />. So
// <summary> and <img src="chart.png"> are tags, while <summary of the impact> and <sub-cause> are
// placeholders. Returns an array of the problems it finds, as sentences from MESSAGES: empty when all is well.
export function checkStructure(markdown) {
  throw new Error('checkStructure is not written yet (Step 1)');
}

// Goals and non-goals: a ### Goals and a ### Non-goals part, each with at least two bullets with text.
// The non-goals bound the scope: what reviewers shouldn't expect, so they don't ask for it. Returns an
// array of problems, as checkStructure does.
export function checkGoals(markdown) {
  throw new Error('checkGoals is not written yet (Step 2)');
}

// What a scale may count, in any case, and the times it may be counted over.
const COUNTED = 'users|people|viewers|readers|editors|customers|drivers|riders|players|accounts|devices|dau|mau|'
  + 'requests|queries|searches|calls|operations|ops|reads|writes|qps|rps|tps|connections|sockets|sessions|'
  + 'events|messages|notifications|comments|posts|edits|batches|clicks|views|orders|payments|transactions|transfers|'
  + 'bookings|bids|tickets|seats|notes|documents|files|photos|images|videos|uploads|downloads|pages|urls|links|rows|'
  + 'kb|mb|gb|tb|pb';
const PERIOD = 's|sec|second|min|minute|h|hour|day|week|month|year';
// Does the line state a scale? A number, or "a million", then at most two other words, then something
// COUNTED ("1 million daily users", "10M DAU", "20 TB"); or a number, then at most three words, then a rate
// ("10,000 a second", "5,000 req/s"). A percentage isn't a scale, nor is a length of time, such as the 30
// in "30 days after users leave".
export function isScale(line) {
  const number = /(?<![\w.,])(\d[\d,.]*|a(?= (thousand|million|billion)))(\s?(k|m|b|thousand|million|billion)\b)?/gi;
  const aTime = /^[\s-]*(ms|milliseconds?|s|secs?|seconds?|mins?|minutes?|h|hours?|days?|weeks?|months?|years?)\b/i;
  const counted = new RegExp(`^(\\s+[\\w-]+){0,2}?\\s*\\b(${COUNTED})\\b`, 'i');
  const rate = new RegExp(`^(\\s+[\\w-]+){0,3}?(\\s+(a|an|per)\\s+|\\s?/\\s?)(${PERIOD})\\b`, 'i');
  return [...line.matchAll(number)].some((m) => {
    const rest = line.slice(m.index + m[0].length); // what follows the number
    return !aTime.test(rest) && (counted.test(rest) || rate.test(rest));
  });
}

// Numbers, not adjectives. Requirements (its ## body and its subsections) must state, each on one line:
// - a latency: a time (ms, s, sec, seconds) with a percentile (p50, p99, p99.9 or the 99th percentile), or
//   with the share of requests that make it, from 50% up ("within 1 s for 99% of requests");
// - an availability: a percentage from 90 up, with a decimal point (99.9%);
// - a scale: a line for which isScale, above, is true.
// Cross-cutting concerns needs a ### part with text for each of CONCERNS, and its Reliability part names
// its SLO as a percentage. Returns an array of problems, as checkStructure does.
export function checkNumbers(markdown) {
  throw new Error('checkNumbers is not written yet (Step 2)');
}

// Alternatives considered: at least two ### alternatives, each with a "- Pros:" bullet, a "- Cons:"
// bullet and a "- Why not:" bullet (a * bullet counts too), each with text after the colon and a space.
// Returns an array of problems, as checkStructure does.
export function checkAlternatives(markdown) {
  throw new Error('checkAlternatives is not written yet (Step 3)');
}

// Estimates: the ## Estimates section holds a ```json block, and Chapter 25's checker agrees with its
// claims. `check` is Chapter 25's check(markdown), which reads the first ```json block that holds
// "inputs" in what it's given, so give it the section's own text, "## Estimates" and its body: a json
// example elsewhere in the doc can't be mistaken for the estimates. It returns one { name, claimed,
// computed, ok, problem } row per claim. No rows is a problem: the block claims nothing. Each row that
// isn't ok becomes a problem: its own (badClaim) when it has one, or else the two numbers (wrongClaim). If
// check throws, its error becomes the only problem. Returns an array of problems, as checkStructure does.
export function checkEstimates(markdown, check) {
  throw new Error('checkEstimates is not written yet (Step 4)');
}

// Every check, in order. `check` is Chapter 25's estimate checker. Some editors save a byte order mark, a
// character nobody sees, before the title: it goes first.
export function checkDoc(text, { check }) {
  const markdown = text.replace(/^\uFEFF/, '');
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
// file with no such table is a problem, not an error. Returns { designs, problems }: designs counts the
// rows, good and bad, and problems is an array of sentences from MESSAGES.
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
    // A drill counts under its name in drills.md, or "Rate limiter" and "Rate limiter, again" would be two.
    const { allDrills, table } = await import('./drill.mjs');
    const names = allDrills().map((d) => d.name.toLowerCase());
    for (const { drill } of table(text)) {
      if (drill && !names.includes(drill.toLowerCase())) problems.push(`${drill}: no such drill in drills.md. Use its name there, or, for a drill of your own, add a row for it there`);
    }
  } else {
    // Chapter 25's checker recomputes the estimates; it works once you've written its check().
    const { check } = await import('../ch25-estimation/check.mjs');
    problems = checkDoc(text, { check });
  }
  for (const p of problems) console.log(`- ${p}`);
  if (problems.length) process.exit(1);
  console.log(`${file}: ready for review`);
}
