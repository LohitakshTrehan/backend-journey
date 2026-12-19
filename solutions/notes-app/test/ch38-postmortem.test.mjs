// Chapter 38: the postmortem checker, postmortems/check.mjs, which is complete. It passes from the
// start, and fails if a change to the checker lets the template's placeholders or a blaming sentence
// through, or refuses a postmortem that is fine.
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

  // Blame, with straight or curly apostrophes.
  for (const quote of ["'", '’']) {
    const sentence = `It was Alex${quote}s fault: the on-call engineer didn${quote}t notice the page, and should${quote}ve acted sooner.`;
    const problems = blames(checkPostmortem(good.replace('Nothing worked without Postgres.', sentence)));
    assert.equal(problems.length, 3, `"${sentence}" blames three times, not ${problems.length}: ${JSON.stringify(problems)}`);
  }
});
