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
  const out = [];
  let fenced = false;
  let current = null;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    const m = !fenced && /^(#{1,6}) +(.+?)\s*$/.exec(line);
    if (m) {
      current = { level: m[1].length, title: m[2], lines: [] };
      out.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return out.map(({ level, title, lines }) => ({ level, title, body: lines.join('\n').trim() }));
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
  const problems = [];
  const list = sections(markdown);
  if (list[0]?.level !== 1) problems.push('the doc starts with a # title');
  for (const field of ['Status', 'Author', 'Reviewers']) {
    if (!new RegExp(`^${field}: \\S`, 'm').test(markdown.split(/^## /m)[0])) problems.push(`missing "${field}:" line under the title`);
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
  const prose = markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  if (/<[^>\n]+>/.test(prose)) problems.push('a <placeholder> from the template is still there');
  if (/\bTODO\b/.test(prose)) problems.push('a TODO is still there');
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

// Numbers, not adjectives. Requirements must state a latency at a percentile (p50, p95, p99...,
// with ms or s), an availability as a percentage with a decimal point (99.9%), and a scale: a number
// of users, or of requests or operations a second. Cross-cutting concerns needs a ### part for each
// of CONCERNS, and Reliability names its SLO as a percentage.
export function checkNumbers(markdown) {
  const problems = [];
  const list = sections(markdown);
  const req = [list.find((s) => s.level === 2 && s.title === 'Requirements'), ...under(list, 'Requirements')]
    .filter(Boolean)
    .map((s) => s.body)
    .join('\n');
  if (!/\bp\d{2,3}(\.\d+)?\b/i.test(req) || !/\d+(\.\d+)?\s?(ms|s)\b/.test(req)) problems.push('Requirements needs a latency at a percentile, such as "p99 under 1 s"');
  if (!/\d+\.\d+\s?%/.test(req)) problems.push('Requirements needs an availability, such as 99.9%');
  if (!/\d[\d,.]*\s?(million|thousand|k\b|users|requests|operations|ops|writes|reads)/i.test(req)) problems.push('Requirements needs a scale: users, or requests or operations a second');
  const parts = under(list, 'Cross-cutting concerns');
  for (const name of CONCERNS) {
    const part = parts.find((s) => s.title === name);
    if (!part || !part.body) problems.push(`Cross-cutting concerns needs a "### ${name}" part`);
  }
  const reliability = parts.find((s) => s.title === 'Reliability');
  if (reliability?.body && !/\d+(\.\d+)?\s?%/.test(reliability.body)) problems.push('Reliability needs its SLO as a percentage');
  return problems;
}

// Alternatives considered: at least two ### alternatives, each with a "- Pros:" bullet, a "- Cons:"
// bullet and a "- Why not:" bullet, each with text after the colon.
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

// Estimates: the section holds a ```json block, and Chapter 25's checker agrees with its claims.
// `check` is Chapter 25's check(markdown): one { name, claimed, computed, ok, problem } row per claim.
// A row that isn't ok becomes a problem naming the estimate; if check throws, its message does.
export function checkEstimates(markdown, check) {
  const estimates = sections(markdown).find((s) => s.level === 2 && s.title === 'Estimates');
  if (!estimates || !/```json\n/.test(estimates.body)) return ['Estimates needs a ```json block of inputs and claims, for Chapter 25\'s checker'];
  let rows;
  try {
    rows = check(markdown);
  } catch (err) {
    return [`the estimates couldn't be checked: ${err.message}`];
  }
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
// and at least ten rows. Each row has a YYYY-MM-DD date, a drill named only once in the table,
// minutes from 1 to 90, a reference that is a Markdown link, a rubric score from 1.0 to 4.0, and
// what the reference had that you missed. Returns { designs, problems }: designs counts the rows.
export function checkMilestone(markdown) {
  const problems = [];
  const rows = markdown
    .split('\n')
    .filter((l) => l.trim().startsWith('|') && !/^\s*\|\s*-/.test(l))
    .map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
  const header = (rows.shift() ?? []).map((c) => c.toLowerCase());
  const columns = ['date', 'drill', 'minutes', 'reference', 'score', 'missed'];
  if (columns.some((c) => !header.includes(c))) return { designs: 0, problems: [`the table needs the columns ${columns.join(', ')}`] };
  const col = (row, name) => row[header.indexOf(name)] ?? '';
  const seen = new Set();
  for (const row of rows) {
    const drill = col(row, 'drill');
    const where = drill || `row ${rows.indexOf(row) + 1}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(col(row, 'date'))) problems.push(`${where}: the date must be YYYY-MM-DD`);
    if (!drill) problems.push(`${where}: name the drill`);
    else if (seen.has(drill.toLowerCase())) problems.push(`${where}: the same drill twice; ten designs means ten different ones`);
    seen.add(drill.toLowerCase());
    const minutes = Number(col(row, 'minutes'));
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 90) problems.push(`${where}: minutes must be a whole number from 1 to 90`);
    if (!/\[[^\]]+\]\([^)]+\)/.test(col(row, 'reference'))) problems.push(`${where}: the reference must be a link to the design you compared against`);
    const score = Number(col(row, 'score'));
    if (!(score >= 1 && score <= 4)) problems.push(`${where}: the score must be the rubric's, from 1 to 4`);
    if (!col(row, 'missed')) problems.push(`${where}: say what the reference had that you missed`);
  }
  if (rows.length < 10) problems.push(`${rows.length} of the milestone's 10 designs`);
  return { designs: rows.length, problems };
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
