// Chapter 38: checks that a postmortem is complete and blameless, before anyone reviews it.
//   node postmortems/check.mjs postmortems/2027-11-14-postgres-down.md
// It prints each problem it finds and exits 1, or says the postmortem is ready for review.
import { readFileSync } from 'node:fs';

const SECTIONS = ['Summary', 'Impact', 'Timeline', 'Root causes', 'Trigger', 'Detection', 'Resolution', 'Action items', 'Lessons learned'];
const LESSONS = ['What went well', 'What went wrong', 'Where we got lucky'];
const MOMENTS = ['Start', 'Detected', 'Mitigated', 'Resolved'];
// Words that look for someone to blame instead of a cause to fix.
const BLAME = [/\bshould have\b/i, /\bshould've\b/i, /\bhuman error\b/i, /\bcareless/i, /\bfault of\b/i, /\bblame/i, /\bforgot\b/i, /\bfailed to notice\b/i, /\bstupid\b/i, /\bnegligen/i];

export function checkPostmortem(text) {
  const problems = [];
  const lines = text.split('\n');
  if (/<[^>\n]*>/.test(text.replace(/`[^`]*`/g, ''))) problems.push('a <placeholder> from the template is still there');

  // Sections: the ## headings, in order.
  const headings = lines.filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim());
  const missing = SECTIONS.filter((s) => !headings.includes(s));
  if (missing.length) problems.push(`missing sections: ${missing.join(', ')}`);
  const order = headings.filter((h) => SECTIONS.includes(h));
  if (!missing.length && order.join() !== SECTIONS.join()) problems.push(`sections out of order: ${order.join(', ')}`);
  const section = (name) => {
    const i = lines.findIndex((l) => l === `## ${name}`);
    if (i < 0) return '';
    const end = lines.findIndex((l, j) => j > i && /^## /.test(l));
    return lines.slice(i + 1, end < 0 ? undefined : end).join('\n').trim();
  };
  for (const name of SECTIONS) if (headings.includes(name) && !section(name)) problems.push(`the ${name} section is empty`);
  for (const sub of LESSONS) if (!lines.includes(`### ${sub}`)) problems.push(`Lessons learned needs a "### ${sub}" part`);

  for (const field of ['Date', 'Status', 'Authors']) if (!new RegExp(`^${field}: \\S`, 'm').test(text)) problems.push(`missing "${field}:" line`);
  if (!/^Date: \d{4}-\d{2}-\d{2}$/m.test(text)) problems.push('Date must be YYYY-MM-DD');
  if (!/^Status: (draft|reviewed|final)$/m.test(text)) problems.push('Status must be draft, reviewed or final');

  // Impact: numbers, not adjectives.
  const impact = section('Impact');
  if (!/\d+(\.\d+)?\s?%/.test(impact)) problems.push('Impact needs the percentage of requests that failed');
  if (!/\d+(\.\d+)?\s?(minutes?|min\b|seconds?|s\b)/.test(impact)) problems.push('Impact needs how long users were affected');
  if (!/error budget/i.test(impact)) problems.push('Impact needs how much of the error budget was spent');

  // Timeline: times in order, with the four moments marked.
  const entries = section('Timeline')
    .split('\n')
    .map((l) => l.match(/^- (\d{2}):(\d{2}):(\d{2}) (.*)$/))
    .filter(Boolean)
    .map(([, h, m, s, rest]) => ({ t: +h * 3600 + +m * 60 + +s, rest }));
  if (entries.length < 4) problems.push('Timeline needs at least four "- HH:MM:SS ..." entries');
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].t < entries[i - 1].t) problems.push(`Timeline is out of order at "${entries[i].rest}"`);
  }
  const at = {};
  for (const moment of MOMENTS) {
    const e = entries.find((x) => x.rest.startsWith(`**${moment}.**`));
    if (e) at[moment] = e.t;
    else problems.push(`Timeline needs an entry that starts with **${moment}.**`);
  }
  if (MOMENTS.every((m) => m in at) && !MOMENTS.every((m, i) => i === 0 || at[m] >= at[MOMENTS[i - 1]])) {
    problems.push('Start, Detected, Mitigated and Resolved must come in that order');
  }
  // The stated durations must agree with the timeline, to within 5 seconds.
  for (const [name, sectionName, moment] of [['Time to detect', 'Detection', 'Detected'], ['Time to mitigate', 'Resolution', 'Mitigated']]) {
    const m = section(sectionName).match(new RegExp(`^${name}: (\\d+):(\\d{2})$`, 'm'));
    if (!m) problems.push(`${sectionName} needs a "${name}: M:SS" line`);
    else if ('Start' in at && moment in at) {
      const stated = +m[1] * 60 + +m[2];
      const actual = at[moment] - at.Start;
      if (Math.abs(stated - actual) > 5) problems.push(`${name} says ${m[1]}:${m[2]}, but the timeline says ${Math.floor(actual / 60)}:${String(actual % 60).padStart(2, '0')}`);
    }
  }

  // Action items: a table of at least three, each typed, owned by a role, and prioritized.
  const rows = section('Action items')
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const header = (rows.shift() ?? []).map((c) => c.toLowerCase());
  if (['action', 'type', 'owner', 'priority'].some((c) => !header.includes(c))) {
    problems.push('Action items needs a table with Action, Type, Owner and Priority columns');
  } else {
    const col = (row, name) => row[header.indexOf(name)] ?? '';
    if (rows.length < 3) problems.push(`Action items has ${rows.length} rows: at least three`);
    for (const row of rows) {
      const what = col(row, 'action').slice(0, 40);
      if (!['prevent', 'detect', 'mitigate'].includes(col(row, 'type').toLowerCase())) problems.push(`action "${what}": type must be prevent, detect or mitigate`);
      if (!col(row, 'owner') || /@/.test(col(row, 'owner'))) problems.push(`action "${what}": the owner is a role, not empty, not an email or a handle`);
      if (!/^P[0-3]$/.test(col(row, 'priority'))) problems.push(`action "${what}": priority must be P0 to P3`);
    }
    const types = new Set(rows.map((r) => col(r, 'type').toLowerCase()));
    if (!types.has('prevent')) problems.push('Action items needs at least one prevent item');
    if (!types.has('detect') && !types.has('mitigate')) problems.push('Action items needs at least one detect or mitigate item');
  }

  // Blameless: about systems and processes, never people.
  lines.forEach((line, i) => {
    for (const pattern of BLAME) if (pattern.test(line)) problems.push(`line ${i + 1} reads as blame ("${line.match(pattern)[0]}"): describe what the system allowed instead`);
    if (/(^|\s)@\w/.test(line)) problems.push(`line ${i + 1} names a person (@): use roles`);
  });
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node postmortems/check.mjs FILE.md');
    process.exit(2);
  }
  const problems = checkPostmortem(readFileSync(file, 'utf8'));
  if (problems.length) {
    for (const p of problems) console.log(`- ${p}`);
    process.exit(1);
  }
  console.log(`${file}: complete and blameless, ready for review`);
}
