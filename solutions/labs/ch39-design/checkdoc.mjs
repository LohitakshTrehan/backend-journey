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
  const out = [];
  let fence = null; // the ``` or ~~~ that opened the block we're in
  let current = null;
  for (const line of markdown.split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    const opens = f && !fence;
    const closes = f && fence && f[1][0] === fence[0] && f[1].length >= fence.length;
    if (opens) fence = f[1];
    if (closes) fence = null;
    const m = !fence && !opens && !closes && /^(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
    if (m) {
      current = { level: m[1].length, title: m[2], lines: [] };
      out.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return out.map(({ level, title, lines }) => ({ level, title, body: lines.join('\n').trim() }));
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
  const problems = [];
  const list = sections(markdown);
  if (list[0]?.level !== 1) problems.push('the doc starts with a # title');
  const front = markdown.split(/^## /m)[0];
  const title = front.search(/^# /m);
  const head = title < 0 ? '' : front.slice(title); // from the title to the first ## section
  for (const field of ['Status', 'Author', 'Reviewers']) {
    if (!new RegExp(`^${field}: \\S`, 'm').test(head)) problems.push(`missing "${field}:" line under the title`);
  }
  const top = list.filter((s) => s.level === 2).map((s) => s.title);
  const missing = REQUIRED.filter((t) => !top.includes(t));
  if (missing.length) problems.push(`missing sections: ${missing.join(', ')}`);
  const order = top.filter((t) => REQUIRED.includes(t));
  if (!missing.length && order.join('|') !== REQUIRED.join('|')) problems.push(`sections out of order: ${order.join(', ')}`);
  for (const title of REQUIRED) {
    const s = list.find((x) => x.level === 2 && x.title === title);
    if (s && !s.body && under(list, title).every((x) => !x.body)) problems.push(`the ${title} section is empty`);
  }
  const text = prose(markdown);
  // A tag is skipped only when written whole: its name, any attributes, then > or />.
  if (/<(?!https?:\/\/)(?!(?:details|summary|br|kbd|sub|sup|img)(?:\s+(?:open|[\w-]+=(?:"[^"]*"|'[^']*')))*\s*\/?>)[A-Za-z.][^<>]*>/.test(text)) problems.push('a <placeholder> from the template is still there');
  if (/\bTODO\b/.test(text)) problems.push('a TODO is still there');
  return problems;
}

// Goals and non-goals: a ### Goals and a ### Non-goals part, each with at least two bullets. The
// non-goals bound the scope: what reviewers shouldn't expect, so they don't ask for it.
export function checkGoals(markdown) {
  const problems = [];
  const parts = under(sections(markdown), 'Goals and non-goals');
  for (const name of ['Goals', 'Non-goals']) {
    const part = parts.find((s) => s.title === name);
    if (!part) problems.push(`Goals and non-goals needs a "### ${name}" part`);
    else if (bullets(part.body).length < 2) problems.push(`${name} needs at least two bullets, not ${bullets(part.body).length}`);
  }
  return problems;
}

// Numbers, not adjectives. Requirements (its ## body and its subsections) must state, each on one
// line: a latency, a percentile (p99, or the 99th percentile) and a time (ms, s, seconds) together;
// an availability, a percentage of at least two digits with a decimal point (99.9%); and a scale, a
// number (with k, M, B, thousand, million or billion if you like, but not a %), then at most two
// words, then what it counts: users, requests, QPS, RPS, operations, ops, reads, writes, edits,
// batches, events or messages. Cross-cutting concerns needs a ### part with text for each of
// CONCERNS, and its Reliability part names its SLO as a percentage.
export function checkNumbers(markdown) {
  const problems = [];
  const list = sections(markdown);
  const req = [list.find((s) => s.level === 2 && s.title === 'Requirements'), ...under(list, 'Requirements')]
    .filter(Boolean)
    .map((s) => s.body)
    .join('\n');
  const lines = req.split('\n');
  const percentile = /\b(p\d{2,3}(\.\d+)?|\d{2}(\.\d+)?(st|nd|rd|th) percentile)\b/i;
  const time = /\b\d+(\.\d+)?\s?(ms|s|sec|secs|seconds?|milliseconds?)\b/i;
  if (!lines.some((l) => percentile.test(l) && time.test(l))) problems.push('Requirements needs a latency at a percentile, such as "p99 under 1 s"');
  if (!lines.some((l) => /\b\d{2,3}\.\d+\s?%/.test(l))) problems.push('Requirements needs an availability, such as 99.9%');
  const scale = /\b\d[\d,.]*\s?(k|m|b|thousand|million|billion)?(?!\s?%)\s+(\w+\s+){0,2}?(users|requests|qps|rps|operations|ops|reads|writes|edits|batches|events|messages)\b/i;
  if (!lines.some((l) => scale.test(l))) problems.push('Requirements needs a scale: users, or requests or operations a second');
  const parts = under(list, 'Cross-cutting concerns');
  for (const name of CONCERNS) {
    const part = parts.find((s) => s.level === 3 && s.title === name);
    if (!part) problems.push(`Cross-cutting concerns needs a "### ${name}" part`);
    else if (!part.body) problems.push(`the "### ${name}" part of Cross-cutting concerns is empty`);
  }
  const reliability = parts.find((s) => s.level === 3 && s.title === 'Reliability');
  if (reliability?.body && !/\d+(\.\d+)?\s?%/.test(reliability.body)) problems.push('Reliability needs its SLO as a percentage');
  return problems;
}

// Alternatives considered: at least two ### alternatives, each with a "- Pros:" bullet, a "- Cons:"
// bullet and a "- Why not:" bullet (a * bullet counts too), each with text after the colon.
export function checkAlternatives(markdown) {
  const problems = [];
  const alternatives = under(sections(markdown), 'Alternatives considered').filter((s) => s.level === 3);
  if (alternatives.length < 2) problems.push(`Alternatives considered needs at least two ### alternatives, not ${alternatives.length}`);
  for (const alt of alternatives) {
    for (const label of ['Pros', 'Cons', 'Why not']) {
      if (!new RegExp(`^\\s*[-*] ${label}: \\S`, 'm').test(alt.body)) problems.push(`alternative "${alt.title}" needs a "- ${label}: ..." bullet`);
    }
  }
  return problems;
}

// Estimates: the ## Estimates section holds a ```json block, and Chapter 25's checker agrees with its
// claims. `check` is Chapter 25's check(markdown), which reads the first ```json block that holds
// "inputs" in what it's given, so give it the section's own text, "## Estimates" and its body: a json
// example elsewhere in the doc can't be mistaken for the estimates. It returns one { name, claimed,
// computed, ok, problem } row per claim. No rows is a problem: the block claims nothing. A row that
// isn't ok becomes a problem naming the estimate; if check throws, its message does.
export function checkEstimates(markdown, check) {
  const estimates = sections(markdown).find((s) => s.level === 2 && s.title === 'Estimates');
  if (!estimates || !/```json[ \t]*\n/.test(estimates.body)) return ['Estimates needs a ```json block of inputs and claims, for Chapter 25\'s checker'];
  let rows;
  try {
    rows = check(`## Estimates\n\n${estimates.body}\n`);
  } catch (err) {
    return [`the estimates couldn't be checked: ${err.message}`];
  }
  if (!rows.length) return ['Estimates needs at least one claim for Chapter 25\'s checker to recompute'];
  return rows
    .filter((r) => !r.ok)
    .map((r) => (r.problem ? `estimate ${r.name}: ${r.problem}` : `estimate ${r.name}: you wrote ${r.claimed}, the model says ${r.computed}`));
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
  const problems = [];
  const columns = ['date', 'drill', 'minutes', 'reference', 'score', 'missed'];
  // Each table: a run of lines that start with |, as rows of cells, without separator rows.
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
  const rows = tables.find((t) => t.length > 0 && columns.every((c) => t[0].map((h) => h.toLowerCase()).includes(c)));
  if (!rows) return { designs: 0, problems: [`the table needs the columns ${columns.join(', ')}`] };
  const header = rows.shift().map((c) => c.toLowerCase());
  const col = (row, name) => row[header.indexOf(name)] ?? '';
  const seen = new Set();
  for (const row of rows) {
    const drill = col(row, 'drill');
    const where = drill || `row ${rows.indexOf(row) + 1}`;
    const date = col(row, 'date');
    const day = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) problems.push(`${where}: the date must be YYYY-MM-DD`);
    if (!drill) problems.push(`${where}: name the drill`);
    else if (seen.has(drill.toLowerCase())) problems.push(`${where}: the same drill twice; ten designs means ten different ones`);
    seen.add(drill.toLowerCase());
    const minutes = col(row, 'minutes') === '' ? NaN : Number(col(row, 'minutes'));
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 90) problems.push(`${where}: minutes must be a whole number from 1 to 90`);
    if (!/\[[^\]]+\]\([^)\s]+\)/.test(col(row, 'reference'))) problems.push(`${where}: the reference must be a link to the design you compared against`);
    const score = col(row, 'score') === '' ? NaN : Number(col(row, 'score'));
    if (!(score >= 1 && score <= 4)) problems.push(`${where}: the score must be the rubric's, from 1 to 4`);
    if (!col(row, 'missed')) problems.push(`${where}: say what the reference had that you missed`);
  }
  if (rows.length < 10) problems.push(`${rows.length} of the milestone's 10 designs`);
  return { designs: rows.length, problems };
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
