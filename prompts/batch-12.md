# Master prompt: batch 12, Part VII's page and Chapters 55 to 57

Written 2026-12-22, at the end of the session that wrote batch 11, audited Part VI and planned Part VII with the owner. Paste this whole prompt into a new session of the `LohitakshTrehan/backend-journey` repository, or say "Read `prompts/batch-12.md` and do it". Part VII cites no DDIA, so no PDF upload is needed.

## 1. Who you're working for, and what this is

- **The owner** is an L5 frontend engineer at Google with 8 years of frontend experience, new to backend, working toward L6 by owning features across the whole stack. They study 6 to 8 hours a week, starting Monday 2027-01-04, on an M1 MacBook Air (16 GB, ARM). They want practical depth: build it, break it, explain it, then use it at work.
- **The book**, *From the Browser Down*, is a living Claude Doc: https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD (doc id `3b674196-58d5-43f7-9959-ec5bbd267c54`). You write and edit it with the Claude Docs connector, then export each changed tab to `book/` in the repo. Never edit `book/` by hand alone.
- **The repo** holds the exported book (`book/`), the labs (`labs/`, `notes-app/`, `starters/`), the owner's notes (`notes/`), tools (`tools/`) and prompts (`prompts/`). It is **public**.
- **State on 2026-12-22:** Parts I to VI (Chapters 1 to 54) are written, reviewed and audited. Part VI's audit finished this day (ERRATA's rows marked "Part VI audit" and its "Part VI, audited" section). Part VII (Chapters 55 to 60, optional, low-level design in detail) is planned and unwritten. You write its first half.

## 2. Read first

1. `CLAUDE.md`, all of it. It loads automatically, but read it as a document, not a summary. It holds the chapter format, the verification standard, the doc connector's pitfalls, every decision, the promises earlier chapters make, and the contracts of every lab. This batch's decision is **"Part VII's plan" (2026-12-22)**, the first entry under Decisions, with its sub-bullet **"ARM rigor"**.
2. `book/ERRATA.md`: its rows marked "Part VI audit" (what reviewers found; the same mistakes are easy to repeat in a new language), its "Part VI, audited" section, and its "Not yet verified" section's shape.
3. `book/00-start-here.md` (contents rows 55 to 60, the timeline table, the Lab setup table, the Companions table).
4. `book/part-2-backend-toolkit/14-designing-code.md` and `labs/ch14-machine-coding/`: Chapter 14 already taught SOLID's basics, composition, an LRU cache, a promise task pool and the event loop, in Node. Part VII builds on it and must not repeat it. Chapter 14 promises: "Chapter 55 covers all five" SOLID principles.
5. `book/part-6-ml-foundations/README.md`: the model for Part VII's page.
6. Chapters 27 (rate limiter), 32 (notifications) and 33 (bookings): 56 and 57 echo them, and batch 13 echoes 27, 33 and 34.
7. `prompts/batch-11.md`: the last batch prompt, for how a batch ran.

## 3. Branches and git

- **Your branch:** the session's system prompt names a `claude/...` branch. Commit there, fast-forward `main` to it, and push both: `git push -u origin <branch> && git push origin <branch>:main`. The owner approved this workflow. Push only to your branch, `main` and `reference-solutions`.
- **`reference-solutions`** holds a working reference for every lab. **Never merge it into `main`**, and never commit solutions to `main`. Work on it in a separate worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Its `solutions/labs/<lab>/` mirrors `labs/<lab>/` with the learner's code filled in; `solutions/README.md` explains how to run them; `solutions/sandbox-batch11/` holds earlier sandbox checks.
- **Old branches** waiting for the owner to delete (this connection can't delete remote branches; don't touch them): `claude/ai-after-part-4`, `claude/chapters-6-7`, `claude/docker-notes`, `claude/lab-paths`, `claude/memory-update`, `claude/part2-prep`, `claude/project-brief`, `claude/loving-heisenberg-pzzkbl`, `claude/optimistic-thompson-33296j`, `claude/beautiful-cori-yuav6j`, `claude/stoic-archimedes-u3s14e`, and `claude/inspiring-cori-wgy6a4` (the session that wrote this prompt) once it ends. All are merged. `CLAUDE.md`'s "Pending for the owner" keeps this list.
- **Commits:** end each message with the attribution lines your own session's system reminder gives, and no model identifier anywhere in a commit. A message with double quotes breaks a `-m` or heredoc in shell: write it to a file and `git commit -F <file>`. No pull requests unless the owner asks. If a push is rejected for commits you lack, fetch and merge, never force.

## 4. Standing rules (the owner's)

- **The repo is public.** No copyrighted extracts (no book chapters, no DDIA), no Google internals (system names, dashboards, bugs, people), no secrets, and the owner's email nowhere. `notes/work-log.md` entries stay general: the kind of work and the role of who saw it.
- **Sandbox workarounds never go into the book:** the proxy's `JAVA_TOOL_OPTIONS`, proxy CA certificates, `NODE_USE_ENV_PROXY`, mirror image names, CPU wheel indexes.
- **Chapters are independent.** Part VII's labs are standalone Maven projects in `labs/`; nothing in `notes-app/` or an earlier lab changes. Where a chapter echoes an earlier one, say so and write the Java version in the lab.
- **Ask first** before changing the book's structure, plan, numbering or timeline: show the exact edits and wait. Small fixes the owner asked for can go straight in. Ask before anything destructive, and **never `rm -rf` a path built from a shell variable**.
- **Doc first, then `book/`**, and both stay in sync.
- **Be honest.** Never say something works unless it ran. Label estimates approximate. Record what wasn't verified in ERRATA.
- **Do the better fix**, even when it takes more effort: close every wrong implementation the tests accept unless it's equivalent to the reference, in the learner's code and in the chapter's complete code alike.
- **Stop and ask at real decision points**: explain the options in plain words, recommend one, and wait. If the owner says "wait, I have questions", do nothing until they've asked them.
- Write in batches; **commit and push each chapter as it's finished** (doc, lab, reference, export), so a hard stop loses little.

## 5. What is decided for Part VII

From "Part VII's plan" in `CLAUDE.md` (owner's choices on 2026-12-22):

- **Java 21** for all six labs. One Maven project per lab, JUnit 5, `mvn -q test` from the lab's folder. Pin every plugin and dependency version, checked against Maven Central on the day. The owner's Mac has Homebrew's `openjdk@21` (Start here's Lab setup installs it for Chapters 22 and 23); add Maven to the Lab setup table (`brew install maven`) and Part VII to the Java row's "first used" column, with the owner's OK on the wording.
- **Timeline:** 55 is week 75 (6 to 8 hours), 56 week 76 (6 to 8), 57 weeks 77 and 78 (12 to 16), then batch 13's 58, 59 and 60 in weeks 79, 80 and 81. Part VII is weeks 75 to 81, 42 to 56 hours, ending Jul 23, 2028. Start here and its roadmap already say so. If 55's Java ramp-up runs over, show the owner the exact timeline edits and wait.
- **Every lesson starts from what a frontend engineer knows** (TypeScript classes and interfaces, React components, event emitters, promises) and **explains each option it names** with an example and its pros and cons.
- **Batches:** batch 12 is Part VII's page and Chapters 55 to 57; batch 13 is 58 to 60 (`prompts/batch-13.md` exists; don't start it).
- **The labs:**
  - **55, Objects, interfaces and SOLID:** a TypeScript-to-Java table first (classes, interfaces, records, enums, sealed interfaces and pattern matching in `switch`, generics and type erasure, checked and unchecked exceptions, `Optional`, streams, `equals` and `hashCode`, packages and visibility), as Chapter 48's Python table did for Python. Then a tangled order processor (one class mixing pricing, discounts, tax, persistence and email): pin its behavior with characterization tests first, split it behind interfaces, then add a tax rule as a new class without editing the old ones. ArchUnit tests check the dependencies (pricing never depends on email; nothing depends on a concrete store). The lesson covers all five SOLID principles (Chapter 14's promise) and composition against inheritance, with when each pays.
  - **56, Design patterns that earn their place:** a notification sender built with strategy (the channel), observer (events that trigger sends) and decorator (retry, rate limit, quiet hours wrapped around a sender), plus a factory or a builder where construction needs it. The lesson names the creational, structural and behavioral families and says when each pattern does not pay; it echoes Chapter 32's dispatcher. The tests drive the behavior, and a follow-up adds a channel or a decorator without editing the others.
  - **57, Concurrency for machine coding** (two weeks): **week 1:** threads, `synchronized`, `ReentrantLock` and `Condition`, a bounded blocking queue (producer-consumer), a fixed thread pool with graceful shutdown (`shutdown`, `awaitTermination`, `shutdownNow`) and a rejection policy, tested under load with many producers and consumers; a deadlock to find (lock ordering) and one to cause; virtual threads compared with platform threads on blocking work. **Week 2:** the Java memory model (happens-before, `volatile`, final fields, safe publication, `VarHandle` access modes: plain, opaque, acquire and release, volatile), then a single-producer single-consumer ring buffer in a memory-mapped file (`FileChannel.map`) shared by two JVM processes, its indexes published with release and read with acquire, tested by starting a second JVM from the test. This keeps the 2026-12-17 promise (memory shared between processes, `mmap`, memory ordering), citing AlgoMaster Operating Systems' [Shared Memory](https://algomaster.io/learn/operating-systems/shared-memory), [mmap and Memory-Mapped Files](https://algomaster.io/learn/operating-systems/mmap-and-memory-mapped-files) and [Memory Ordering, Barriers, and False Sharing](https://algomaster.io/learn/operating-systems/memory-ordering-and-false-sharing).
- **The Part VII page:** as Part VI's: its chapter table (mention chips for written chapters), weeks and hours from Start here, the milestone (each machine-coding build done in its time and scored by the rubric), and how Part VII builds on Chapter 14.

## 6. ARM rigor (the owner asked for it explicitly)

The owner said: "test it rigorously so nothing fails in arm. do arm emulating if that helps". Their M1 is ARM, whose weak memory ordering can break code that this sandbox's x86 hides (x86 never reorders two loads or two stores; ARM does). The goal: nothing in Part VII fails on ARM, and every wrong implementation that drops a barrier or a lock is caught.

1. **Real ARM in CI** (owner approved, 2026-12-22: "Yes, add the arm64 workflow"): a GitHub Actions workflow on `reference-solutions` (not `main`, whose starters fail by design), on GitHub's free arm64 Linux runners (`ubuntu-24.04-arm`; the repo is public; check the label and the free tier on the day). It runs every Part VII reference suite many times (say 50 for 57's), jcstress in a stress mode, and 57's barrier mutants, reporting which are caught. Pushing under `.github/workflows/` needs a token with workflow permission, and this proxy blocks some Actions paths (`actions/permissions` answered 403 on 2026-12-22; listing runs answered, with 0 runs): try, and if blocked, give the owner the file to add and ask for the run's results. Record what ran where.
2. **Model checking:** install herdtools7 (`herd7`, through `opam`; check it builds here) and write litmus tests of the ring buffer's protocol in AArch64 form: plain stores and loads must allow the bad outcome (a consumer reading a slot before its data), release stores and acquire loads must forbid it. Quote herd7's results as the sandbox's.
3. **jcstress in the sandbox** catches the JIT's reorderings and x86's one reordering (a store followed by a load), not ARM's. Use it for what it can show, and say which results need ARM.
4. **Deterministic checks:** a wrong implementation that drops an acquire or a release may pass a stress test on x86. Add a test that fails on any machine when the required accesses are missing (for example, read the class's bytecode with ASM, a test dependency, for the `VarHandle` access modes the protocol needs), and explain in the chapter why both kinds of test exist.
5. **Emulation:** QEMU runs ARM code on the x86 host with the host's ordering, so ARM's reorderings never appear. If time allows, show it with one litmus test run natively and under `qemu-aarch64` (both show no reordering), and record it in ERRATA; never rely on it.
6. The owner's own Mac run stays the last check. ERRATA says which results came from GitHub's ARM runners, which from herd7, and which only from x86.

## 7. Choices to bring to the owner (before writing that chapter's lab)

Recommend one in plain words, with the reason, and wait:

1. **55:** the tangled class's domain. Recommend an online shop's order processor (money in cents, as Chapter 34 taught; discounts and tax rules that change often, so the open-closed principle has a real job).
2. **57:** whether a lock-free multi-producer queue (compare-and-set) is in the lab or a Hard problem. Recommend a Hard problem: the single-producer ring buffer across processes already carries week 2.
3. **57:** whether jcstress runs in the learner's default `mvn test`. Recommend no: a run takes minutes, so it's a Maven profile the chapter tells the learner to run, and CI runs it on ARM.
4. **The ARM workflow's triggers:** recommend a push to `reference-solutions` that touches a Part VII lab, plus a manual run.

## 8. The chapter format (from `CLAUDE.md`)

Every chapter, in this order: **Lead** (one or two sentences); **Lesson** (from the frontend, tables for comparisons, a diagram where the shape matters, every concept in the book's own words); **Read alongside** ("Core, this week", then "Go deeper": AlgoMaster lessons with URLs, Jordan has no life videos, free sources, every link checked; Part VII has no DDIA); **Lab** (a starter and tests: the starter fails, the reference passes; step counts stated); **Break it** (three or four deliberate failures, each with the exact error the learner sees); **Check** (five questions, answers in `<details>` toggles whose summary is exactly `Answer`); **Hard problems** (four or five, each with "Done when", reasoning answers in toggles; AlgoMaster interview sets where they fit); **Write-up** (`notes/chNN.md`) and **At work** (a task at the owner's job, logged in `notes/work-log.md` in general terms only). Hints are toggles with the summary `Hint N: ...`.

Style: plain words, one idea per sentence, sentences aimed at 30 words and never over 50 (`python3 tools/sentence_lengths.py`), specifics over adjectives, US spelling, straight quotes.

## 9. Verification standard (from `CLAUDE.md`, plus Java)

- **Run every lab:** the starter fails the counts the chapter states, each step passes what it says, the reference passes all, also in random order twice (JUnit 5's `MethodOrderer.Random` and class order through `junit-platform.properties`). Record the counts in `CLAUDE.md` with the others.
- **Reproduce every Break it error and every number quoted.** Every number the text quotes must be printed by a command the learner can run, rerun after the last code change.
- **Timing:** on a quiet machine only (never beside reviewers or mutant runs), warmed up, the thread count stated, ranges over three or more runs. Java's JIT needs warm-up: use JMH for anything the text compares by speed, or say why not.
- **Concurrency tests:** every test that starts threads or processes has a timeout (`assertTimeoutPreemptively`, or Surefire's per-test timeout) and cleans up in `@AfterEach`, so a bug fails with a message instead of hanging. A correct implementation passes every run: run each concurrent suite many times before trusting it.
- **Starters and mutants:** write `tools/stub_java.py` (a starter from the reference: each method the learner writes carries a marker such as `// learner: Step 3`, and its body becomes `throw new UnsupportedOperationException("name: not written yet (Step 3)");`) and `tools/mutate_java.py` (copy the lab, apply one replacement, require `mvn -q -o compile` to succeed, then run the tests with a timeout; a mutant that doesn't compile proves nothing), on the model of `tools/stub_py.py` and `tools/mutate_py.py`. PIT (`pitest-maven`) is a cross-check. Mutation-test your own lab before the review and close what it finds.
- **Processes:** 57's two-JVM test starts the second JVM with `ProcessBuilder` from the test's own classpath, with a timeout, kills it in `@AfterEach`, and keeps the memory-mapped file in a JUnit `@TempDir`. Durable writes sync to disk (`MappedByteBuffer.force()`), as Chapter 52's `write_atomically` synced its file and folder.
- **Links:** every link's status and title (AlgoMaster's 404 pages can answer 200 with the title "404 - Page Not Found"). YouTube through oEmbed, about 2 seconds apart (standing approval), never the watch pages.
- **Fresh reviews before calling the batch done:** one technical reviewer per chapter, in parallel (each with its own lab copy and a work folder, writing wrong implementations in the learner's code and the complete code, checking each compiles, rerunning every experiment and Break it; 57's also writes barrier mutants for the ARM workflow), and one reading reviewer for the Part page and the three chapters. Reviewers report and never edit. Reproduce every finding yourself before fixing it, log it in ERRATA, and re-run every accepted wrong implementation on the final code until only equivalent ones pass.
- **ERRATA:** the Corrections table is newest first (rows like `| 2026-12-23 | Chapter 55 (batch 12 review) | ... |`); add a "Verified before publishing" section `### Chapters 55 to 57 (batch 12), on <date>`, and a "Not yet verified" bullet per chapter (anything on the Mac, ARM results not from real ARM).

## 10. The sandbox

- **Java:** JDK 21 (`javac`), Maven 3.9.11 at `/opt/maven` (Gradle exists too; use Maven); Maven Central answers through the proxy. A check on 2026-12-22 fetched JUnit 5.13.4 and Surefire 3.5.3 and ran a test.
- **The machine is x86, 4 cores.** A session restart stops background processes. Start long runs in the background with the longest timeout, and don't run anything heavy beside a timing run.
- **The scratchpad** is your working folder (lab copies, drafts, exports, reviewer folders); the `postgres` user can't read it, but Part VII needs no Postgres.
- **GitHub:** only `gh api` (REST) works; some Actions paths are blocked; you can't delete branches.

## 11. The Claude Docs connector (the pitfalls that cost time; `CLAUDE.md` lists them all)

- **Read the guide** before the first edit: `guide(["topic.index"])`, then `topic.tabs`, `topic.editing` and `topic.diagram` as needed.
- **Tab ids:** Start here tab `5c684b03-a4dd` (body `84f201bc-58c4`), Part VI tab `7b116e8b-e0c0` (order `b6`, body `162590c3-49ae`), Chapter 14 tab `8eec59cd-71a2` (body `ce4f374a-f407`), the roadmap widget `eb3f50e0-50f5`, the Status enum `1f5c225b-2075`. **The Part VII tab gets order `b7`**; its chapters nest under it with orders `b55`, `b56`, `b57`. Record every new tab and body id in `CLAUDE.md`.
- **Writing a chapter:** draft it in the scratchpad with `@@QUOTE path@@` (or `@@QUOTE path from "A" to "B"@@`) lines for code from the lab and `@@DIAGRAM name@@`; render it with `tools/render_draft.py`; create the tab with the title, the lead and one `pending` block per group of sections; fill each with `tools/fill_payload.py RENDERED GROUP PENDING_ID [--diagram NODE_ID CAPTION]`. Then export (markdown), `python3 tools/postprocess_book.py EXPORT book/<path>.md` (the destination must sit under a folder named `book`), and diff against the rendered draft.
- **Edits after that:** `tools/doc_edits.py BOOK.md EDITS.py EXPECTED.md OPS.json` builds find-and-replace ops and the expected export; `tools/doc_code_ops.py` builds ops for changed quoted code. After each export: diff against the expected text, `python3 tools/check_quotes.py --partial CHAPTER.md labs/<lab>`, `git diff -U0 book | python3 tools/curly_quotes.py -`, and `python3 tools/sentence_lengths.py`.
- **Finds:** at most 1,024 characters, case-insensitive (add `"nth"` for a repeat), no table pipes or list markers; a markdown replace across bold drops the bold unless repeated; escape quotes in markdown replacements (`\'`, `\"`), or they come back curly; inline code can't hold `$` or a backtick. **A table cell with a number that repeats elsewhere needs a whole-table replace**, with `"ifHash"` and `"ifRev"` on the op itself, beside `target`, from a `read` with `{"kind":"search","text":"..."}`. At most 64 ops an update; if one op is refused, none applies.
- **Diagrams:** a widget node (`create`, engine `widget`, parent the tab's file), embedded with an `embed` block; every typed `<text>` needs a literal `data-claude-text-id`; never use `top` as a name; screenshot it (`read` with `{"kind":"screenshot"}`), copy the PNG to `book/images/`, and add it to `DIAGRAMS` in `tools/postprocess_book.py`. New tab names that other tabs link to go in its `LINKS`.

## 12. Lessons from Part VI's audit (apply them while writing)

- Every number in the text must come from a run the learner can repeat; two experiments that measure the same thing must use the same conditions (Chapter 54's drift and serve experiments disagreed because one ran at the cutoff's time).
- Complete code the chapter relies on needs tests too: reviewers found a rebuild that lost data, a save that left a mixed artifact set, and an endpoint that crashed with nothing to report.
- Durable writes sync the file and its folder, and a failed write removes its temporary file.
- A test helper that wraps a class must still work when the code under test configures it first.
- A docstring (here, a Javadoc) the chapter quotes must state every requirement its tests check.
- Break it counts: run the whole suite and count every test that fails, not just the first.
- Hard problem answers that quote a run must be rerun; one in Chapter 54 didn't reproduce (0.069 became 0.028, 10% became 0%).

## 13. Readings to place (check each before citing)

- **AlgoMaster** (paths from its sitemap on 2026-12-22; check each title): the Low-Level Design course, `https://algomaster.io/learn/low-level-design/<lesson>`, with lessons such as `15-must-know-oop-concepts`, `classes-and-objects`, `interfaces`, `encapsulation`, `abstraction`, `inheritance`, `polymorphism`, `association`, `aggregation`, `composition`, `coupling-and-cohesion`, `composing-objects`, `dry`, `kiss`, `yagni`, `lod`, `srp`, `ocp`, `lsp`, `isp`, `dip`, `class-diagram`, `sequence-diagram`, `design-patterns`, each pattern by name (`singleton`, `builder`, `strategy`, `observer`, `decorator`, `command`, `state`, `template-method`, `chain-of-responsibility`, and more), `dependency-injection`, `thread-pool`, `producer-consumer`, `handling-concurrency`, `writing-clean-code`, `choosing-design-patterns`, `design-notification-system`; the Concurrency Interview course, `https://algomaster.io/learn/concurrency-interview/<lesson>`, with `java-creating-threads`, `java-memory-model`, `java-synchronized-vs-reentrantlock`, `java-util-concurrent-package-tour`, `java-virtual-threads`, `race-conditions-and-critical-sections`, `mutex`, `semaphores`, `condition-variables`, `read-write-locks`, `deadlock`, `livelock`, `starvation`, `lost-signal`, `spurious-wakeups`, `compare-and-swap`, `atomic-operations`, `thread-pool-pattern`, `producer-consumer-pattern`, `bounded-buffer`, `design-thread-safe-blocking-queue`, `design-lock-free-queue`; and the practice problems at `https://algomaster.io/practice/low-level-design/<problem>` (refactoring exercises such as `refactor-order-processing` fit 55; pattern exercises such as `design-newsletter-publisher` and `implement-pizza-topping-decorators` fit 56).
- **Jordan has no life's LLD playlist** (live by oEmbed on 2026-12-22): TicTacToe `Mw0fHf7d-38` and Cache `9wJgeze4esA` fit 55 and 56. Elevator, Parking Garage, Limit Order Book and Air Traffic Controller are batch 13's.
- **Free:** Refactoring.Guru's design-pattern and refactoring catalogs (55, 56); characterization tests, as Michael Feathers describes them in free articles (55); ArchUnit's user guide (55); Oracle's Java tutorials on concurrency (57); the Java Language Specification, chapter 17.4, the memory model (57); Doug Lea's "Using JDK 9 Memory Order Modes" (57); Aleksey Shipilev's "Java Memory Model Pragmatics" and the jcstress samples (57); herdtools7's documentation (57). Paid books (*Java Concurrency in Practice*, *Effective Java*, *Head First Design Patterns*) may go in Go deeper, labeled paid.
- **Start here's rows 55 to 57** say "AlgoMaster LLD: ..." loosely: replace them with the lessons each chapter cites, as batch 10 did for rows 48 to 51.

## 14. Tabs, folders and indexes

- **Folders:** `book/part-7-low-level-design/` (`README.md` for the Part page, `55-...md` to `57-...md`, titles from Start here's rows), `labs/ch55-solid/`, `labs/ch56-patterns/`, `labs/ch57-concurrency/` (adjust if a title suggests a better name), `solutions/labs/<same>/` on `reference-solutions`, and the ARM workflow on `reference-solutions`.
- **Indexes to update:** the Part VII page; Start here's "Written so far" line, labs paragraph, Lab setup (Maven) and rows 55 to 57; `book/README.md` (contents, and its "not written yet" line); the root `README.md` (progress and Layout); `labs/README.md`; `solutions/README.md`; `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py`; and `CLAUDE.md` (tab and body ids, starting-state counts, test counts, Progress, a contract line per lab, the promises these chapters make about batch 13, the Java tooling under the verification standard, and pitfalls you hit).

## 15. Order of work

1. Read as section 2 says. Confirm your branch, set up the `reference-solutions` worktree, and check `git status` is clean.
2. Set up: pick and pin Maven, JUnit, ArchUnit, jcstress, ASM and PIT versions; write `tools/stub_java.py` and `tools/mutate_java.py`; install herdtools7; add the ARM workflow (section 6). Check AlgoMaster's lessons and the free sources. Bring section 7's choices to the owner. Report any blocker before writing around it.
3. The Part VII page, then each chapter in order: the lab first (reference, tests, starter; the starter fails, each step passes what it should, the reference passes, also in random order), your own mutants, the ARM runs, the experiments, then the draft, the doc tab, the export and its checks, then commit and push (your branch, then `main`, then `reference-solutions`).
4. Every index (section 14).
5. The reviews (section 9).
6. A final report: what ran and passed, where (x86, GitHub's ARM runners, herd7), what wasn't verified (anything on the Mac), and what's pending for the owner. Then point to `prompts/batch-13.md` and wait.

## 16. Usage limits and resuming

The owner watches a weekly usage limit. Keep `prompts/batch-12-progress.md` as a checklist (setup; each chapter's lab, ARM runs, doc, export, commit; the indexes; the reviews), updated and pushed as items finish, so a stop at any point resumes from it.

## 17. Waiting on the owner (not blocking)

- If the session can't push the ARM workflow or read its results, the owner adds the file and pastes back the run's summary.
- Delete the old branches in section 3.
- Run Start here's Lab setup and Chapter 1's lab on the Mac before 2027-01-04; nothing in the book has run on a Mac yet.
