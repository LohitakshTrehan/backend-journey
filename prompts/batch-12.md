# Master prompt: batch 12, Part VII's page and Chapters 55 to 57

Written 2026-12-22, at the end of the session that wrote batch 11, audited Part VI and planned Part VII with the owner. Paste it into a new session, or say "Read `prompts/batch-12.md` and do it". Part VII cites no DDIA, so no PDF upload is needed.

## The job

Write batch 12 of *From the Browser Down* completely: the Part VII page and Chapters 55 to 57, the first half of Part VII (low-level design in detail, optional). "Completely" means, for each chapter, the doc tab, the lab (starter and tests), the reference solution on `reference-solutions`, the export to `book/`, ERRATA and `CLAUDE.md`. Commit and push each chapter once it is finished, so a hard stop loses little. Then run the batch's reviews and fix what they find, and hand over to batch 13 (`prompts/batch-13.md`).

Read `CLAUDE.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, and every decision; this batch's is "Part VII's plan" (2026-12-22), with its ARM rigor. Read ERRATA's rows marked "Part VI audit" too: they list what reviewers found in Part VI, and the same kinds of mistake are easy to repeat in a new language. This prompt adds what `CLAUDE.md` doesn't hold.

## Standing rules (the owner's, unchanged)

- **The repo is public.** No copyrighted extracts, no Google internals (system names, dashboards, bugs, people), no secrets, and the owner's email nowhere. Sandbox workarounds (the proxy's `JAVA_TOOL_OPTIONS`, proxy CA certificates, mirror image names) never go into the book.
- **Chapters are independent.** Part VII's labs are standalone Maven projects in `labs/`; nothing in `notes-app/` or earlier labs changes. Where a chapter echoes an earlier one (Chapter 27's buckets, 32's dispatcher, 33's holds, 34's money), say so and write the Java version in the lab.
- **Ask first** before changing the book's structure, plan, numbering or timeline: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Doc first, then `book/`.** Never hand-edit `book/` alone.
- **No pull requests** unless the owner asks. **Never merge `reference-solutions` into `main`.** Never commit solutions to `main`.
- **Be honest.** Never say something works unless it ran; label estimates approximate; record what wasn't verified in ERRATA.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **Do the better fix**, even when it takes more effort: close every wrong implementation the tests accept unless it's equivalent to the reference, in the learner's code and in the chapter's complete code alike.
- This session's GitHub connection can't delete remote branches: ask the owner to.

## What is decided

From "Part VII's plan" in `CLAUDE.md`:

- **Weeks and hours:** 55 is week 75 (6 to 8 hours), 56 week 76 (6 to 8), 57 weeks 77 and 78 (12 to 16), as Start here now says. If 55's Java ramp-up runs over, show the owner the exact timeline edits and wait.
- **Language and tools:** Java 21 (the owner's Mac has Homebrew's `openjdk@21` from Start here's Lab setup), Maven, JUnit 5. One Maven project per lab, `mvn -q test` from the lab's folder; pin every plugin and dependency version, checked against Maven Central on the day. Add Maven to Start here's Lab setup table (`brew install maven`) and Java's row's "first used" column ("and Part VII's labs"), with the owner's OK on the wording.
- **Every lesson explains each option it names**, with an example and its pros and cons, starting from what a frontend engineer knows (TypeScript classes and interfaces, React components, event emitters, promises).
- **The labs:**
  - **55, Objects, interfaces and SOLID:** a TypeScript-to-Java table first (classes, interfaces, records, enums, sealed interfaces and pattern matching in `switch`, generics and type erasure, checked and unchecked exceptions, `Optional`, streams, `equals` and `hashCode`, packages and visibility), as Chapter 48's Python table did. Then a tangled order processor (one class mixing pricing, discounts, tax, persistence and email): pin its behavior with characterization tests first, split it behind interfaces, then add a tax rule as a new class without editing old ones. ArchUnit tests check the dependencies (pricing never depends on email; nothing depends on a concrete store). The lesson covers all five SOLID principles, keeping Chapter 14's promise ("Chapter 55 covers all five"), and composition against inheritance, with when each pays.
  - **56, Design patterns that earn their place:** a notification sender built with strategy (the channel), observer (events that trigger sends) and decorator (retry, rate limit, quiet hours wrapped around a sender), plus a factory or a builder where construction needs it. The lesson says when each pattern does not pay, names the creational, structural and behavioral families, and echoes Chapter 32's dispatcher (Node, in the notes app). The tests drive the behavior; the follow-up adds a channel or a decorator without editing the others.
  - **57, Concurrency for machine coding** (two weeks): **week 1:** threads, `synchronized`, `ReentrantLock` and `Condition`, a bounded blocking queue (producer-consumer), a fixed thread pool with graceful shutdown (`shutdown`, `awaitTermination`, `shutdownNow`) and a rejection policy, tested under load with many producers and consumers; a deadlock to find (lock ordering) and one to cause; virtual threads (Java 21) compared with platform threads on blocking work. **Week 2:** the Java memory model (happens-before, `volatile`, final fields, safe publication, `VarHandle` access modes: plain, opaque, acquire and release, volatile), then a single-producer single-consumer ring buffer in a memory-mapped file (`FileChannel.map`) shared by two JVM processes, its head and tail published with release and read with acquire, tested by starting a second JVM from the test. Keep the 2026-12-17 promise: memory shared between processes, `mmap`, memory ordering, citing AlgoMaster Operating Systems' Shared Memory, mmap and Memory Ordering lessons (`CLAUDE.md` has their URLs).
- **Tests:** every test that starts threads or processes has a timeout (`assertTimeoutPreemptively`, or Maven Surefire's per-test timeout) and cleans up in `@AfterEach`, so a learner's bug fails with a message instead of hanging. Concurrency tests must be reliable: a correct implementation passes every run (run each suite many times before trusting it), and a wrong one fails often enough to be caught, which on x86 needs extra care (below).

## ARM rigor (the owner asked for it explicitly)

The owner's M1 is ARM, whose weak memory ordering can break code that this sandbox's x86 hides: x86 never reorders two loads or two stores, ARM does. The goal: nothing in Part VII fails on ARM, and every wrong implementation that drops a barrier is caught.

1. **Real ARM in CI** (owner approved, 2026-12-22): add a GitHub Actions workflow to `reference-solutions` (not `main`, whose starters fail by design), on GitHub's free `ubuntu-24.04-arm` runners (the repo is public: check the runner label and its free tier on the day). It runs every Part VII reference suite many times (say 50 for 57's), jcstress in its stress mode, and 57's barrier mutants, reporting which are caught. Pushing a file under `.github/workflows/` needs a token with workflow permission, and this proxy blocks some Actions paths (`actions/permissions` answered 403 on 2026-12-22; listing runs worked): try, and if blocked, give the owner the file to add and ask for the run's results. Record what ran where.
2. **Model checking:** install herdtools7 (`herd7`, through `opam`; check it builds here) and write litmus tests of the ring buffer's protocol in its AArch64 form: plain stores and loads must allow the bad outcome (a consumer reading a slot before its data), release stores and acquire loads must forbid it. Quote herd7's outputs in the chapter, as the sandbox's.
3. **jcstress in the sandbox** catches the JIT's reorderings and x86's one reordering (a store followed by a load), not ARM's. Use it for what it can show, and say which results need ARM.
4. **Deterministic checks:** a wrong implementation that drops an acquire or release may still pass a stress test on x86. Add a test that fails on any machine when the required accesses are missing, for example by checking the class's bytecode (ASM, as a test dependency) for the `VarHandle` access modes the protocol needs, and explain in the chapter why both kinds of test exist.
5. **Emulation** (the owner asked whether it helps): QEMU runs ARM code on the x86 host with the host's ordering, so ARM's reorderings never appear. If time allows, show it with one litmus test run natively and under `qemu-aarch64` (both show no reordering), and record it in ERRATA; don't rely on it.
6. The owner's own Mac run stays the last check; ERRATA says which results came from GitHub's ARM runners, which from herd7, and which only from x86.

## Lessons from Part VI's audit (apply them while writing, not after)

- **Every number the text quotes must be printed by a command the learner can run**, and rerun after the last code change. Part VI's audit found claims no experiment printed (a pooled importance ranking), an experiment that ran at a different clock time than its twin, and a Hard problem answer that didn't reproduce.
- **Time on a quiet machine only**, warmed up, with the thread count stated, as ranges over three or more runs. Never time beside reviewers or mutant runs. Java's JIT needs warm-up: use JMH for anything the text compares by speed, or say why not.
- **Complete code the chapter relies on needs tests too.** Part VI's reviewers found real bugs in complete code (a rebuild that lost data, a save that left a mixed artifact set, an endpoint that crashed with nothing to report).
- **Durable writes sync the file and its folder**, and a failed write removes its temporary file (Chapter 52's `write_atomically`). 57's memory-mapped file needs the same care about what reaches the disk, and when (`force()`).
- **A test helper that wraps a connection or a module must not break when the code under test configures it first** (Chapter 54's `Paused` connection needed defaults before `store.connect` ran its pragmas).
- **Doc edits:** a `find` can't include a table's pipes; a table cell with a number that repeats elsewhere needs a whole-table replace with `ifHash` and `ifRev` on the op itself, beside `target`. Escape quotes in markdown replacements. A Python `-c` or heredoc commit message with double quotes breaks shell quoting: write the message to a file and `git commit -F`.

## Verifying in the sandbox

- **Java:** JDK 21 (`javac 21.0.13` on 2026-12-22) and Maven 3.9.11 (`/opt/maven`); Maven Central answers through the proxy. Run `mvn -q -B test`. For each lab, check that the starter fails the counts the chapter states, each step passes what it says, and the reference passes all, also in random order (JUnit 5's `MethodOrderer.Random` through `junit-platform.properties`, twice).
- **Starters and mutants:** write `tools/stub_java.py` (a starter from the reference: each method the learner writes carries a marker, such as `// learner: Step 3`, and its body becomes `throw new UnsupportedOperationException("name: not written yet (Step 3)");`) and `tools/mutate_java.py` (copy the lab, apply one replacement, require `mvn -q -o compile` to pass, then run the tests with a timeout), on the model of `tools/stub_py.py` and `tools/mutate_py.py`. PIT (`pitest-maven`) is a cross-check, not a replacement. Give each reviewer its own copy of the lab and a work folder.
- **Processes:** 57's two-JVM test starts the second JVM with `ProcessBuilder` from the test's own classpath, with a timeout, and kills it in `@AfterEach`; the memory-mapped file lives in a JUnit `@TempDir`.
- **Links:** every link's status and title (AlgoMaster's 404 pages can answer 200). YouTube through oEmbed (standing approval).

## Readings to place (check each before citing)

- **AlgoMaster:** the Low-Level Design course (`/learn/low-level-design/...`: OOP concepts, class relationships, DRY, KISS, YAGNI, coupling and cohesion, each SOLID principle, UML class and sequence diagrams, every design pattern by name, `thread-pool`, `producer-consumer`, `handling-concurrency`), the Concurrency Interview course (`/learn/concurrency-interview/...`: `java-memory-model`, `java-synchronized-vs-reentrantlock`, `java-util-concurrent-package-tour`, `java-virtual-threads`, `condition-variables`, `deadlock`, `compare-and-swap`, `thread-pool-pattern`, `producer-consumer-pattern`, `design-thread-safe-blocking-queue`, `design-lock-free-queue`), and its practice problems (`/practice/low-level-design/...`). Their paths come from the sitemap of 2026-12-22; check each title.
- **Jordan has no life's LLD playlist** (live by oEmbed on 2026-12-22): TicTacToe `Mw0fHf7d-38` and Cache `9wJgeze4esA` fit 55 and 56; Elevator, Parking Garage, Limit Order Book and Air Traffic Controller are batch 13's.
- **Free:** Refactoring.Guru's design patterns and refactoring catalogs (55, 56); Michael Feathers' characterization tests, as described in free articles (55); ArchUnit's user guide (55); Oracle's Java tutorials on concurrency (57); the Java Language Specification, chapter 17.4, the memory model (57); Doug Lea's "Using JDK 9 Memory Order Modes" (57); Aleksey Shipilev's "Java Memory Model Pragmatics" and the jcstress samples (57); herdtools7's documentation (57). Check each by title and status. Paid books (*Java Concurrency in Practice*, *Effective Java*, *Head First Design Patterns*) may go in Go deeper, labeled as paid.

## Tabs and folders

- **Tabs:** a Part VII tab (order `b7`, after Part VI's), with the part's page as Part VI's has (its chapter table, weeks and hours from Start here, and the milestone: each machine-coding build done in time and scored by the rubric); chapter tabs nest under it with orders `b55`, `b56` and `b57`.
- **Folders:** `book/part-7-low-level-design/` (the Part page as `README.md`, chapters as `55-...md` to `57-...md`, titles from Start here's rows), `labs/ch55-solid/`, `labs/ch56-patterns/`, `labs/ch57-concurrency/` (adjust if the titles suggest better names), and on `reference-solutions`, `solutions/labs/<same>/`, plus the ARM workflow.
- **Indexes:** the Part VII page, Start here's "Written so far" line and labs paragraph, `book/README.md`, the root `README.md` (progress and Layout), `labs/README.md`, `solutions/README.md`, `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py`, and `CLAUDE.md` (tab ids, test counts, starting-state counts, Progress, a contract line per lab, the promises these chapters make, and the Java tooling under the verification standard).

## Order of work

1. Read `CLAUDE.md`, `book/00-start-here.md`, Chapter 14 (Part VII builds on its patterns, LRU cache and task pool, and must not repeat them), Chapters 27, 32 and 33 (echoed in 56, 57 and batch 13), and the Part VI page (as the model for Part VII's).
2. Set up: Maven and JUnit 5 versions, ArchUnit, jcstress, ASM, PIT; `tools/stub_java.py` and `tools/mutate_java.py`; herdtools7; the ARM workflow on `reference-solutions` (see "ARM rigor"). Check AlgoMaster's lessons. Report any blocker before writing around it.
3. The Part VII page, then each chapter in order: the lab first (starter, tests, reference; the starter fails, each step passes what it should, the reference passes, also in random order), your own mutants, the ARM runs, the experiments, then the draft, rendered with `tools/render_draft.py` (it quotes any file, Java included), the doc tab, the export, `check_quotes.py --partial`, the curly-quote and sentence-length checks, then commit and push (the branch, then `main`, then `reference-solutions`).
4. Every index, as above.
5. Reviews: one fresh technical reviewer per chapter (each with its own lab copy and a work folder, writing wrong implementations in the learner's code and the complete code, checking each compiles, rerunning every experiment and Break it; 57's reviewer also writes barrier mutants for the ARM workflow), and one reading reviewer for the Part page and the three chapters. Reproduce every finding, fix it, log it in ERRATA, and re-run every accepted wrong implementation until only equivalent ones pass. Re-time anything the reviewers' load may have slowed, on a quiet machine.
6. A final report: what ran and passed, where (x86, GitHub's ARM runners, herd7), and what wasn't verified (anything on the Mac). Then point to `prompts/batch-13.md` and wait.

## Usage limits

The owner watches a weekly usage limit. Keep `prompts/batch-12-progress.md` as a checklist (each chapter's lab, ARM runs, doc, export, commit; the indexes; the reviews), updated and pushed as items finish, so a stop at any point resumes from it.

## Waiting on the owner (not blocking)

- If the session can't push the ARM workflow or read its results, add the file it gives you and paste back the run's summary.
- Delete the old branches listed in `CLAUDE.md`'s "Pending for the owner", including `claude/inspiring-cori-wgy6a4` (batch 11 and the Part VI audit) once that session ends.
- Run Start here's Lab setup and Chapter 1's lab on the Mac before 2027-01-04.
