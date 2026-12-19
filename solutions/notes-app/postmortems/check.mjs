// Chapter 38: checks that a postmortem is complete and blameless, before anyone reviews it.
//   node postmortems/check.mjs postmortems/2027-11-14-postgres-down.md
// It prints each problem it finds and exits 1, or says the postmortem is ready for review.
import { readFileSync, realpathSync } from 'node:fs';

const SECTIONS = ['Summary', 'Impact', 'Timeline', 'Root causes', 'Trigger', 'Detection', 'Resolution', 'Action items', 'Lessons learned'];
const LESSONS = ['What went well', 'What went wrong', 'Where we got lucky'];
const MOMENTS = ['Start', 'Detected', 'Mitigated', 'Resolved'];
// Words that look for someone to blame instead of a cause to fix. A list of words can't judge every
// sentence: it catches the usual ones, and the review catches the rest. "Should have" is on it even
// for a system ("the alert should have said why"): say what it did and what it will do instead.
// An apostrophe may be straight or curly (’), as editors with smart quotes type it.
const BLAME = [
  /\bshould have\b/i, /\bshould['’]ve\b/i, /\bhuman error\b/i, /\bcareless/i, /\bblame(?!less)/i, /\bforgot\b/i,
  /\b(failed to|didn['’]t|did not) notice\b/i, /\bstupid\b/i, /\bnegligen/i, /\b(made|making) a mistake\b/i,
  /\b(his|her|their|my|your|\w+['’]s) (fault|mistake)\b/i, /\b(at )?fault of\b/i, /\bat fault\b/i,
];
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
// HTML a postmortem may hold: one of these tags, alone or with attributes written name="value" (and
// details' open), then > or />. So <details>, <br/> and <img src="burn.png"> are tags, while
// <bring the logs> and <summary of the impact> are placeholders.
const TAG = String.raw`(details|summary|br|kbd|sub|sup|img)(\s+(open|[\w-]+=("[^"]*"|'[^']*')))*\s*\/?>`;
const PLACEHOLDER = new RegExp(String.raw`<(?!https?:\/\/)(?!${TAG})(\.\.\.|[A-Za-z][^<>]*)>`, 'i');

// The lines outside fenced code blocks. A fence is a line that starts, after any indentation, with
// three or more ` or ~; its block ends at the next line that starts with at least as many of the same.
function outsideCode(lines) {
  const kept = [];
  let fence = null;
  for (const line of lines) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f && !fence) fence = f[1];
    else if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    else if (!fence) kept.push(line);
  }
  return kept;
}

export function checkPostmortem(text) {
  const problems = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd());
  // A placeholder is <...>, or starts with a letter, so "p50 < 10 ms and p99 > 10 ms" isn't one. It
  // may span lines. Code (fenced blocks and inline code), <!-- comments -->, <https://...> links and
  // the tags in TAG aren't placeholders.
  const prose = outsideCode(lines).join('\n').replace(/`[^`\n]*`/g, '').replace(/<!--[\s\S]*?-->/g, '');
  if (PLACEHOLDER.test(prose)) problems.push('a <placeholder> from the template is still there');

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
  for (const sub of LESSONS) {
    const i = lines.indexOf(`### ${sub}`);
    if (i < 0) problems.push(`Lessons learned needs a "### ${sub}" part`);
    else {
      const end = lines.findIndex((l, j) => j > i && /^##/.test(l));
      if (!lines.slice(i + 1, end < 0 ? undefined : end).join('').trim()) problems.push(`the "### ${sub}" part is empty`);
    }
  }

  const text2 = lines.join('\n');
  for (const field of ['Date', 'Status', 'Authors']) if (!new RegExp(`^${field}: \\S`, 'm').test(text2)) problems.push(`missing "${field}:" line`);
  if (!/^Date: \d{4}-\d{2}-\d{2}$/m.test(text2)) problems.push('Date must be YYYY-MM-DD');
  if (!/^Status: (draft|reviewed|final)$/m.test(text2)) problems.push('Status must be draft, reviewed or final');

  // Impact: numbers, not adjectives.
  const impact = section('Impact');
  if (!/\d+(\.\d+)?\s?%/.test(impact)) problems.push('Impact needs the percentage of requests that failed');
  if (!/\d+(\.\d+)?\s?(hours?|h\b|minutes?|min\b|seconds?|s\b)/.test(impact)) problems.push('Impact needs how long users were affected');
  if (!impact.split(/(?<=[.!?])\s+/).some((s) => /error budget/i.test(s) && /\d+(\.\d+)?\s?%/.test(s))) {
    problems.push('Impact needs how much of the error budget was spent, as a percentage in the same sentence');
  }

  // Timeline: times in order, with the four moments marked. A time earlier than the one before it
  // by more than 12 hours is the next day: an incident can run past midnight.
  const entries = [];
  let day = 0;
  for (const line of section('Timeline').split('\n')) {
    const m = line.match(/^- (\d{2}):(\d{2}):(\d{2}) (.*)$/);
    if (!m) continue;
    const [, h, min, sec, rest] = m;
    if (+h > 23 || +min > 59 || +sec > 59) {
      problems.push(`Timeline has an impossible time, ${h}:${min}:${sec}`);
      continue;
    }
    let t = day + +h * 3600 + +min * 60 + +sec;
    const prev = entries.at(-1)?.t;
    if (prev !== undefined && prev - t > 12 * 3600) {
      day += 24 * 3600;
      t += 24 * 3600;
    }
    if (prev !== undefined && t < prev) problems.push(`Timeline is out of order at "${rest}"`);
    entries.push({ t, rest });
  }
  if (entries.length < 4) problems.push('Timeline needs at least four "- HH:MM:SS ..." entries');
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
    const m = section(sectionName).match(new RegExp(`^${name}: (\\d+):([0-5]\\d)$`, 'm'));
    if (!m) problems.push(`${sectionName} needs a "${name}: M:SS" line, with seconds from 00 to 59`);
    else if ('Start' in at && moment in at) {
      const stated = +m[1] * 60 + +m[2];
      const actual = at[moment] - at.Start;
      if (Math.abs(stated - actual) > 5) problems.push(`${name} says ${m[1]}:${m[2]}, but the timeline says ${Math.floor(actual / 60)}:${String(actual % 60).padStart(2, '0')}`);
    }
  }

  // Action items: a table of at least three, each typed, owned by a role, and prioritized.
  const rows = section('Action items')
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|\s*:?-/.test(l)) // not the separator row, | --- | or | :--- |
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
      const owner = col(row, 'owner');
      if (!owner || /@/.test(owner) || /^(tbd|todo|n\/a|none|\?+|-+)$/i.test(owner)) problems.push(`action "${what}": the owner is a role, not empty or TBD, not an email or a handle`);
      if (!/^P[0-3]$/.test(col(row, 'priority'))) problems.push(`action "${what}": priority must be P0 to P3`);
    }
    const types = new Set(rows.map((r) => col(r, 'type').toLowerCase()));
    if (!types.has('prevent')) problems.push('Action items needs at least one prevent item');
    if (!types.has('detect') && !types.has('mitigate')) problems.push('Action items needs at least one detect or mitigate item');
  }

  // Blameless: about systems and processes, never people.
  lines.forEach((line, i) => {
    for (const pattern of BLAME) if (pattern.test(line)) problems.push(`line ${i + 1} reads as blame ("${line.match(pattern)[0]}"): describe what the system allowed instead`);
    if (EMAIL.test(line)) problems.push(`line ${i + 1} names a person (an email address): use roles`);
    else if (/(^|\s)@\w/.test(line)) problems.push(`line ${i + 1} names a person (@): use roles`);
  });
  return problems;
}

// Run as a command, also from a folder whose path has a space or goes through a symbolic link.
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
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
