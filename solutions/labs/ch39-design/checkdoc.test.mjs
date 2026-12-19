// Chapter 39: tests for the design-doc checker, on the worked design and copies of it with one thing
// broken. Chapter 25's estimate checker is replaced by fakes, so these tests need nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sections, under, checkStructure, checkGoals, checkNumbers, checkAlternatives, checkEstimates, checkDoc, checkMilestone } from './checkdoc.mjs';

const design = readFileSync(new URL('./designs/shared-notes.md', import.meta.url), 'utf8');
const template = readFileSync(new URL('./template.md', import.meta.url), 'utf8');
const allOk = () => [{ name: 'servers', claimed: 10, computed: 10, ok: true }];
// The text with `from` replaced by `to`; `from` must be in it exactly once.
function edit(from, to, text = design) {
  assert.equal(text.split(from).length, 2, `the test's text to replace isn't in the design once: ${from.slice(0, 60)}`);
  return text.replace(from, to);
}
// The design without the section that starts at `heading`, up to the next heading at its level or higher.
function drop(heading, text = design) {
  const level = heading.match(/^#+/)[0].length;
  const start = text.indexOf(`\n${heading}\n`) + 1;
  assert.ok(start > 0, `no ${heading}`);
  const rest = text.slice(start + heading.length);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return text.slice(0, start) + (next < 0 ? '' : rest.slice(next + 1));
}
const has = (problems, pattern, what) => assert.ok(problems.some((p) => pattern.test(p)), `${what}: expected a problem matching ${pattern}, got ${JSON.stringify(problems)}`);
const nonGoals = (body) => design.replace(/### Non-goals\n\n[\s\S]*?\n\n## Requirements/, `### Non-goals\n\n${body}\n\n## Requirements`);

// --- Step 1: sections and structure ------------------------------------------------------------------

test('sections splits a document at its headings, and skips code', () => {
  const doc = '# Title\nintro\n\n## One\nfirst\n\n```bash\n# not a heading\n```\n### One a\n  nested  \n## Two\n';
  assert.deepEqual(sections(doc), [
    { level: 1, title: 'Title', body: 'intro' },
    { level: 2, title: 'One', body: 'first\n\n```bash\n# not a heading\n```' },
    { level: 3, title: 'One a', body: 'nested' },
    { level: 2, title: 'Two', body: '' },
  ]);
  assert.deepEqual(sections('before any heading\n#not a heading either\n'), [], 'text before the first heading, and # without a space, are not sections');
  assert.deepEqual(sections('# T\n####### seven\n'), [{ level: 1, title: 'T', body: '####### seven' }], 'seven # is not a heading');
  assert.deepEqual(sections('# T  \t\n## Two \n'), [{ level: 1, title: 'T', body: '' }, { level: 2, title: 'Two', body: '' }], 'titles are trimmed');
  assert.equal(sections('# T\n\n1. Run:\n\n   ```bash\n   # migrate\n   ```\n').length, 1, 'a fenced block inside a list item');
  assert.equal(sections('# T\n\n~~~sql\n# take the lock\n~~~\n').length, 1, 'a ~~~ fence');
  assert.equal(sections('# T\n\n````md\n```\n# still code\n````\n').length, 1, 'a ``` line inside a ```` block');
  assert.equal(sections('# T\n\n~~~md\n```\n# still code\n~~~\n').length, 1, 'a ``` line inside a ~~~ block: a fence ends only with the character it began with');
  assert.equal(sections('# T\n\n```\ncode\n````\n## Two\n').length, 2, 'a closing fence can be longer than the opening one');
  assert.deepEqual(sections('# T\r\nline one\r\nline two\r\n## Two\r\n'), [{ level: 1, title: 'T', body: 'line one\nline two' }, { level: 2, title: 'Two', body: '' }], '\\r\\n line ends');
  assert.equal(sections('# T\n\n    # an indented code line\n').length, 1, 'an indented # is not a heading');
  const list = sections(design);
  assert.equal(list.filter((s) => s.level === 2).length, 9, 'the worked design has 9 sections');
  assert.deepEqual(under(list, 'Alternatives considered').map((s) => s.title).slice(0, 2), ['Operational transformation on a central server', 'Last write wins, with a lock per note']);
});

test('the worked design has the structure a review needs', () => {
  assert.deepEqual(checkStructure(design), []);
});

test('a missing, misplaced or empty section is reported, each once', () => {
  assert.deepEqual(checkStructure(drop('## Rollout')), ['missing sections: Rollout']);
  assert.deepEqual(checkStructure(edit('## Rollout\n', '## Launch\n')), ['missing sections: Rollout'], 'a missing section is not also out of order');
  has(checkStructure(edit('## Rollout\n', '## Launch\n').replace('## Estimates\n', '## Numbers\n')), /missing sections: Estimates, Rollout/, 'two missing');
  has(checkStructure(edit('## Rollout\n', '### Rollout\n')), /missing sections: Rollout/, 'Rollout demoted to ###');
  const moved = edit('## Open questions', '## Open questions (moved)').replace('## Context and scope', '## Open questions\n\n- Which?\n\n## Context and scope');
  assert.deepEqual(checkStructure(moved), [`sections out of order: Open questions, ${['Context and scope', 'Goals and non-goals', 'Requirements', 'Estimates', 'Design', 'Alternatives considered', 'Cross-cutting concerns', 'Rollout'].join(', ')}`]);
  has(checkStructure(edit('## Open questions\n', '## Design\n\nMore.\n\n## Open questions\n')), /sections out of order/, 'a section repeated after the others');
  const questions = design.slice(design.indexOf('## Open questions\n') + '## Open questions\n'.length);
  assert.deepEqual(checkStructure(edit(questions, '\n')), ['the Open questions section is empty']);
  has(checkStructure(edit('## Rollout\n\n1. Build', '## Rollout\n\n### Steps\n\n### Rollback\n\n## Later\n\n1. Build')), /the Rollout section is empty/, 'only empty subsections');
});

test('a placeholder or a TODO left from the template is reported', () => {
  has(checkStructure(edit('Author: notes app owner', 'Author: <your role>')), /placeholder/, 'a <placeholder>');
  const placeholders = template.replace(/```[\s\S]*?```/g, '').match(/<[^<>]+>/g);
  assert.ok(placeholders.length >= 20, 'the template has its placeholders');
  for (const p of placeholders) has(checkStructure(edit('## Rollout\n', `## Rollout\n\n${p}\n`)), /placeholder/, `the template's ${p.slice(0, 40)}`);
  has(checkStructure(edit('## Rollout\n', '## Rollout\n\n<what you will do,\nover two lines>\n')), /placeholder/, 'a placeholder over two lines');
  for (const p of ['<summary of the impact>', '<sub-cause>', '<details here>', '<br the line>']) {
    has(checkStructure(edit('## Rollout\n', `## Rollout\n\n${p}\n`)), /placeholder/, `${p} starts like an HTML tag, but it's a placeholder`);
  }
  has(checkStructure(edit('## Rollout\n', '## Rollout\n\nTODO: write this\n')), /TODO/, 'a TODO');
  has(checkStructure(edit('## Rollout\n', '## Rollout\n\nThe percentages are TODO.\n')), /TODO/, 'a TODO mid-line');
  assert.deepEqual(checkStructure(edit('## Rollout\n', '## Rollout\n\nIt uses `Map<string, number>` in code.\n')), [], '< > inside inline code is fine');
  assert.deepEqual(checkStructure(edit('## Rollout\n', '## Rollout\n\n```ts\nconst seen = new Map<string, number>(); // TODO later\n```\n')), [], '< > and TODO in a fenced block are fine');
  assert.deepEqual(checkStructure(edit('## Rollout\n', '## Rollout\n\nSee <https://example.com/plan>.\n<!-- reviewers: read the flows first -->\n')), [], 'a link in <> and a comment are fine');
  for (const [what, text] of [
    ['a comparison, then an arrow', 'A token lives < 60 s.\n\nclient -> owner -> Postgres'],
    ['a two-way arrow', 'The client <-> owner socket carries edits.'],
    ['a comparison, then a quote', 'Batches are < 64 KB.\n\n> Decision: approved with changes.'],
    ['a comparison with no space', 'Alert when p99 <250 ms fails, or errors >1% of requests.'],
    ['a toggle', '<details><summary>Earlier options</summary>\n\nNone.\n\n</details>'],
    ['tags with attributes', '<details open><summary>The chart</summary>\n\n<img src="burn.png" alt="burn rate"><br/>\n\n</details>'],
  ]) {
    assert.deepEqual(checkStructure(edit('## Rollout\n', `## Rollout\n\n${text}\n`)), [], `${what} is not a placeholder`);
  }
  assert.deepEqual(checkStructure(edit('## Rollout\n', '## Rollout\n\nAdd it to a todo list.\n')), [], 'todo in lowercase is a word, not a TODO');
});

test('the title comes first, with its Status, Author and Reviewers lines', () => {
  has(checkStructure(edit('# Design: shared notes, edited together\n', '')), /# title/, 'no title');
  has(checkStructure(edit('# Design: shared notes, edited together\n', '## Summary\n\nx\n\n# Design: shared notes, edited together\n')), /# title/, 'title not first');
  has(checkStructure(edit('Reviewers: security engineer, site reliability engineer, product manager\n', '')), /missing "Reviewers:"/, 'no reviewers');
  has(checkStructure(edit('Reviewers: security engineer, site reliability engineer, product manager\n', '').replace('## Open questions\n', '## Open questions\n\nReviewers: security engineer\n')), /missing "Reviewers:"/, 'Reviewers after the first section');
  has(checkStructure(edit('Status: draft, a worked example for Chapter 39', 'Status:')), /missing "Status:"/, 'an empty Status');
  has(checkStructure(edit('# Design: shared notes, edited together\n\nStatus: draft, a worked example for Chapter 39\n', 'Status: draft, a worked example for Chapter 39\n\n# Design: shared notes, edited together\n')), /missing "Status:"/, 'Status above the title');
  assert.doesNotThrow(() => checkStructure(''), 'an empty file');
  has(checkStructure(''), /# title/, 'an empty file has no title');
});

// --- Step 2: goals and numbers -----------------------------------------------------------------------

test('goals and non-goals each need two bullets', () => {
  assert.deepEqual(checkGoals(design), []);
  assert.deepEqual(checkGoals(drop('### Non-goals')), ['Goals and non-goals needs a "### Non-goals" part']);
  assert.deepEqual(checkGoals(nonGoals('- Public links.')), ['Non-goals needs at least two bullets, not 1']);
  assert.deepEqual(checkGoals(nonGoals('* Public links.\n* Rich text.')), [], '* bullets count');
  assert.deepEqual(checkGoals(nonGoals('No public links in this version,\nand no rich text.')), ['Non-goals needs at least two bullets, not 0'], 'two lines of prose');
  assert.deepEqual(checkGoals(nonGoals('-\n-')), ['Non-goals needs at least two bullets, not 0'], 'bare dashes');
  assert.deepEqual(checkGoals(nonGoals('1. Public links.\n2. Rich text.')), ['Non-goals needs at least two bullets, not 0'], 'numbered items are not bullets');
  const elsewhere = design.replace(/### Non-goals\n[\s\S]*?\n(?=## Requirements)/, '').replace('### Overview\n', '### Non-goals\n\n- a\n- b\n\n### Overview\n');
  assert.deepEqual(checkGoals(elsewhere), ['Goals and non-goals needs a "### Non-goals" part'], 'Non-goals under Design');
});

const LATENCY = 'within 1 s at p50 and 2 s at p99, on the same continent';
const AVAILABILITY = "- Availability: 99.9% of edits acknowledged over 30 days: Chapter 38's availability SLO, with each edit counted as a request.";
const SCALE = '- Scale: 1 million daily users of shared notes, each sending about 300 edit batches a day, and at most 50 editors on one note.';
test('requirements need a latency, an availability and a scale, as numbers', () => {
  assert.deepEqual(checkNumbers(design), []);
  assert.deepEqual(checkNumbers(edit(LATENCY, 'quickly')), ['Requirements needs a latency at a percentile, such as "p99 under 1 s"']);
  has(checkNumbers(edit(LATENCY, 'quickly at p99')), /latency/, 'a percentile with no time');
  has(checkNumbers(edit(LATENCY, 'within 250 ms')), /latency/, 'a time with no percentile');
  has(checkNumbers(edit(LATENCY, 'at p99 for 50 editors')), /latency/, 'a percentile and a number that is not a time');
  has(checkNumbers(edit(LATENCY, 'at p99').replace('- Durability:', '- Durability, within 2 s:')), /latency/, 'the percentile and the time on different lines');
  assert.deepEqual(checkNumbers(edit(LATENCY, 'within 2 seconds at the 99th percentile')), [], 'the 99th percentile, in seconds');
  has(checkNumbers(edit(LATENCY, 'within 2 minutes at p99')), /latency/, 'a time in minutes: the spec names ms, s and seconds');
  assert.deepEqual(checkNumbers(edit(AVAILABILITY, '- Availability: highly available.')), ['Requirements needs an availability, such as 99.9%']);
  has(checkNumbers(edit(AVAILABILITY, '- Availability: 99% of edits.')), /availability/, '99% has no decimal point');
  has(checkNumbers(edit(AVAILABILITY, '- Growth: 2.5% a month.')), /availability/, '2.5% is not an availability');
  assert.deepEqual(checkNumbers(edit(SCALE, '- Scale: lots of people.')), ['Requirements needs a scale: users, or requests or operations a second']);
  for (const scale of ['- Scale: 1M daily users.', '- Scale: 10,400 QPS at the peak.', '- Scale: 3,500 edit batches a second.', '- Scale: 1 billion daily users.']) {
    assert.deepEqual(checkNumbers(edit(SCALE, scale)), [], scale);
  }
  const contextOnly = edit(SCALE, '- Scale: lots of people.').replace('The notes app lets one person keep notes', 'The notes app has 10 million users and lets one person keep notes');
  has(checkNumbers(contextOnly), /scale/, 'a scale only in Context');
  has(checkNumbers(edit(SCALE, '- Scale: 5 teams and their many users.')), /scale/, 'more than two words between the number and what it counts');
  has(checkNumbers(edit(SCALE, '- Scale: 1 user.')), /scale/, 'what it counts is plural: one user is not a scale');
  assert.deepEqual(checkNumbers(edit('### Functional\n\n', '').replace('### Non-functional\n\n', '')), [], 'numbers in the Requirements body itself');
});

test('cross-cutting concerns need each part, and an SLO', () => {
  assert.deepEqual(checkNumbers(drop('### Security and privacy')), ['Cross-cutting concerns needs a "### Security and privacy" part']);
  assert.deepEqual(checkNumbers(design.replace(/### Cost\n\n[\s\S]*?\n\n## Rollout/, '### Cost\n\n## Rollout')), ['the "### Cost" part of Cross-cutting concerns is empty']);
  has(checkNumbers(design.replace('### Cost\n', '### Costs\n').replace('### Overview\n', '### Cost\n\nCheap.\n\n### Overview\n')), /### Cost/, 'Cost under Design');
  has(checkNumbers(edit('### Cost\n', '#### Cost\n')), /### Cost/, 'a #### Cost, under Observability, is not a ### part');
  const noSlo = edit("- The SLO is the notes app's: 99.9% of edits acknowledged over 30 days, alerted on burn rate as in Chapter 38.", "- The SLO is the notes app's, over 30 days.");
  assert.deepEqual(checkNumbers(noSlo), ['Reliability needs its SLO as a percentage']);
  has(checkNumbers(noSlo.replace('- Metrics: edits a second', '- Metrics: 99.9% of edits, edits a second')), /Reliability needs its SLO/, 'the percentage in Observability');
  has(checkNumbers(edit("- The SLO is the notes app's: 99.9% of edits", "- The SLO is the notes app's: %, of edits")), /Reliability needs its SLO/, 'a % with no number');
  assert.doesNotThrow(() => checkNumbers(design.replace(/### Reliability\n[\s\S]*?(?=### Observability)/, '')), 'no Reliability part');
  has(checkNumbers(design.replace(/### Reliability\n[\s\S]*?(?=### Observability)/, '')), /### Reliability/, 'no Reliability part');
});

// --- Step 3: alternatives -------------------------------------------------------------------------------

test('each alternative needs pros, cons and why not, as bullets with text', () => {
  assert.deepEqual(checkAlternatives(design), []);
  assert.deepEqual(checkAlternatives(edit('- Cons: edits acknowledged since the last write', '- Downsides: edits acknowledged since the last write')), ['alternative "Snapshots only, without an edit log" needs a "- Cons: ..." bullet']);
  assert.deepEqual(checkAlternatives(edit('- Why not: concurrent editing is the feature users asked for.', '- Why not:')), ['alternative "Last write wins, with a lock per note" needs a "- Why not: ..." bullet']);
  assert.deepEqual(checkAlternatives(edit('- Pros: simple; no merging at all; the existing note model is unchanged.', '- Pros:')), ['alternative "Last write wins, with a lock per note" needs a "- Pros: ..." bullet'], 'an empty Pros before a Cons');
  assert.deepEqual(checkAlternatives(edit('- Why not: concurrent editing is the feature users asked for.', 'Why not: concurrent editing is the feature users asked for.')), ['alternative "Last write wins, with a lock per note" needs a "- Why not: ..." bullet'], 'a paragraph, not a bullet');
  assert.deepEqual(checkAlternatives(edit('- Pros: simple; no merging at all;', '* Pros: simple; no merging at all;')), [], '* bullets');
  assert.deepEqual(checkAlternatives(edit('loses.\n- Why not:', 'loses. - Why not:')), ['alternative "Last write wins, with a lock per note" needs a "- Why not: ..." bullet'], 'a Why not run into the Cons line');
});

test('one alternative is not a comparison, and #### is not an alternative', () => {
  let one = design;
  for (const h of ['### Last write wins, with a lock per note', '### Fan-out through Redis from any copy, with no owner per note', '### Snapshots only, without an edit log']) one = drop(h, one);
  assert.deepEqual(checkAlternatives(one), ['Alternatives considered needs at least two ### alternatives, not 1']);
  const variant = one.replace('one order for storage.\n', 'one order for storage.\n\n#### A variant\n\n- Pros: x\n- Cons: y\n- Why not: z\n');
  assert.deepEqual(checkAlternatives(variant), ['Alternatives considered needs at least two ### alternatives, not 1']);
});

// --- Step 4: estimates ----------------------------------------------------------------------------------

test("the estimates are checked by Chapter 25's checker", () => {
  let given;
  assert.deepEqual(checkEstimates(design, (markdown) => ((given = markdown), allOk())), []);
  const section = sections(design).find((s) => s.title === 'Estimates');
  assert.ok(given.startsWith('## Estimates') && given.includes(section.body) && !given.includes('## Design'), "Chapter 25's check gets the Estimates section, not the whole doc");
  const wrong = () => [{ name: 'servers', claimed: 4, computed: 10, ok: false }, { name: 'cacheBytes', claimed: '120 GB', computed: 1.2e11, ok: true }];
  assert.deepEqual(checkEstimates(design, wrong), ['estimate servers: you wrote 4, the model says 10']);
  const unknown = () => [{ name: 'shards', claimed: 8, computed: null, ok: false, problem: 'no such estimate: shards' }];
  assert.deepEqual(checkEstimates(design, unknown), ['estimate shards: no such estimate: shards']);
  assert.deepEqual(checkEstimates(design, () => []), ["Estimates needs at least one claim for Chapter 25's checker to recompute"]);
  const broken = () => { throw new Error('TODO: check'); };
  assert.deepEqual(checkEstimates(design, broken), ["the estimates couldn't be checked: TODO: check"]);
  let called = false;
  const noJson = edit('```json\n', '```text\n');
  assert.deepEqual(checkEstimates(noJson, () => ((called = true), allOk())), ["Estimates needs a ```json block of inputs and claims, for Chapter 25's checker"]);
  assert.equal(called, false, "without a json block, Chapter 25's check isn't called");
  has(checkEstimates(noJson.replace('### API\n', '### API\n\n```json\n{"type": "ack"}\n```\n'), allOk), /Estimates needs a ```json block/, 'json only under Design');
  has(checkEstimates(edit('```json\n', '```jsonc\n'), allOk), /Estimates needs a ```json block/, 'a jsonc block');
  has(checkEstimates(edit('## Estimates\n', '## Numbers\n').replace('### Overview\n', '### Estimates\n\n```json\n{}\n```\n\n### Overview\n'), allOk), /Estimates needs a ```json block/, 'a ### Estimates');
});

test('the worked design passes every check', () => {
  assert.deepEqual(checkDoc(design, { check: allOk }), []);
  assert.deepEqual(checkDoc(design.replace(/\n/g, '\r\n'), { check: allOk }), [], '\\r\\n line ends');
  const problems = checkDoc(drop('## Alternatives considered'), { check: allOk });
  has(problems, /missing sections: Alternatives considered/, 'structure');
  has(problems, /at least two ### alternatives, not 0/, 'alternatives');
});

// --- Step 5: the milestone ------------------------------------------------------------------------------

const header = '| Date | Drill | Minutes | Reference | Score | Missed |\n| --- | --- | --- | --- | --- | --- |\n';
const row = (n, over = {}) => {
  const r = { date: `2027-11-${String(n).padStart(2, '0')}`, drill: `Drill ${n}`, minutes: '45', reference: `[Ref ${n}](https://example.com/${n})`, score: '3.1', missed: 'the hot keys', ...over };
  return `| ${r.date} | ${r.drill} | ${r.minutes} | ${r.reference} | ${r.score} | ${r.missed} |\n`;
};
const table = (rows, head = header) => `# Milestone\n\n${head}${rows.join('')}`;
const nine = Array.from({ length: 9 }, (_, i) => row(i + 1));

test('ten different designs, each complete, meet the milestone', () => {
  assert.deepEqual(checkMilestone(table([...nine, row(10)])), { designs: 10, problems: [] });
  assert.deepEqual(checkMilestone(table(nine)), { designs: 9, problems: ["9 of the milestone's 10 designs"] });
  assert.deepEqual(checkMilestone(table([row(1)], header.replace('| --- | --- | --- |', '|:---|:---:|---:|'))), { designs: 1, problems: ["1 of the milestone's 10 designs"] }, 'a separator row with colons is not a design');
  const reordered = `# Milestone\n\n| Drill | Date | Score | Minutes | Missed | Reference |\n| --- | --- | --- | --- | --- | --- |\n${Array.from({ length: 10 }, (_, i) => `| Drill ${i} | 2027-11-0${(i % 9) + 1} | 2.5 | 40 | sharding | [r](https://example.com) |\n`).join('')}`;
  assert.deepEqual(checkMilestone(reordered).problems, [], 'columns are found by name, in any order');
  assert.equal(checkMilestone(table([...nine, row(10, { score: '9' })])).designs, 10, 'designs counts the rows, valid or not');
  const averages = '| Dimension | Average |\n| --- | --- |\n| Data model | 2.5 |\n';
  assert.deepEqual(checkMilestone(`${table([...nine, row(10)])}\n## Scores by dimension\n\n${averages}`), { designs: 10, problems: [] }, 'another table after it is not part of the milestone');
  assert.deepEqual(checkMilestone(`# Milestone\n\n${averages}\n${header}${[...nine, row(10)].join('')}`), { designs: 10, problems: [] }, 'the table is found by its columns, wherever it is');
});

test('a row without a reference, a fair score or a fair time is reported', () => {
  const bad = [...nine.slice(0, 5), row(6, { reference: 'the AlgoMaster one' }), row(7, { score: '5' }), row(8, { minutes: '240' }), row(9, { drill: 'Drill 1' }), row(10, { missed: '', date: 'last week' })];
  const { problems } = checkMilestone(table(bad));
  has(problems, /Drill 6: the reference must be a link/, 'no link');
  has(problems, /Drill 7: the score must be the rubric's, from 1 to 4/, 'score 5');
  has(problems, /Drill 8: minutes must be a whole number from 1 to 90/, 'four hours');
  has(problems, /Drill 1: the same drill twice/, 'a repeat');
  has(problems, /Drill 10: say what the reference had that you missed/, 'nothing missed');
  has(problems, /Drill 10: the date must be YYYY-MM-DD/, 'a vague date');
  for (const score of ['0', '4.5', '', '-1']) has(checkMilestone(table([...nine, row(10, { score })])).problems, /Drill 10: the score/, `score ${JSON.stringify(score)}`);
  for (const minutes of ['0', '1.5', '120', '']) has(checkMilestone(table([...nine, row(10, { minutes })])).problems, /Drill 10: minutes/, `minutes ${JSON.stringify(minutes)}`);
  has(checkMilestone(table([...nine, row(10, { drill: 'drill 1' })])).problems, /the same drill twice/, 'the same drill in another case');
  has(checkMilestone(table([...nine, row(10, { date: '2027-1-5' })])).problems, /Drill 10: the date/, 'a short date');
  for (const date of ['2027-13-45', '2027-02-30']) has(checkMilestone(table([...nine, row(10, { date })])).problems, /Drill 10: the date/, `no such day as ${date}`);
  has(checkMilestone(table([...nine, row(10, { reference: '[Ref]()' })])).problems, /Drill 10: the reference/, 'an empty link');
  has(checkMilestone(table([...nine, row(10, { reference: '[](https://example.com/10)' })])).problems, /Drill 10: the reference/, 'a link with no text');
});

test('a milestone file without the table is reported, not an error', () => {
  assert.deepEqual(checkMilestone('# nothing yet\n'), { designs: 0, problems: ['the table needs the columns date, drill, minutes, reference, score, missed'] });
  has(checkMilestone(table([...nine, row(10)]).replace(' Missed |', ' Notes |')).problems, /columns/, 'no Missed column');
});
