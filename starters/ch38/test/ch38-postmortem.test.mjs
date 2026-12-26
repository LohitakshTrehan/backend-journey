// Chapter 38: the postmortem checker, postmortems/check.mjs, which is complete. It passes from the
// start, and fails if a change to the checker lets something unfinished, wrong or blaming through, or
// refuses a postmortem that is fine.
//   node --test test/ch38-postmortem.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPostmortem } from '../postmortems/check.mjs';

const template = readFileSync(new URL('../postmortems/TEMPLATE.md', import.meta.url), 'utf8');

// A short postmortem that passes every check.
const good = `# Every request failed for 90 seconds while Postgres was unreachable

Date: 2027-11-14
Status: draft
Authors: notes app on-call engineer

## Summary

The app lost its connection to Postgres for 90 seconds, and every API request failed. The page fired after 32 seconds.

## Impact

For 90 seconds, 100% of API requests failed. That spent 3.5% of the month's error budget.

## Timeline

All times UTC.

- 14:16:13 **Start.** The Postgres proxy refuses every connection.
- 14:16:45 **Detected.** NotesErrorBudgetBurn fires, a page.
- 14:17:43 **Mitigated.** The proxy is enabled again.
- 14:17:53 **Resolved.** The first report with no failures.

## Root causes

Every API request needs Postgres, because sessions live there.

## Trigger

The game day cut the network path to Postgres.

## Detection

Time to detect: 0:32

The burn-rate page.

## Resolution

Time to mitigate: 1:30

The proxy was enabled again.

## Action items

| Action | Type | Owner | Priority |
| --- | --- | --- | --- |
| Run Postgres with a standby and automatic failover | prevent | database owner | P1 |
| Serve cached notes read-only while Postgres is down | mitigate | notes app owner | P2 |
| Say in the alert that it can outlast an outage | detect | on-call engineer | P3 |

## Lessons learned

### What went well

The page fired in 32 seconds.

### What went wrong

Nothing worked without Postgres.

### Where we got lucky

The cut refused connections at once, so nothing piled up.
`;

const placeholder = 'a <placeholder> from the template is still there';
const blames = (problems) => problems.filter((p) => p.includes('reads as blame'));
// The good postmortem with one piece of its text replaced.
function change(from, to) {
  assert.ok(good.includes(from), `the test's text to replace isn't in the postmortem: ${from.slice(0, 60)}`);
  return good.replace(from, () => to);
}
const START = '- 14:16:13 **Start.** The Postgres proxy refuses every connection.\n';
const DETECTED = '- 14:16:45 **Detected.** NotesErrorBudgetBurn fires, a page.\n';
const MITIGATED = '- 14:17:43 **Mitigated.** The proxy is enabled again.\n';
const RESOLVED = '- 14:17:53 **Resolved.** The first report with no failures.\n';
const FIRST_ACTION = '| Run Postgres with a standby and automatic failover | prevent | database owner | P1 |';
const LONG = 'For 90 seconds, 100% of API requests failed.';
const BUDGET = "That spent 3.5% of the month's error budget.";

test('the postmortem checker finds placeholders and blame, and passes a good postmortem', () => {
  assert.deepEqual(checkPostmortem(good), [], 'a complete postmortem passes');
  assert.ok(checkPostmortem(template).includes(placeholder), 'the template itself is full of placeholders');

  // The template's lessons, left as they are.
  const lessons = template.slice(template.indexOf('### What went well'));
  const unfilled = good.slice(0, good.indexOf('### What went well')) + lessons;
  assert.ok(checkPostmortem(unfilled).includes(placeholder), "the template's lessons, left unfilled, are placeholders");
  const dots = good.replace('The page fired in 32 seconds.', '<...>');
  assert.ok(checkPostmortem(dots).includes(placeholder), '<...> is a placeholder');

  // The template's Impact paragraph spans two lines, and is a placeholder all the same.
  const impact = template.match(/## Impact\n\n(<[^>]*>)/)[1];
  assert.ok(impact.includes('\n'), "the template's Impact placeholder spans two lines");
  const twoLines = good.replace("That spent 3.5% of the month's error budget.", `That spent 3.5% of the month's error budget.\n\n${impact}`);
  assert.ok(checkPostmortem(twoLines).includes(placeholder), 'a placeholder split over two lines is still a placeholder');

  // Code, links, comments, line breaks in a table and comparisons are not placeholders.
  const fine = good
    .replace('The burn-rate page.', 'The burn-rate page: <https://grafana.example.com/d/notes-slo>.')
    .replace('because sessions live there.', 'because sessions live there, and `GET /notes/<id>` reads the note there.')
    .replace('Every API request needs Postgres', '<!-- <say more here> -->Every API request needs Postgres')
    .replace('| Run Postgres with a standby and automatic failover |', '| Run Postgres with a standby<br>and automatic failover |')
    .replace('The page fired in 32 seconds.', 'The page fired in 32 seconds, while p50 < 10 ms and p99 > 10 ms.');
  assert.deepEqual(checkPostmortem(fine), [], 'inline code, a <https://...> link, a comment, <br> in a table and "p50 < 10 ms" are not placeholders');

  // Nor are fenced code blocks, which end only at a fence of the same character and at least the same
  // length, or the HTML tags details, summary, br, kbd, sub, sup and img.
  const html = good
    .replace('The burn-rate page.', 'The burn-rate page. The app logged:\n\n```\nGET /notes/<id> 500 2.9ms\n```\n\n````md\n```\n<id>\n~~~\n<id>\n```\n````')
    .replace('The proxy was enabled again.', '<details open><summary>The <kbd>curl</kbd> that enabled it</summary>\n\n1. Enable the proxy:\n\n   ~~~bash\n   curl -X POST localhost:8474/proxies/<name>\n   ~~~\n\n</details>')
    .replace('Nothing worked without Postgres.', 'Nothing worked without Postgres:<BR/> <img src="burn.png" alt="the burn rate">, x<sub>2</sub>, 10<sup>3</sup>.');
  assert.deepEqual(checkPostmortem(html), [], 'fenced code blocks (``` or ~~~, indented or not, closed by the same fence or a longer one) and the tags details, summary, kbd, br (or BR), img, sub and sup are not placeholders');
  const stillPlaceholders = {
    'a placeholder between two comments': '<!-- from the template -->\n<What helped>\n<!-- end -->',
    'a placeholder after a fenced block': '```\nGET /notes/1 500\n```\n\n<What helped>',
    'a placeholder after a ~~~ block that held ```': '~~~\n```\n~~~\n\n<What helped>',
    'a placeholder after a ``` block closed by ````': '```\nGET /notes/1 500\n````\n\n<What helped>',
    'a placeholder that starts with a tag\'s name': '<bring the logs>',
    'a placeholder that starts with a tag and a space': '<summary of what helped>',
    'a placeholder that starts with a tag and a dash': '<sub-cause>',
  };
  for (const [what, text] of Object.entries(stillPlaceholders)) {
    assert.ok(checkPostmortem(good.replace('The page fired in 32 seconds.', text)).includes(placeholder), `${what} is still a placeholder: ${JSON.stringify(text)}`);
  }

  // Blame, with straight or curly apostrophes.
  for (const quote of ["'", '’']) {
    const sentence = `It was Alex${quote}s fault: the on-call engineer didn${quote}t notice the page, and should${quote}ve acted sooner.`;
    const problems = blames(checkPostmortem(good.replace('Nothing worked without Postgres.', sentence)));
    assert.equal(problems.length, 3, `"${sentence}" blames three times, not ${problems.length}: ${JSON.stringify(problems)}`);
  }

  // Postmortems that are fine, written another way.
  const alsoFine = {
    'a duration with a hyphen': change(LONG, 'A 90-second outage failed 100% of API requests.'),
    'a duration such as 1h30m': change(LONG, 'For 1h30m, 100% of API requests failed.'),
    'a duration in mins': change(LONG, 'For 12 mins, 100% of API requests failed.'),
    'a duration in days': change(LONG, 'For 2 days, 1% of API requests failed.'),
    'an outage that ended before anyone noticed it': change(DETECTED + MITIGATED, `${MITIGATED}- 14:17:50 **Detected.** A user writes in.\n`).replace('detect: 0:32', 'detect: 1:37'),
    'an outage that runs past midnight': change(START + DETECTED + MITIGATED + RESOLVED, '- 23:59:30 **Start.** a\n- 00:00:02 **Detected.** b\n- 00:01:00 **Mitigated.** c\n- 00:02:00 **Resolved.** d\n'),
    'a log and a command in a code block': change('The burn-rate page.', '```\nERROR it looks like you forgot to set DATABASE_URL: postgres://app@db.internal:5432/notes\n$ npm install @opentelemetry/api\n```'),
    'code inside a sentence': change('The burn-rate page.', '```npm ls @opentelemetry/api``` gave the version, `git blame` the change, and ``curl /notes/<id> `cat cookie` `` the first error.'),
    'comparisons with no spaces': change('The burn-rate page.', 'It fired while p50<p99 and p99>10 ms.'),
    'an action that starts with a dash, and one with a bar in it': change(FIRST_ACTION, '| -c statement_timeout=900 in every pool | prevent | database owner | P1 |\n| Page on `up == 0 \\| absent(up)` | detect | on-call engineer | P2 |'),
    'headings with extra spaces or closing #s': change('## Impact', '##  Impact').replace('## Trigger', '## Trigger ##').replace('### What went well', '###   What went well ###'),
    'a section in another alphabet': change('The game day cut the network path to Postgres.', 'Учения.'),
    'a byte order mark and \\r\\n line ends': `\uFEFF${good.replace(/\n/g, '\r\n')}`,
  };
  for (const [what, text] of Object.entries(alsoFine)) assert.deepEqual(checkPostmortem(text), [], `${what} is fine`);

  // Postmortems with one thing wrong or unfinished, each with a word of the problem it must report.
  const wrong = {
    'no title': [good.slice(good.indexOf('\n') + 1), /title/],
    'a missing section': [change('## Trigger\n\nThe game day cut the network path to Postgres.\n\n', ''), /missing sections: Trigger/],
    'a section whose heading is in a code block': [change('## Trigger\n', '```\n## Trigger\n```\n'), /missing sections: Trigger/],
    'two sections in the wrong order': [change('## Trigger\n', '## Detection!\n').replace('## Detection\n', '## Trigger\n').replace('## Detection!\n', '## Detection\n'), /out of order: .*Root causes, Detection, Trigger/],
    'an empty section': [change('The game day cut the network path to Postgres.\n', ''), /Trigger section is empty/],
    'a section with only a comment': [change('The game day cut the network path to Postgres.', '<!-- ask the database owner -->'), /Trigger section is empty/],
    'a section that says TBD': [change('The game day cut the network path to Postgres.', 'TBD.'), /Trigger section is empty/],
    'a TODO': [change('The burn-rate page.', 'TODO: say which alert.'), /TODO/],
    'a lesson left out': [change('### Where we got lucky\n', ''), /Where we got lucky/],
    'an empty lesson': [change('The page fired in 32 seconds.\n', ''), /What went well" part is empty/],
    'a day that does not exist': [change('2027-11-14', '2027-02-30'), /Date/],
    'a vague date': [change('2027-11-14', 'last week'), /Date/],
    'a status of its own': [change('Status: draft', 'Status: done'), /Status/],
    'no authors yet': [change('Authors: notes app on-call engineer', 'Authors: TBD'), /Authors/],
    'an impact with no percentage of failures': [change(`${LONG} ${BUDGET}`, 'For 90 seconds, every request failed.'), /percentage of requests/],
    'an impact with no duration': [change(LONG, '100% of API requests failed.').replace("the month's error budget", 'the 30-day error budget'), /how long/],
    'a budget nobody worked out': [change(`${LONG} ${BUDGET}`, '- 100% of API requests failed\n- It lasted 90 seconds\n- Error budget spent: unknown'), /error budget/],
    'a timeline out of order': [change(DETECTED, '- 14:16:03 **Detected.** NotesErrorBudgetBurn fires, a page.\n'), /out of order at/],
    'a time that does not exist': [change('14:17:53', '14:17:99'), /impossible time/],
    'a moment left out': [change('**Mitigated.** ', ''), /\*\*Mitigated\.\*\*/],
    'resolved before it was mitigated': [change(MITIGATED + RESOLVED, '- 14:17:43 **Resolved.** c\n- 14:17:43 The proxy is enabled again.\n- 14:17:50 **Mitigated.** d\n'), /Mitigated before Resolved/],
    'a time to detect that the timeline contradicts': [change('Time to detect: 0:32', 'Time to detect: 1:32'), /Time to detect says 1:32, but the timeline says 0:32/],
    'a time to mitigate that the timeline contradicts': [change('Time to mitigate: 1:30', 'Time to mitigate: 0:30'), /Time to mitigate says 0:30/],
    'two action items': [change(`${FIRST_ACTION}\n`, '').replace('| mitigate |', '| prevent |'), /2 rows/],
    'nothing to prevent the next one': [change('| prevent |', '| mitigate |'), /at least one prevent/],
    'nothing to detect or mitigate the next one': [change('| mitigate |', '| prevent |').replace('| detect |', '| prevent |'), /at least one detect or mitigate/],
    'an action with no text': [change('| Run Postgres with a standby and automatic failover |', '|  |'), /action item 1 says nothing/],
    'an action still to be written': [change('| Run Postgres with a standby and automatic failover |', '| TBD |'), /action item 1 says nothing/],
    'an action of an unknown type': [change('| prevent |', '| improve |'), /type must be/],
    'an action nobody owns yet': [change('| database owner |', '| TBD |'), /the owner is a role/],
    'an action owned by a handle': [change('| database owner |', '| @alex |'), /the owner is a role/],
    'an action with no priority': [change('| P1 |', '| high |'), /priority must be/],
    'an email address': [change('The burn-rate page.', 'alex@example.com saw the page.'), /line \d+ names a person/],
    'a handle': [change('The burn-rate page.', 'We asked @alex.'), /line \d+ names a person/],
    'every phrase that blames': [change('Nothing worked without Postgres.', 'Human error: a careless engineer forgot a check, was at fault, and made a mistake.'), /line \d+ reads as blame \("Human error"\)/],
  };
  for (const [what, [text, pattern]] of Object.entries(wrong)) {
    const problems = checkPostmortem(text);
    assert.ok(problems.some((p) => pattern.test(p)), `${what}: expected a problem matching ${pattern}, got ${JSON.stringify(problems)}`);
  }
  assert.equal(blames(checkPostmortem(wrong['every phrase that blames'][0])).length, 5, 'human error, careless, forgot, at fault and made a mistake are five phrases');
  const late = wrong['a handle'][0].replace('## Summary\n', '## Summary\n\n<!-- a comment\nover two lines -->\n\n```\nsome code\n```\n');
  const line = late.split('\n').findIndex((l) => l.includes('@alex')) + 1;
  assert.ok(checkPostmortem(late).includes(`line ${line} names a person (@): use roles`), `the problem names the line of the file, ${line}, comments and code counted`);
});
