# Master prompt: a second audit of Part VII

Written 2026-12-24, beside the audits of the other parts. Start a fresh session (the owner picks the model) and say "Read `prompts/audit-part-7.md` and do it". Part VII cites no DDIA, so no PDF is needed.

**Numbers changed on 2026-12-25.** Chapters 48 to 60 became 49 to 61, to make room for a new Chapter 48, "Serving models at scale". ERRATA's rows, AGENTS.md's dated entries, and the finished prompts and reports still use the old numbers.

## The job

Run a second full adversarial pass over Part VII (low-level design in detail): the Part VII page and Chapters 56 to 61, all in Java 21 with Maven. Each chapter has already had:

- a batch review with wrong implementations (batch 12 for 56 to 58, batch 13 for 59 to 61, on 2026-12-22 and 23);
- the Part VII audit on 2026-12-23.

ERRATA lists what each found: the sections "Chapters 55 to 57 (batch 12)", "Chapters 58 to 60 (batch 13)" and "Part VII, audited on 2026-12-23", and the Corrections rows marked "Part VII audit". A fresh reviewer with different blind spots still finds real bugs. The first Part VII audit found:

- a `shutdownNow` race that batch 12 had called equivalent;
- false alarms in the race check that Chapters 58, 60 and 61 share.

The part was written fast (two batches and an audit in two days), so its concurrency code and its checkers deserve the hardest look.

Read `AGENTS.md` first. It holds:

- the chapter format, the verification standard (the Java labs' paragraph included: random order, Maven 3.10.3, `tools/stub_java.py`, `tools/mutate_java.py`, PIT, Fray with `-Dplugin.jdkPath`) and the doc connector's pitfalls;
- each lab's description under "Progress" (Chapters 56 to 61) and its test and step counts;
- every decision: Java 21 with Fray on JDK 25, Fray as a profile, jcstress in the default `mvn test`, the machine-coding format, batch 13's four choices, the timeline, and the ARM rules.

Don't reopen a decision the owner made; ask if a finding seems to need one changed.

## Running beside the other prompts

- **The visuals prompt** (`prompts/visuals.md`) may add visuals to Part VII. Never run it on Part VII while this audit runs: both edit and export the same doc tabs, and one export would undo the other.
- **The other audits** touch other chapters, but share `book/ERRATA.md`, `AGENTS.md`, `main` and `reference-solutions`. Best: run this one alone. If another runs at the same time:
  - fetch and merge before every commit (`git fetch origin main && git merge --no-edit FETCH_HEAD`, and the same for `reference-solutions`);
  - keep ERRATA rows to your own chapters, and never force-push;
  - never start an ARM run while another session's ARM run is going.

## The shared race check

Chapters 58, 60 and 61 each carry a copy of the vector-clock race check:

- Chapter 58's in `concurrency`;
- Chapter 60's in package `booking`;
- Chapter 61's in the test package `racecheck`.

A fix to one copy is a fix to all three: make it once, copy it, and rerun all three labs. Check them for both kinds of mistake:

- **false alarms:** correct designs flagged, such as threads started some other way, or thread-safe collections used through views;
- **blind spots:** real races missed, through views, copies, arrays, lambdas, executors or a `synchronized` block that ends by an exception.

## Scope, in groups

Work group by group, and finish a group completely (fixed, rerun, exported, committed, pushed) before starting the next. Stop between groups, never in the middle of a fix. The groups go from the most likely to hold a real bug to the least.

1. **Group A: concurrency and the checkers.**
   - **58, Concurrency for machine coding:**
     - `BoundedQueue`: timed waits, spurious wakeups, interrupts, and a taken item not kept alive;
     - `WorkerPool`:
       - the three rejection policies;
       - `shutdown` and `shutdownNow` against queued tasks and a worker freed by its interrupt;
       - `awaitTermination` and `isTerminated`;
       - a stray interrupt;
     - `Bank.transfer`'s lock order;
     - `SpscRing`:
       - its layout and header checks;
       - each index published with `setRelease` and read with `getAcquire`;
       - a ring that caches the other index;
       - two JVM processes sharing a memory-mapped file;
     - the checkers themselves: `SpuriousWakeupTest` and `Rewritten`, `RaceCheckTest` and `Race`, `Threads.pauseAfterInterrupt`, `BarrierCheckTest` and `Trace`;
     - jcstress's two tests;
     - the herd7 litmus tests;
     - the memory-model claims against the JLS chapter 17, Doug Lea's memory order modes and the JEPs the chapter cites;
     - the Fray profile (`mvn test -Pfray`, 6 tests).
   - **60, Machine coding: bookings and money:**
     - the parking lot's fees (started hours, daily cap) and its fee worked out before the ticket goes;
     - movie booking:
       - holds all or none;
       - lazy expiry, and the one latest time that a clock stepping back can't undo;
       - confirm safe to repeat, and a confirm racing a release;
       - `BookingRaceTest`;
     - Splitwise in cents:
       - largest-remainder splits;
       - the payer's net added once;
       - `long` overflow refused;
     - the follow-ups (charging spots, `holdTogether`, `simplify()` with at most n - 1 payments).
   - **61, Machine coding: infrastructure classes:**
     - `RateLimiters`:
       - the token bucket in billionths, with the refill capped before multiplying;
       - the sliding log, and per-key state;
       - a clock stepping back;
       - `allOf` locking every limiter's state in one order, checking all, and taking from all or none;
     - `Logging`:
       - levels by dotted name and the line format;
       - `async`'s bounded queue, stop marker and shutdown hook (`ExitMain`);
       - `asyncDropping`'s counts;
     - the `Broker`:
       - mailboxes, one drain at a time, order per topic;
       - `cancel`;
       - retired topics;
       - wildcards;
     - the `Scheduler`:
       - fixed rate and fixed delay;
       - `shutdown` and `shutdownNow`'s count;
       - waking the right worker;
       - `scheduleAfter`;
     - the mock interview's sealed files (opening one shows no other).
2. **Group B: state machines and patterns.**
   - **59, Machine coding: state machines:**
     - the elevator on a simulated clock: LOOK pinned by the random tests' `Tracker`, dispatch by cost, several requests in one step, a car out of service;
     - the vending machine's states, change made with backtracking, refusals in every state, and paying by card.
   - **57, Design patterns that earn their place:**
     - the channels and the surrogate-pair cut;
     - `EventBus`'s queue, closed listeners and `onError`;
     - the decorators:
       - `Retrying`'s first wait;
       - `RateLimited`'s exact milliseconds, overflow and clock steps;
       - `QuietHours` on the nights the clocks change;
     - `Notifier.Builder`'s order;
     - `NotificationRules`;
     - the follow-up's `Deduplicating` and `WebhookChannel`.
3. **Group C: the rest.**
   - **56, Objects, interfaces and SOLID:**
     - the TypeScript-to-Java table;
     - the legacy order processor and the characterization tests;
     - the golden master (35 edge orders and 3,000 seeded ones, compared order by order);
     - the split parts;
     - the ArchUnit rules;
     - `DeliveryFee` added as a new class only;
     - PIT's 58 of 60 on the legacy classes;
     - the language changes of Java 22 to 25 against their JEPs.
   - **The Part VII page:** its table, hours and weeks against the Decisions (56 is 8 to 10 hours; 58, 60 and 61 two weeks each), and the rubric.

## Clarity: no undefined words, nothing explained too thinly

The owner asked for this on 2026-12-24: "check if there are no obscure words without definitions or links to more details, also see if it explained less and if it did to explain more so reader can understand it properly". It is part of this audit for every chapter in scope, the Part VII page included, not an extra left for spare budget.

**Who reads.** Start clarity reviewers with each group's technical reviewers, one per two or three chapters. Each reads as the owner will: a frontend engineer with 8 years of experience, new to backend, reading the book in order. Clarity reviewers report and never edit. For each finding they give:

- the heading and opening words;
- the word or passage;
- what a reader wouldn't understand;
- a proposed fix: a definition, a link with its URL, or the added explanation.

**What they look for.**

1. **Obscure words.** Every term of art, acronym, tool name or piece of jargon must either be defined in plain words where the book first uses it, or link to a page that explains it.
   - Examples: fsync, quorum, idempotent, p99, write-ahead log, backpressure, logit, embedding, MVCC.
   - A term defined in an earlier chapter counts as defined. If that was long ago (another part) or it's easy to forget, add a short reminder or a pointer ("the write-ahead log from Chapter 16").
   - Spell out acronyms at first use.
   - Explain code names used in prose (a function, a flag, a header).
   - Words a frontend engineer already knows (HTTP methods and status codes, JSON, promises, the DOM) need nothing.
2. **Too thin.** Look for any place where the text:
   - states a result without the why;
   - skips a step of reasoning;
   - gives one sentence to an idea that needs a paragraph and an example;
   - names an option without explaining it;
   - leans on DDIA or another source instead of explaining it itself.

   Explain more: add the missing step, a concrete example with numbers, a comparison with something from frontend work where it truly fits, or a small table.

**How to fix.**

- **Check every definition and explanation** against primary sources (RFCs, official docs, the papers) before it goes in.
- **Check every new link:** it must load with its page's real title. Remember AGENTS.md's note on AlgoMaster pages that answer 200 with "404 - Page Not Found". Prefer the book's own sources: AlgoMaster, the official docs, MDN, RFCs.
- **Define a word where it first appears:** in the same sentence, or the next one. The book has no glossary, and adding one would be a structure change to ask the owner about first. A term several chapters use is defined once, at its first use, and later chapters point back to it.
- **Add what's missing; don't restate what's there.** Keep the book's style: plain words, one idea per sentence, sentences around 30 words and never over 50.
- **No spoilers:** nothing that gives away a lab's solution, a Check answer outside its toggle, or a Hard problem's answer.
- **The structure stays.** Don't move sections or rename headings.
- **Hours:** if the added text makes a chapter longer than its week's estimate allows, show the owner the exact timeline edits and wait.
- **Doc first, then `book/`,** checked as for any other fix. Each chapter's ERRATA row also says how many terms were defined or linked and how many passages were expanded, with the worst examples.

## ARM runs: mindful, never overused

Part VII's labs must pass on the owner's M1, an ARM processor. ARM may reorder memory accesses that x86 never does, so code with a missing barrier or lock can pass here and fail there. The sandbox is x86, and QEMU emulation can't show ARM's reorderings. So the real ARM check is GitHub's arm64 runner, through `.github/workflows/part7-arm.yml`.

**You may start it without asking.** The owner's standing approval of 2026-12-22 says: "you can, you are writing a book, you might even need to do it multiple times. just be cautious. even audit might require it to run. dont wait for me to allow in such case. but use the resource wisely". For this audit the owner added: run it mindfully, and don't overuse or abuse it.

**Why it's limited.** The repo is private, so every arm64 minute counts against the owner's GitHub plan (about $12 a month of Actions on the Free plan). A run of one lab with 3 repeats and its mutants takes a few minutes to tens of minutes; Chapter 58's jcstress makes it the slowest.

**Rules:**

- **Run only where ARM can tell you something x86 can't:**
  - a fix to Chapter 58's `SpscRing`, its barrier check or jcstress tests;
  - a fix that adds, drops or moves a lock, a `volatile` or an atomic in 58, 60 or 61;
  - a change to the shared race check;
  - the arm mutants (`arm-mutants.py` on `reference-solutions`, for 58, 60 and 61) after the tests change.

  A text fix, a fix to Chapter 56, 57 or 59, or a test of single-threaded logic needs no ARM run.
- **Batch the changes.** One run per lab per group, after all of that group's fixes to the lab are in and pass on x86: never one per edit, and never "just to see".
- **Keep repeats small:** `repeat` 3, as the audit used. Never more than 5 without a reason you can state.
- **Never rerun a failure blindly.** Read the log, reproduce the failure on x86 if you can (jcstress, the deterministic barrier and race checks), fix, check on x86, and only then run on ARM again. Two failed runs in a row of the same lab: stop and tell the owner.
- **One run at a time,** never while another session's run is going (list the runs first).
- **How:**
  - dispatch for the reference with `gh api -X POST repos/lohitakshtrehan/backend-journey/actions/workflows/part7-arm.yml/dispatches -f ref=reference-solutions -f 'inputs[lab]=solutions/labs/chNN-...' -f 'inputs[repeat]=3'`, after pushing;
  - follow the run with `gh api` (`tools/arm-test.sh` shows the calls), and read its summary and the CAUGHT and ACCEPTED lines;
  - a starter on `main` fails by design: never run one.
- **Budget for at most about six ARM runs in the whole audit,** about two per lab in Group A. Group B and C should need none. If more seem needed, ask the owner first.
- **Record every run in ERRATA:** its run id, lab, repeats, result, and the mutants caught on ARM. Do this whether it passed or failed.

## The budget

The owner's weekly allowance is limited, and the other audits draw on it too. Before each group, and before starting a fresh round of reviewers, ask the owner to check `/usage` if you can't see it, and stop between groups when the allowance runs low. Keep `prompts/audit-part-7-progress.md` current, so a later session can pick up exactly where this one stopped.

Spend the budget on finding and fixing, not on repeating work:

- Reviewers read the earlier ERRATA rows first, and don't report what's already fixed or recorded as equivalent.
- Keep the main session's own reading small, and let reviewers and fix agents carry the long runs.
- Chapter 58 is heavy: jcstress runs in its default `mvn test`, and Fray downloads a JDK 25. Pass `-Dplugin.jdkPath=` to an unpacked JDK 25 shared by every copy, and give reviewers short jcstress modes where the check allows.
- Never time anything, or judge a timing test, while reviewers or mutant runs load the machine: the first audit saw `RingTest` time out at a load average of 32.

## What this audit can't close

ERRATA's "Not yet verified" section lists what needs the owner's Mac: the installs, the labs on the M1 itself, and Chapter 58's two processes on macOS. The ARM workflow is Linux on arm64, not macOS. Don't count these as findings.

## How to run it

1. **Set up the sandbox:**
   - Java 21 and Maven 3.9.11 (at `/opt/maven`), plus Maven 3.10.3 unpacked from Maven Central;
   - a JDK 25 for Fray (`<scratchpad>/fray-jdk25`, copied from a first run's `target/fray`);
   - herd7 for the litmus tests;
   - `reference-solutions` checked out in a worktree.
2. **Take a baseline.** For each chapter in the group:
   - check the counts AGENTS.md lists: each starter fails as listed, each step passes its count (with `tools/stub_java.py --through N`; follow-ups copied in as the chapter says), and each reference passes;
   - run each reference plain, twice in random order (56 with JUnit's random orderers, the others with `-Dsurefire.runOrder=random`) and once with Maven 3.10.3;
   - for Chapter 58, also run `mvn test -Pfray`.
3. **Start fresh reviewers in parallel,** one per chapter or two:
   - in group A: 58 alone, 60 alone, 61 alone, plus one reviewer for the three race-check copies as one;
   - in group B: 59 with 57;
   - in group C: 56 with the Part VII page.

   Give each:
   - the chapter's `book/` file, its starter and its reference;
   - a scratch folder of its own;
   - for Chapter 58, the shared JDK 25 path.

   Tell each to:
   - read the chapter's earlier ERRATA rows;
   - write wrong implementations, and report every one the tests accept (each must compile, run through `tools/mutate_java.py`);
   - recheck every mutant the earlier reviews kept as equivalent, alternative or nearly equivalent;
   - for 58, 60 and 61, write lock-, barrier- and ordering-dropping mutants and judge them without the race and barrier checks too (as `arm-mutants.py` does), so the ARM run has something to measure;
   - check the chapter's claims against its code and primary sources (the JLS, the JEPs, the Javadoc, Refactoring.Guru, the cited papers);
   - reproduce its Break its.

   Reviewers report, never edit, and never start ARM runs.
4. **Reproduce every finding yourself** before fixing it.
   - Fix in staged copies of the reference, then copy into `reference-solutions`.
   - Remake the starter with `tools/stub_java.py` (`--drop-imports` only for Chapters 59 to 61).
   - Commit the follow-ups' references on their own, as the labs' history does, so `git diff` still measures each follow-up.
   - A fix to the shared race check goes into all three copies.
5. **Close every wrong implementation the tests accept** unless it's equivalent to the reference, and rerun the reviewers' lists on the fixed code. A concurrency bug must fail on every run: make it deterministic with the labs' rewriting checks (`Rewritten`, `RaceInstrument`, `Trace`, `Race.noisy`, `pauseAfterInterrupt`), not by repeating a test. Record the equivalent ones and why. Keep each count if you can, with stronger checks; if a count must change, recount it everywhere it appears.
6. **Doc first, then `book/`.** Change the chapter in the Claude Doc, export the tab, run `tools/postprocess_book.py`, and check it with `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`. Quoted starter and spec code changes through `tools/doc_code_ops.py`; the facades' Javadoc is the spec the chapters quote.
7. **Rerun everything the group touched:**
   - every starter, step and follow-up count;
   - each reference plain, in random order twice and with Maven 3.10.3, and Fray for 58;
   - every Break it, with its message quoted from the run;
   - then the ARM runs the rules above allow.
8. **Record it.**
   - In ERRATA: a Corrections row per chapter marked "second Part VII audit" (with its clarity counts), each ARM run, and at the end a section "Part VII, audited again on <date>", saying what ran and which chapters were done and which weren't.
   - In AGENTS.md: the labs' descriptions where the code changed, the counts if any changed, and the Progress section.
9. **Commit each chapter as it's finished:**
   - on a `claude/<topic>` branch; fast-forward `main` and push both; push `reference-solutions` separately;
   - end each commit message with the attribution lines from the session's system reminder;
   - never merge `reference-solutions` into `main`, and never commit a solution (or an `arm-mutants.py`) to `main`.

## The pictures

Chapters gained interactive pictures on 2026-12-25 (`prompts/visuals-plan-parts-3-7.md`; widget ids in AGENTS.md's tab list; the owner chose to build them before this audit). Each reviewer checks them with the chapter: every label, number and order of events against the text and the code, in every state, with `tools/widget_shots.mjs`. When a fix changes a fact a picture shows, change the picture in the same commit, and its image in `book/images/`. Known: Chapter 56's skipped-call picture (`1117c684-3335`) sets its code font as an attribute, which the doc ignores. Set it in `style`, as Chapter 45's schema picture does since 2026-12-26, then rebuild its page and image.

## Standing rules (the owner's)

- **No copyrighted extracts, no Google internals, no secrets,** and the owner's email nowhere, though the repo is private now.
- **Ask first** before changing the book's structure, plan, numbering or timeline, or an earlier chapter's behavior: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Be honest.** Never say something works unless it ran; label estimates as approximate; record what wasn't verified in ERRATA.
- **Do the better fix,** even when it takes longer, rather than explaining a known weakness away.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **No pull requests** unless the owner asks. This session's GitHub connection can't delete remote branches: ask the owner to.

## At the end

Report to the owner in plain words:

- which groups were done;
- the worst findings and how each was fixed;
- what the tests now catch that they didn't;
- how many terms were defined or linked and how many passages were expanded in each chapter, with examples;
- each ARM run, with its result;
- what was left and why;
- the budget used.

Ask about any decision a finding raised, each with a recommendation.
