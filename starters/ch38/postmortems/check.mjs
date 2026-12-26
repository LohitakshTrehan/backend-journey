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
const PLACEHOLDER = new RegExp(String.raw`(?<![A-Za-z0-9])<(?!https?:\/\/)(?!${TAG})(\.\.\.|[A-Za-z][^<>]*)>`, 'i');

// A fence opens a code block: a line that starts, after any indentation, with three or more ` or ~.
// With backticks, no other backtick may follow on the line: ```npm ci``` is code inside a sentence.
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/;
// Code inside a line: a run of backticks, up to the next run of the same length.
const INLINE_CODE = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g;
const COMMENT = /<!--[\s\S]*?-->/g;
// Removes what `pattern` matches, but keeps its line breaks, so line numbers stay right.
const blank = (text, pattern) => text.replace(pattern, (m) => m.replace(/[^\n]/g, ''));

// The text with its code left out: fenced blocks and inline code. A block ends at the next line that
// starts with at least as many of the character that opened it.
function withoutCode(text) {
  let fence = null;
  const kept = text.split('\n').map((line) => {
    const f = FENCE.exec(line);
    if (!fence) {
      fence = f?.[1] ?? null;
      return f ? '' : line;
    }
    if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    return '';
  });
  return blank(kept.join('\n'), INLINE_CODE);
}

// Is there something to read in `text`? Not when it's empty, or only TODO or TBD.
function hasText(text) {
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length > 1 || (words.length === 1 && !/^(todo|tbd)$/i.test(words[0]));
}

// Is it a day that exists, as YYYY-MM-DD? Date moves 2027-02-30 to March, so compare what it gives back.
function isDate(text) {
  const day = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

export function checkPostmortem(markdown) {
  const problems = [];
  const text = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, ''); // no byte order mark
  const lines = blank(text, COMMENT).split('\n'); // comments are for whoever writes it: they fill no section
  const prose = blank(withoutCode(text), COMMENT); // what a reader reads: only this can blame, or hold a placeholder
  // A placeholder is <...>, or starts with a letter, so "p50 < 10 ms and p99 > 10 ms" isn't one. It
  // may span lines. Code, <!-- comments -->, <https://...> links and the tags in TAG aren't
  // placeholders, nor is a < right after a letter or a digit, as in "p50<p99".
  if (PLACEHOLDER.test(prose)) problems.push('a <placeholder> from the template is still there');
  if (/\bTODO\b/.test(prose)) problems.push('a TODO is still there');

  // The headings outside code: ## or ###, spaces, and the title, which may end with #s of its own.
  const headings = [];
  prose.split('\n').forEach((line, i) => {
    const m = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?$/.exec(line);
    if (m) headings.push({ level: m[1].length, title: lines[i].slice(m[1].length).replace(/[ \t]+#+$/, '').trim(), line: i });
  });
  // The text of a section, up to the next heading of its level or higher; null when it's missing.
  const body = (level, title) => {
    const i = headings.findIndex((h) => h.level === level && h.title === title);
    if (i < 0) return null;
    const next = headings.slice(i + 1).find((h) => h.level <= level);
    return lines.slice(headings[i].line + 1, next?.line).join('\n').trim();
  };
  const section = (name) => body(2, name) ?? '';
  if (headings[0]?.level !== 1) problems.push('it starts with a # title: what users saw, not the cause');
  const found = headings.filter((h) => h.level === 2 && SECTIONS.includes(h.title)).map((h) => h.title);
  const missing = SECTIONS.filter((s) => !found.includes(s));
  if (missing.length) problems.push(`missing sections: ${missing.join(', ')}`);
  else if (found.join() !== SECTIONS.join()) problems.push(`sections out of order: ${found.join(', ')}`);
  for (const name of SECTIONS) {
    if (!found.includes(name)) continue; // reported as missing
    if (!hasText(section(name))) problems.push(`the ${name} section is empty`);
  }
  for (const sub of LESSONS) {
    const part = body(3, sub);
    if (part === null) problems.push(`Lessons learned needs a "### ${sub}" part`);
    else if (!hasText(part)) problems.push(`the "### ${sub}" part is empty`);
  }

  // The lines between the title and the first section.
  const front = lines.slice(0, headings.find((h) => h.level === 2)?.line);
  const field = (name) => front.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2).trim() ?? '';
  for (const name of ['Date', 'Status', 'Authors']) if (!hasText(field(name))) problems.push(`missing "${name}:" line`);
  if (!isDate(field('Date'))) problems.push('Date must be a real day, as YYYY-MM-DD');
  if (!/^(draft|reviewed|final)$/.test(field('Status'))) problems.push('Status must be draft, reviewed or final');

  // Impact: numbers, not adjectives.
  const impact = section('Impact');
  if (!/\d+(\.\d+)?\s?%/.test(impact)) problems.push('Impact needs the percentage of requests that failed');
  // Such as "90 seconds", "a 90-second outage", "12 mins", "1h30m" or "2 days". The SLO's own 30 days don't count.
  const lasted = /\d[\s-]?(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i;
  if (!lasted.test(impact.replace(/\b30[\s-]days?\b/gi, ''))) problems.push('Impact needs how long users were affected, such as 90 seconds or 1h30m');
  // A sentence ends at a full stop, at a blank line, or where the next list item starts.
  const sentences = impact.split(/(?<=[.!?])\s+|\n\s*\n|\n(?=\s*([-*+]|\d+\.)\s)/).filter(Boolean);
  if (!sentences.some((s) => /error budget/i.test(s) && /\d+(\.\d+)?\s?%/.test(s))) {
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
  // An outage may end before anyone notices it, so Detected can come anywhere after Start.
  if (MOMENTS.every((m) => m in at) && (at.Start > Math.min(at.Detected, at.Mitigated) || at.Mitigated > at.Resolved)) {
    problems.push('Start must come first, and Mitigated before Resolved');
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
    .filter((l) => l.startsWith('|'))
    .map((l) => l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim())) // \| is a bar inside a cell
    .filter((cells) => !cells.every((c) => /^:?-+:?$/.test(c))); // not the separator row, | --- | or | :--- |
  const header = (rows.shift() ?? []).map((c) => c.toLowerCase());
  if (['action', 'type', 'owner', 'priority'].some((c) => !header.includes(c))) {
    problems.push('Action items needs a table with Action, Type, Owner and Priority columns');
  } else {
    const col = (row, name) => row[header.indexOf(name)] ?? '';
    if (rows.length < 3) problems.push(`Action items has ${rows.length} rows: at least three`);
    for (const row of rows) {
      const what = col(row, 'action').slice(0, 40);
      if (!hasText(what)) problems.push(`action item ${rows.indexOf(row) + 1} says nothing: write what will change`);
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
  prose.split('\n').forEach((line, i) => {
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
