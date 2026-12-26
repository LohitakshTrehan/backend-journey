# 39 · Leading a design at Google: design docs, reviews and drills

At L6 you lead designs that cross teams and stacks, and the design doc is how you lead them: it makes the problem, the options and the trade-offs visible while changing course is still cheap, and it brings the right people to argue with it. This week you'll build a kit that checks a design doc's bones, study a worked design for shared notes, review it with a rubric (a table of what earns each score), and practice designing on a clock.

## You already know this

Frontend work has the same habits, under other names:

| On the frontend | In a design |
| --- | --- |
| An RFC for a breaking change to the component library | A design doc for a change other teams depend on |
| A Figma review before anyone writes code | A design review before anyone writes code |
| "We chose React Query over Redux because..." in a README | Alternatives considered, each with why not |
| A performance budget in the spec | Requirements with numbers, and estimates |
| A pull request description | The doc's summary, for people who read nothing else |
| A Lighthouse score | A rubric score, against a reference |

## Why write it down

A design doc is written before the code, by the engineer leading the work. It states the problem, the chosen design and the alternatives, with the trade-offs that decided between them. Its value is timing: a reviewer who spots a wrong assumption in a doc costs you an afternoon; the same assumption found in production costs a quarter.

Not everything needs one. If the solution is obvious and nobody would disagree, a doc that restates the code is an implementation manual, and wastes everyone's time. Write one when there are real choices with trade-offs, when the work crosses teams, or when the decision will be hard to reverse. Four ways to record a design:

**A design doc,** the lab's. Example: "Shared notes, edited together", a few pages long, reviewed by the owners of what it touches.

- Pros: room for context, numbers and several alternatives; the place where reviewers and the author argue in comments.
- Cons: takes days to write and review, and goes stale after launch unless someone updates it.

**An architecture decision record (ADR).** Example: one page per decision, "Use a CRDT for shared notes: context, decision, consequences", kept in the repo beside the code.

- Pros: small, permanent and easy to find; a series of ADRs is the history of why the system is the way it is.
- Cons: one decision at a time, so the shape of the whole design is spread across many records.

**An RFC process.** Example: an open-source project's "request for comments", proposed in public, discussed by anyone, and accepted or rejected by maintainers.

- Pros: open to everyone affected; the discussion is the record.
- Cons: slow, and long threads bury the decision.

**A prototype first.** Example: two days building the edit path on a CRDT library before writing anything.

- Pros: answers "will it work at all?" with evidence instead of opinion.
- Cons: answers only the questions the prototype touched, and prototypes have a way of becoming the product.

Most teams combine them: a prototype to answer the riskiest question, a design doc for the whole, and ADRs for the decisions made along the way.

## What goes in a design doc

Google's design docs are informal and follow no fixed template. Most have the sections Malte Ubl's public article "Design Docs at Google" describes: context and scope, goals and non-goals, the design, alternatives considered, and cross-cutting concerns. The lab's template adds requirements, estimates, rollout and open questions. A small project fits in a "mini design doc" of 1 to 3 pages, and a large one in about 10 to 20.

| Section | What it does |
| --- | --- |
| Context and scope | The landscape, and what's being built: a reviewer who knows nothing else understands the problem |
| Goals and non-goals | What success means, and what reasonably could be a goal but deliberately isn't |
| Requirements | Functional, and non-functional with numbers: latency at a percentile, availability, scale |
| Estimates | Chapter 25's arithmetic, and which numbers change the design |
| Design | The parts, the API, the data model, and the flows, including what happens when each part fails |
| Alternatives considered | Other designs that could have worked, each with pros, cons and why not |
| Cross-cutting concerns | What touches every part of the design: security and privacy, reliability with its SLO (Chapter 38), observability, cost |
| Rollout | Flags, migration, the steps to 100%, and how to roll back |
| Open questions | What you want reviewers to decide |

Non-goals are the most underrated section. A non-goal isn't a negated goal, such as "the system shouldn't crash": it's something a reader could reasonably expect, ruled out on purpose, such as "no public links in this version". Each one answers a review comment before it's written.

Numbers turn opinions into checks. "Fast" and "highly available" can't be wrong, so they can't be reviewed; "p99 under 1 s" and "99.9% over 30 days" can. The lab's checker refuses a doc without them, and runs Chapter 25's checker on its estimates.

## Writing the alternatives

The alternatives section is where reviewers learn how you think. For each one, say what it is in a sentence, its pros and cons, and the requirement or number that ruled it out. "Why not" matters most: "we preferred X" says nothing, and "offline editing is a goal, and X needs a special case for it" can be checked.

Include doing nothing when it's a real option: what happens if this isn't built, and what does it cost to wait? And pick alternatives a reasonable engineer would propose, not straw men: reviewers trust a design more when its rivals were strong.

## A worked design: shared notes, edited together

`designs/shared-notes.md` is a design for a feature the notes app doesn't have yet: share a note with colleagues and edit it together, live, with edits made offline merging later. It draws on chapters from all over Parts II to IV, which is the point of an L6 design: knowing which existing parts to combine. In the picture, a note's owner is a server, not a person: the one copy of the collaboration service that takes all of that note's edits.

![Every editor of a note talks to its one owner](../images/ch39-shared-notes.png)

The decisions, and the chapters behind them:

- **One owner per note.** Each note's editors connect over WebSockets (Chapter 31) to one copy of a new collaboration service. Consistent hashing of the note's id picks the copy, so when one dies, only its own notes move (Chapter 20). In Chapter 31's chat, any server could take a message, so numbering it meant locking the conversation's row. Here one process sees all of a note's edits, one after another, so sequence numbers need no lock.
- **A CRDT for the text,** Chapter 31's data type whose copies merge by design (its Hard problem 1 builds one). Each editor's browser holds a replica, its own copy of the text, and edits from every replica merge into the same text in any order. So offline editing needs no special case: a device that reconnects sends what it typed, and that merges like any other edit.
- **An edit log with snapshots.** Each edit batch is committed with a sequence number before it's acknowledged, on the primary and one of two synchronous standbys (Chapter 19), so one machine can fail without losing an acknowledged edit. The log lets a client that reconnects fetch only what it missed. The estimates show why it can't be kept forever: 329 TB over five years. So the owner also saves a snapshot, the note's whole state as of one edit, every 500 edits or 10 minutes. With snapshots to start from, the log can drop edits after 30 days, which leaves about 5.4 TB.
- **Events, as before.** Each snapshot, not each edit, writes Chapter 26's `note.updated` event. So search (Chapter 35), history and notifications (Chapter 32) keep working, each on its own copy built from the events (Ref: DDIA: chapter 12 page 490-494). The price is that they run a snapshot behind live typing, which can be 10 minutes.
- **Idempotent edits.** Each batch carries a client id and a batch id, unique per note, so a batch resent after a lost ack is stored once. TCP can't do that for the app: it drops a repeated packet only within one connection, and a client that reconnects opens a new one. Only the two ends, the editor that sent the batch and the database that stores it, can tell a resend from a new edit. That's called the end-to-end argument (Ref: DDIA: chapter 12 page 516-519).

Its alternatives are the ones a reviewer would raise: operational transformation (Chapter 31's other way to merge edits), a lock per note, fan-out through Redis from any copy as Chapter 31's chat does, and snapshots without a log. Each has a "Why not" that points at a requirement or a number.

It isn't perfect, on purpose: Step 6 asks you to review it and find what it misses.

## Reviews

A review exists to find what the author missed, so the author's job is to make that easy. Share the doc two working days before the meeting, put the open questions where reviewers will see them, and say what kind of review you want: "is the approach right?" early, or "is anything missing?" late. Invite the owners of everything the design touches, plus whoever is on call for it.

Reviewers mark each comment as **blocking** (the design can't go ahead without an answer), a **question**, or a **nit**. The meeting takes the blocking comments first, one at a time, and records each outcome: resolved, changed, or open with an owner. `review.md` is a script for 45 minutes, and `rubric.md` scores a design from 1 to 4 on ten dimensions, from problem and scope to writing.

Disagreements are normal, and they end with a decision, not a consensus. Write both positions down, let whoever owns the decision decide, and then everyone commits to it, including those who argued against. Record the decision and its reasons at the top of the doc, so the next engineer doesn't reopen it without new facts.

## Leading across the stack

Leading a design at L6 is less about having the best idea than about getting a good one built by several teams. In practice the author:

- finds who owns each system the design touches, and gets them into the review early, when their objections are cheap;
- writes down the trade-offs, so a decision survives its author's vacation;
- splits the work into milestones that each ship something, behind a flag, so progress is visible and a wrong turn is small;
- keeps the open questions list current until it's empty, and the doc's status honest.

A frontend engineer has an advantage here: most designs end at a screen, and you know what happens there. Part IV gave you the other end. Behavioral interviews probe the same skills: leading a project, working across teams, choosing between solutions, deciding with incomplete information.

## Design interviews

A design interview is a design review compressed into 45 minutes, with the interviewer as the reviewer. The lab's `drill.mjs` times the usual phases:

| Minutes | Phase |
| --- | --- |
| 5 | Requirements and scope: ask questions, then write down what you will and won't build |
| 5 | Estimates (Chapter 25) |
| 8 | API and data model |
| 10 | High-level design, and one request through it |
| 12 | Deep dives: the two hardest parts, with alternatives |
| 5 | Wrap-up: bottlenecks, failures, what you'd do next |

Interviewers at senior levels look for the same things as reviewers: clear scope, numbers, trade-offs stated before they're asked for, and failure modes. The common mistakes are drawing boxes before asking what the system must do, naming technologies instead of explaining choices, and defending a choice instead of weighing the interviewer's alternative. When an interviewer pushes back, they're usually checking whether you know the trade-off, not telling you you're wrong.

## Part IV's milestone

Part IV ends when you have written ten designs, each reviewed against a reference, and are leading a cross-stack design at work. `drills.md` lists 23 drills from Chapters 27 to 37, each with an AlgoMaster lesson and a Jordan has no life video to compare against. For each design you do on the clock, add a row to `milestone.md`, and `node checkdoc.mjs --milestone milestone.md` counts them. The design at work stays at work: the repo holds only a line in your work log saying you led one.

## What the lab builds

`labs/ch39-design/` is a Node lab with no dependencies. You write the checker in `checkdoc.mjs`: `sections`, `checkStructure`, `checkGoals`, `checkNumbers`, `checkAlternatives`, `checkEstimates` and `checkMilestone`. Its helpers `under`, `hasText`, `bullets`, `prose`, `isScale` and `checkDoc`, the sentences it reports (`MESSAGES`), and the command line are complete. So are `template.md`, `designs/shared-notes.md`, `rubric.md`, `review.md`, `drills.md`, `milestone.md` and `drill.mjs`.

## Read alongside

**Core, this week:**

- **Malte Ubl,** [Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/): the sections, when not to write one, and how long.
- **DDIA** chapter 12, "Combining Specialized Tools by Deriving Data", page 490-494, and "The End-to-End Argument for Databases", page 516-520: the two ideas the worked design leans on, copies built from one stream of events, and a request id that travels from the client to the database.
- **AlgoMaster** System Design Interviews: [Answering Framework for System Design Interviews](https://algomaster.io/learn/system-design-interviews/answering-framework), [Expectations by Experience Level](https://algomaster.io/learn/system-design-interviews/expectations-by-level), [Must-Know Tradeoffs](https://algomaster.io/learn/system-design-interviews/tradeoffs) and [Design Google Docs](https://algomaster.io/learn/system-design-interviews/design-google-docs). Behavioral: [Leading a project](https://algomaster.io/learn/behavioral/leading-project), [Cross-team collaboration](https://algomaster.io/learn/behavioral/cross-team-collaboration) and [Choosing best solution](https://algomaster.io/learn/behavioral/choosing-best-solution).
- **Jordan has no life** (YouTube), two design reviews of the channel's own projects: [Introducing The Data Harness](https://www.youtube.com/watch?v=tbp0-o9sUfQ) and [Concurrent Writes Are Hard](https://www.youtube.com/watch?v=66MXMbflNRI).

**Go deeper:**

- **DDIA** chapter 12, "Unbundling Databases", page 499-515, and "Doing the Right Thing", page 533-543, on the ethics and privacy questions a design review should ask.
- **AlgoMaster** System Design Interviews: [Diagramming Tips for System Design Interviews](https://algomaster.io/learn/system-design-interviews/diagramming-tips). Behavioral: [Made decision with incomplete information](https://algomaster.io/learn/behavioral/incomplete-information-decision), [Disagreement with manager](https://algomaster.io/learn/behavioral/disagreement-with-manager), [Leading without asking](https://algomaster.io/learn/behavioral/leading-without-asking) and [Presenting to leadership](https://algomaster.io/learn/behavioral/presenting-to-leadership).
- **Free:** Malte Ubl's [Design docs - A design doc](https://www.industrialempathy.com/posts/design-doc-a-design-doc/). Architecture decision records: [adr.github.io](https://adr.github.io/), Martin Fowler's [Architecture Decision Record](https://martinfowler.com/bliki/ArchitectureDecisionRecord.html) and Google Cloud's [Architecture decision records overview](https://cloud.google.com/architecture/architecture-decision-records). Google's [code review guide](https://google.github.io/eng-practices/review/), whose advice on comments fits design reviews too. Will Larson's [Staff archetypes](https://staffeng.com/guides/staff-archetypes/). Two public design processes to compare: [PEP 1](https://peps.python.org/pep-0001/), for Python, and [the Rust RFC book](https://rust-lang.github.io/rfcs/).

## Lab

The lab is a Node lab with no dependencies, in `labs/ch39-design/`. Its estimate check runs Chapter 25's `check.mjs`, so finish Chapter 25's lab first if you haven't:

```bash
cd labs/ch39-design
node --test
```

The starter has these files:

- `checkdoc.mjs`: `sections`, `checkStructure`, `checkGoals`, `checkNumbers`, `checkAlternatives`, `checkEstimates` and `checkMilestone`, which you write; `REQUIRED`, `CONCERNS`, `MESSAGES`, `FENCE`, `under`, `hasText`, `bullets`, `prose`, `isScale`, `checkDoc` and the command line, complete
- `template.md`, `designs/shared-notes.md`, `rubric.md`, `review.md`, `drills.md`, `milestone.md` and `drill.mjs`: complete
- `checkdoc.test.mjs`: 15 tests, on the worked design and copies of it with one thing broken, with a fake in place of Chapter 25's checker

All 15 tests fail at the start.

### Step 1: sections and structure

Write `sections` and `checkStructure`:

```js
// Splits a Markdown document at its headings, and returns an array with one { level, title, body } per
// heading, in order. A heading is 1 to 6 #, a space or a tab, and the title, trimmed; a run of #s after
// the title and a space closes the heading, and isn't part of the title. The body is the text up to the
// next heading of any level, trimmed. Lines inside a fenced code block are code, not headings: FENCE
// matches the line that opens one, and it ends at the next line that starts with at least as many of
// the same character. Text before the first heading is ignored; \r\n line ends work too.
export function sections(markdown) {
  throw new Error('sections is not written yet (Step 1)');
}
```

```js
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
```

Walk the lines, remembering the fence that opened the code block you're in, if any, and start a new section at each heading outside a fence. The complete `FENCE` matches a line that can open or close one. Then `checkStructure` compares the `##` titles with `REQUIRED`, uses `under` and `hasText` to see whether a section or one of its subsections has text, and looks for placeholders in what the complete `prose` helper leaves: the text without its code and comments.

Each check returns an array of problems, which is empty when all is well. The tests compare the exact sentences, so take them from `MESSAGES`: `problems.push(MESSAGES.title)`, or `problems.push(MESSAGES.empty('Rollout'))` for one that names something.

<details><summary>Hint 1: a heading</summary>

`/^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?\s*$/` matches a heading: the number of `#` is the level, and the second group is the title. Markdown lets a heading close with more of them, as in `## Rollout ##`, so the title stops before a space and a last run of `#`. A `#` with no space after it isn't a heading, and neither are seven of them.

</details>

<details><summary>Hint 2: placeholders but not code</summary>

The `prose` helper drops fenced blocks and inline code, so `Map<string, number>` in backticks isn't a placeholder. A placeholder can span lines: look for a `<` followed by a letter or a dot, then anything but `<` or `>`, then a `>`. That leaves out `p99 < 60 s`, `p99 <250 ms` and the arrow `<->`. A lookbehind, `(?<!...)`, leaves out a `<` right after a letter or a digit, as in `p50<p99`. Skip links such as `<https://example.com>` with a lookahead, and the HTML tags the comment names with another. That one must match the whole tag, up to its `>`: a lookahead that stops after the name would also skip `<summary of the impact>` and `<sub-cause>`.

```js
const placeholder = /(?<![A-Za-z0-9])<(?!https?:\/\/)(?!(?:details|summary|br|kbd|sub|sup|img)(?:\s+(?:open|[\w-]+=(?:"[^"]*"|'[^']*')))*\s*\/?>)[A-Za-z.][^<>]*>/.exec(prose(markdown));
```

</details>

After this step, 5 tests pass.

### Step 2: goals, and numbers

Write `checkGoals` and `checkNumbers`:

```js
// Goals and non-goals: a ### Goals and a ### Non-goals part, each with at least two bullets with text.
// The non-goals bound the scope: what reviewers shouldn't expect, so they don't ask for it. Returns an
// array of problems, as checkStructure does.
export function checkGoals(markdown) {
  throw new Error('checkGoals is not written yet (Step 2)');
}
```

```js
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
```

The `bullets` helper above them returns a section's bullets with text, so its `length` counts them. For the numbers, join the bodies of Requirements and its subsections, then look for a line of each kind. A latency is a time beside a percentile, such as `p99`, or beside a share, such as `99% of`. An availability is a percentage from 90 up with a decimal point. The complete `isScale` finds a scale: a count such as "1 million daily users", or a rate such as "5,000 requests a second".

After this step, 8 tests pass.

### Step 3: alternatives

Write `checkAlternatives`:

```js
// Alternatives considered: at least two ### alternatives, each with a "- Pros:" bullet, a "- Cons:"
// bullet and a "- Why not:" bullet (a * bullet counts too), each with text after the colon and a space.
// Returns an array of problems, as checkStructure does.
export function checkAlternatives(markdown) {
  throw new Error('checkAlternatives is not written yet (Step 3)');
}
```

Take the `###` sections under Alternatives considered, and look among each one's `bullets` for three that start with `Pros:`, `Cons:` and `Why not:`, each followed by a space and text. `hasText` says whether what follows is text: `TBD` isn't.

After this step, 10 tests pass.

### Step 4: estimates

Write `checkEstimates`:

````js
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
````

Give `check` the Estimates section's own text, not the whole doc, so a json example elsewhere can't be read as the estimates. Then check the worked design from the command line. It imports Chapter 25's `check`, so it fails with `the estimates couldn't be checked: TODO: check` until that lab is done:

```bash
node checkdoc.mjs designs/shared-notes.md
node checkdoc.mjs template.md
```

The first prints `designs/shared-notes.md: ready for review`; the second says a placeholder is still there and lists what else it lacks. After this step, 12 tests pass.

### Step 5: the milestone

Write `checkMilestone`:

```js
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
```

Split the file into tables, runs of lines that start with `|`, and take the first whose header has the six columns, so a table of averages beside it doesn't count. Find the columns by name in the header row, so their order doesn't matter, skip the separator row, colons and all, and report each row's problems with its drill's name, or `row 3` for one that has none. A date such as 2027-02-30 has the right shape but no such day: `new Date` moves it to March, so compare what it gives back. After this step, all 15 tests pass, and `node checkdoc.mjs --milestone milestone.md` prints `0 designs recorded`. The command line also looks each name up in `drills.md`, so that one drill under two names doesn't count twice. For a drill of your own, add a row there first.

### Step 6: review the worked design

Run a mock review of `designs/shared-notes.md` with `review.md`: with two colleagues as the reliability and security reviewers, or alone, playing each role in turn with a timer. Score it with `rubric.md`, and write a review record in `notes/ch39.md` with at least three blocking comments.

<details><summary>Answer</summary>

- **The cache goes stale.** A snapshot writes `notes.body` directly, but Chapter 8's Redis cache keeps the old note for about 5 minutes, so a reader of `GET /notes/:id` sees old text. The snapshot must delete the cache key too.
- **Two owners at once.** When the hash ring changes, or a copy is cut off but still running, two copies can each believe they own a note. The unique key on `(note_id, seq)` makes one of them fail, so its editors see errors. The owner needs a lease with a fencing token (Chapters 22 and 23), checked on every write.
- **No limits.** Nothing bounds the size of an edit batch or the rate of edits per user (Chapter 27): one client can send a batch of 100 MB.
- **The estimates count edits, not connections.** The servers are sized by edits a second, but each open note holds sockets, and idle sockets cost memory. Estimate concurrent connections too, and the edits' fan-out: each batch goes to every other open editor, up to 49 of them, and the egress estimate counts reads only.

</details>

### Step 7: drills on the clock

Do a design drill the way an interview runs it:

```bash
node drill.mjs --list
node drill.mjs
```

It picks a drill you haven't recorded, and prints each phase as it starts, over 45 minutes (`MINUTES=60` for an hour, 90 at most). Work on paper or a whiteboard. When time is up, watch or read the two references it names, score your design with the rubric, and add a row to `milestone.md`. Do ten in weeks 48 to 50, about three a week; that's Part IV's milestone.

## Break it

1. **Read headings inside code.** In `sections`, drop the fence check. The first test fails with a `deepEqual` diff in which `# not a heading` has become a section of level 1, splitting "One" in two. A design doc with a shell snippet would lose part of its section to a fake heading.
2. **Accept any order.** In `checkStructure`, skip the order check. The structure test fails with a `deepEqual` diff: it got `[]`, where it wanted `sections out of order: Open questions, Context and scope, ...`.
3. **Look for the words, not the bullets.** In `checkAlternatives`, test only that the body includes `Why not`, anywhere. The alternatives test fails with a `deepEqual` diff: it got `[]`, where it wanted `alternative "Last write wins, with a lock per note" needs a "- Why not: ..." bullet`. An empty "Why not:" passes, and so would a sentence that merely mentions the words.
4. **Let Chapter 25's error through.** In `checkEstimates`, drop the `try` around the `check` call. The estimates test fails with `Error: TODO: check`, and the command line stops with a stack trace when Chapter 25's lab isn't finished, instead of reporting it with the doc's other problems.

## Check

**1. What's the difference between a non-goal and a negated goal? Give one of each for shared notes.**

<details><summary>Answer</summary>

A negated goal rules out something nobody wants anyway, such as "edits shouldn't be lost": it belongs in the requirements, if anywhere. A non-goal is something a reader could reasonably expect, ruled out on purpose, such as "no public links in this version". It tells reviewers not to ask for it, and tells the team not to build for it, which can simplify the design: no anonymous editors means every edit has an author to check.

</details>

**2. Why do the estimates come before the design in the doc, and what did they change in the worked design?**

<details><summary>Answer</summary>

Because the numbers should choose the design, not decorate it. In the worked design they showed two things. Writes outnumber reads ten to one, and about 10,400 small edit batches arrive a second at the peak, each its own Postgres transaction that waits for a disk. That made the cost of small transactions the thing to watch. And keeping every edit would take 329 TB in five years, which led to snapshots and a 30-day edit log.

</details>

**3. When does "do nothing" belong among the alternatives?**

<details><summary>Answer</summary>

When not building it is a real option: when the problem is annoying rather than costly, when a workaround exists, or when the cost of waiting is worth stating. Writing it down forces the doc to say what doing nothing costs, which is the strongest argument for the work. For shared notes, doing nothing means users keep copying text between notes, which is a reason, but a weak one, so the section would say so.

</details>

**4. Your design doc gets 30 comments, 2 of them blocking. How do you run the 45-minute review?**

<details><summary>Answer</summary>

Restate the problem and the decision you want in five minutes, then take the two blocking comments first, one at a time, recording each outcome: resolved, changed, or open with an owner. Use the rest for questions, as time allows; nits stay in the doc for you to fix later. End with a decision: approved, approved with changes, or another review after named changes.

</details>

**5. In an interview, you choose Cassandra and the interviewer asks "why not Postgres?" What makes a good answer?**

<details><summary>Answer</summary>

A trade-off tied to a requirement, not a preference. For example: writes are 50,000 a second, spread across keys, and nothing needs a join or a transaction across rows, so Cassandra fits: it spreads keys over its nodes, and a write is an append that reads nothing first (Chapter 17). At that rate one Postgres primary is near its limit, so you'd plan to shard it (Chapter 20), after measuring. Then name what would change your mind: if transactions across a user's rows were needed, Postgres, sharded, would win. The interviewer is checking that you know the trade-off, and that you can weigh theirs.

</details>

## Hard problems

**1. Review a public design.** Read Python's [PEP 703](https://peps.python.org/pep-0703/) as a design doc. It proposed making the global interpreter lock optional: the lock that lets only one thread run Python code at a time, however many cores the machine has. Score it with `rubric.md`, and write three review comments: one blocking, one question, one nit, each quoting the sentence it's about. Done when your scores have a sentence of evidence each, and you can say which of its alternatives you'd have chosen, and why.

**2. Fix the worked design.** Revise `designs/shared-notes.md` for what your Step 6 review found: the stale cache, two owners at once, limits, and connections in the estimates. Add a "Changes since review" list under the title. Done when the checker passes, each blocking comment is answered by a change you can point to, and the doc gives the open connections, worked out with Chapter 25's `inFlight`.

<details><summary>Answer</summary>

Delete the note's cache key right after each snapshot commits. Give each note's owner a lease from a consensus store (Chapter 23's lock service), and put its token on every edit's insert. The insert refuses a token lower than the newest the note has seen, as Chapter 23's fencing store does, so a stale owner's write fails cleanly and its editors reconnect. Cap a batch at 64 KB and rate-limit edits per user with Chapter 27's token bucket. For connections, Chapter 25's `inFlight` gives the open sockets, with a session in place of a request. A million daily users who each keep a shared note open for 30 minutes a day start about 11.6 sessions a second, and each lasts 1,800 seconds. That's about 21,000 sockets at the average, and about 62,500 at a peak factor of 3. At tens of kilobytes each, that's a few gigabytes of memory across the copies.

</details>

**3. A mini design doc for live cursors.** The worked design's non-goals put other people's cursors off as a fast follow, a small release soon after the first. Write that follow-up as a mini design doc, 1 to 3 pages, from `template.md`: presence, cursor positions that survive concurrent edits, and how often to send them. Done when it passes the checker and has at least three alternatives, one of them sending cursors through the edit log.

<details><summary>Answer</summary>

Cursors are ephemeral, like Chapter 31's presence: never store them, and relay them through the owner's memory only, at most every 100 ms. A position must name a CRDT item's id rather than an offset, so it stays put when others insert text before it. Sending cursors through the edit log is the alternative to reject: it stores millions of rows nobody reads.

</details>

**4. A stricter checker.** Extend `checkdoc.mjs` with two checks: every open question ends with the role who'll answer it, in parentheses, and the scale in Requirements agrees with `dailyActiveUsers` in the estimates, to within 10%. Done when tests show both catching a mismatch, and the worked design passes once you fix it.

**5. Decision records.** Turn the worked design's four alternatives, and its choice, into architecture decision records: one file each, with context, decision, status and consequences, as [adr.github.io](https://adr.github.io/) describes. Done when someone who reads only the records can say why the design uses a CRDT and one owner per note, and your write-up says what the doc shows that the records don't.

## Write-up

In `notes/ch39.md`, write three things. First, your review record of the worked design from Step 6, with its rubric scores. Second, in your own words, how a design doc helps someone lead without authority. Third, your first drill: what you missed against the references, and what you'll do differently in the next one.

## At work

For a design you lead, or one you can join:

1. Check its doc against the template's sections and the rubric, by hand: never copy a work doc out of work systems to run the checker on it.
2. Name its reviewers by role: the owners of every system it touches, and whoever will be on call.
3. Run its review as `review.md` describes, and record the decision at the top of the doc.

Log what you did in `notes/work-log.md` in general terms only: the kind of work, such as "led a cross-stack design through review", and the role of who saw it, never system names, links or the doc itself. The design stays at work.
