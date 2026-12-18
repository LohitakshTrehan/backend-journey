// Chapter 39: tests for the design-doc checker, on the worked design and copies of it with one thing
// broken. Chapter 25's estimate checker is replaced by fakes, so these tests need nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sections, under, checkStructure, checkGoals, checkNumbers, checkAlternatives, checkEstimates, checkDoc, checkMilestone } from './checkdoc.mjs';

const design = readFileSync(new URL('./designs/shared-notes.md', import.meta.url), 'utf8');
const allOk = () => [{ name: 'servers', claimed: 10, computed: 10, ok: true }];
// The design with `from` replaced by `to`; `from` must be in it exactly once.
function edit(from, to) {
  assert.equal(design.split(from).length, 2, `the test's text to replace isn't in the design once: ${from.slice(0, 60)}`);
  return design.replace(from, to);
}
// The design without the section that starts at `heading`, up to the next heading at its level.
function drop(heading) {
  const level = heading.match(/^#+/)[0].length;
  const start = design.indexOf(`\n${heading}\n`) + 1;
  assert.ok(start > 0, `no ${heading}`);
  const rest = design.slice(start + heading.length);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return design.slice(0, start) + (next < 0 ? '' : rest.slice(next + 1));
}
const has = (problems, pattern, what) => assert.ok(problems.some((p) => pattern.test(p)), `${what}: expected a problem matching ${pattern}, got ${JSON.stringify(problems)}`);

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
  const list = sections(design);
  assert.equal(list.filter((s) => s.level === 2).length, 9, 'the worked design has 9 sections');
  assert.deepEqual(under(list, 'Alternatives considered').map((s) => s.title).slice(0, 2), ['Operational transformation on a central server', 'Last write wins, with a lock per note']);
});

test('the worked design has the structure a review needs', () => {
  assert.deepEqual(checkStructure(design), []);
});

test('a missing, misplaced or empty section is reported', () => {
  has(checkStructure(drop('## Rollout')), /missing sections: Rollout/, 'Rollout dropped');
  const moved = edit('## Open questions', '## Open questions (moved)').replace('## Context and scope', '## Open questions\n\n- Which?\n\n## Context and scope');
  has(checkStructure(moved), /out of order/, 'Open questions first');
  const empty = edit("- Which CRDT library: build on Yjs's format, or write a simpler one for plain text?\n- Should viewers see edits live, or only snapshots? Live costs a socket per viewer.\n- What happens to a shared note when its owner deletes their account: does it go to the next editor?\n", '');
  has(checkStructure(empty), /the Open questions section is empty/, 'Open questions emptied');
  has(checkStructure(edit('Reviewers: security engineer, site reliability engineer, product manager\n', '')), /missing "Reviewers:"/, 'no reviewers');
});

test('a placeholder or a TODO left from the template is reported', () => {
  has(checkStructure(edit('Author: notes app owner', 'Author: <your role>')), /placeholder/, 'a <placeholder>');
  has(checkStructure(edit('## Rollout\n', '## Rollout\n\nTODO: write this\n')), /TODO/, 'a TODO');
  assert.deepEqual(checkStructure(edit('## Rollout\n', '## Rollout\n\nIt uses `Map<string, number>` in code.\n')), [], '< > inside code is fine');
});

// --- Step 2: goals and numbers -----------------------------------------------------------------------

test('goals and non-goals each need two bullets', () => {
  assert.deepEqual(checkGoals(design), []);
  has(checkGoals(drop('### Non-goals')), /Non-goals/, 'Non-goals dropped');
  const one = edit('- Public links, or editors who aren\'t signed in.\n- Rich text: notes stay plain text with tags.\n- Other people\'s cursors and selections on screen. A fast follow, once the edit path is proven.\n', '');
  has(checkGoals(one), /Non-goals needs at least two bullets, not 1/, 'one non-goal');
});

test('requirements and concerns need numbers, not adjectives', () => {
  assert.deepEqual(checkNumbers(design), []);
  has(checkNumbers(edit('within 250 ms at p50 and 1 s at p99, on the same continent', 'quickly')), /latency/, 'no latency');
  has(checkNumbers(edit('- Availability: 99.9% of edits acknowledged over 30 days, the notes app\'s SLO from Chapter 38.', '- Availability: highly available.')), /availability/, 'no availability');
  has(checkNumbers(edit('- Scale: 1 million daily users of shared notes, each sending about 300 edit batches a day, and at most 50 editors on one note.', '- Scale: lots of people.')), /scale/, 'no scale');
  has(checkNumbers(drop('### Security and privacy')), /Security and privacy/, 'Security dropped');
  has(checkNumbers(edit("- The SLO is the notes app's: 99.9% of edits acknowledged over 30 days, alerted on burn rate as in Chapter 38.", "- The SLO is the notes app's.")), /Reliability needs its SLO/, 'no SLO number');
});

// --- Step 3: alternatives -------------------------------------------------------------------------------

test('each alternative needs pros, cons and why not', () => {
  assert.deepEqual(checkAlternatives(design), []);
  has(checkAlternatives(edit('- Cons: edits acknowledged since the last write', '- Downsides: edits acknowledged since the last write')), /"Snapshots only, without an edit log" needs a "- Cons: \.\.\." bullet/, 'Cons renamed');
  has(checkAlternatives(edit('- Why not: concurrent editing is the feature users asked for.', '- Why not:')), /"Last write wins, with a lock per note" needs a "- Why not: \.\.\." bullet/, 'empty why not');
});

test('one alternative is not a comparison', () => {
  let one = design;
  for (const h of ['### Last write wins, with a lock per note', '### Fan-out through Redis from any copy, with no owner per note', '### Snapshots only, without an edit log']) {
    const start = one.indexOf(`\n${h}\n`) + 1;
    const end = one.indexOf('\n#', start + 1) + 1;
    one = one.slice(0, start) + one.slice(end);
  }
  has(checkAlternatives(one), /at least two ### alternatives, not 1/, 'one alternative left');
});

// --- Step 4: estimates ----------------------------------------------------------------------------------

test("the estimates are checked by Chapter 25's checker", () => {
  let given;
  assert.deepEqual(checkEstimates(design, (markdown) => ((given = markdown), allOk())), []);
  assert.equal(given, design, "Chapter 25's check gets the whole document: it reads the first json block");
  const wrong = () => [{ name: 'servers', claimed: 4, computed: 10, ok: false }, { name: 'cacheBytes', claimed: '120 GB', computed: 1.2e11, ok: true }];
  assert.deepEqual(checkEstimates(design, wrong), ['estimate servers: you wrote 4, the model says 10']);
  const unknown = () => [{ name: 'shards', claimed: 8, computed: null, ok: false, problem: 'no such estimate: shards' }];
  assert.deepEqual(checkEstimates(design, unknown), ['estimate shards: no such estimate: shards']);
  const broken = () => { throw new Error('TODO: check'); };
  has(checkEstimates(design, broken), /couldn't be checked: TODO: check/, "Chapter 25's check not written yet");
  let called = false;
  has(checkEstimates(edit('```json\n', '```text\n'), () => ((called = true), allOk())), /Estimates needs a ```json block/, 'no json block');
  assert.equal(called, false, "without a json block, Chapter 25's check isn't called");
});

test('the worked design passes every check', () => {
  assert.deepEqual(checkDoc(design, { check: allOk }), []);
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
const table = (rows) => `# Milestone\n\n${header}${rows.join('')}`;

test('ten different designs, each complete, meet the milestone', () => {
  const ten = Array.from({ length: 10 }, (_, i) => row(i + 1));
  assert.deepEqual(checkMilestone(table(ten)), { designs: 10, problems: [] });
  const nine = checkMilestone(table(ten.slice(0, 9)));
  assert.equal(nine.designs, 9);
  has(nine.problems, /9 of the milestone's 10 designs/, 'nine rows');
  const reordered = `# Milestone\n\n| Drill | Date | Score | Minutes | Missed | Reference |\n| --- | --- | --- | --- | --- | --- |\n${Array.from({ length: 10 }, (_, i) => `| Drill ${i} | 2027-11-0${i % 9 + 1} | 2.5 | 40 | sharding | [r](https://example.com) |\n`).join('')}`;
  assert.deepEqual(checkMilestone(reordered).problems, [], 'columns are found by name, in any order');
});

test('a row without a reference, a score or a fair time is reported', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(i + 1));
  const bad = [...rows.slice(0, 5), row(6, { reference: 'the AlgoMaster one' }), row(7, { score: '5' }), row(8, { minutes: '240' }), row(9, { drill: 'Drill 1' }), row(10, { missed: '', date: 'last week' })];
  const { problems } = checkMilestone(table(bad));
  has(problems, /Drill 6: the reference must be a link/, 'no link');
  has(problems, /Drill 7: the score must be the rubric's, from 1 to 4/, 'score 5');
  has(problems, /Drill 8: minutes must be a whole number from 1 to 90/, 'four hours');
  has(problems, /Drill 1: the same drill twice/, 'a repeat');
  has(problems, /Drill 10: say what the reference had that you missed/, 'nothing missed');
  has(problems, /Drill 10: the date must be YYYY-MM-DD/, 'a vague date');
  has(checkMilestone('# Milestone\n\n| Date | Drill |\n| --- | --- |\n').problems, /columns/, 'missing columns');
});
