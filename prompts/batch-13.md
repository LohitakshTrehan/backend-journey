# Master prompt: batch 13, Part VII Chapters 58 to 60

Written 2026-12-22, with `prompts/batch-12.md`, when the owner approved Part VII's plan. Run it after batch 12 is complete: paste it into a new session, or say "Read `prompts/batch-13.md` and do it". Part VII cites no DDIA, so no PDF upload is needed.

## The job

Write batch 13 of *From the Browser Down* completely: Chapters 58 to 60, the three machine-coding chapters that end Part VII (low-level design in detail, optional) and the book. "Completely" means, for each chapter, the doc tab, the lab (starter, tests and follow-up tests), the reference solution on `reference-solutions`, the export to `book/`, ERRATA and `AGENTS.md`. Commit and push each chapter once it is finished. Then run the batch's reviews and fix what they find. The book is then fully written: propose Part VII's audit, as Part VI had on 2026-12-22, and wait.

Read `AGENTS.md` first: "Part VII's plan" (2026-12-22) and whatever batch 12 recorded (its decisions, the Java tooling, `tools/stub_java.py` and `tools/mutate_java.py`, the ARM workflow and what it could and couldn't do from the sandbox). Read batch 12's ERRATA rows: they list what its reviewers found. Every standing rule in `prompts/batch-12.md` applies here unchanged; read that prompt's "Standing rules", "ARM rigor", "Lessons from Part VI's audit" and "Verifying in the sandbox" before starting.

## What is decided

- **Weeks and hours:** 58 is week 79, 59 week 80 and 60 week 81, 6 to 8 hours each, as Start here says. 59 holds three builds and may run over: if a chapter's real hours come out different, show the owner the exact timeline edits and wait.
- **Language and tools:** Java 21, Maven and JUnit 5, as batch 12 set them up. Same starters, mutants and ARM workflow.
- **The machine-coding format** (owner, 2026-12-22): each problem gives a short spec, as an interviewer would, and a small facade the tests drive (a handful of methods, such as `requestElevator(floor, direction)`, `step()` and `positions()`); the learner designs everything behind it, against a 90-minute timer. Then a second test file arrives: the interviewer's follow-up, a twist the design should absorb without rewriting it. How much code the twist made the learner change is the lesson. A rubric scores the design (entities and their responsibilities, extensibility, naming, tests, concurrency where it applies), in the spirit of Chapter 39's design-review rubric; the chapter shows the reference design and its class diagram, and says why it's one good answer, not the answer. Ship the follow-up tests in the lab, in their own folder or file that the default `mvn test` skips (a Maven profile, or a JUnit tag), with the chapter saying when to turn them on.
- **The labs:**
  - **58, Machine coding: state machines:** an elevator (several cars, requests from floors and inside cars, LOOK scheduling, a state machine for motion and doors, all on a simulated clock driven by `step()`; follow-up: an express car that skips floors, or a car out of service) and a vending machine (states for idle, selecting, paying and dispensing, coins with change-making and refunds when change can't be made; follow-up: card payment beside coins). The lesson teaches state machines (enums with behavior, the State pattern, a transition table) and how to pick among them, and the interview's shape: clarify, list entities, sketch classes, build the core, test, extend.
  - **59, Machine coding: bookings and money:** a parking lot (levels, spot sizes, vehicles by size, tickets, fees by a strategy; follow-up: EV spots with charging), movie booking (shows, seat maps, holds that expire on an injectable clock, concurrent buyers who must never double-book: Chapter 33's idea in one process, with threads; follow-up: group bookings of adjacent seats), and Splitwise (expenses split equally, exactly and by percent, balances, money in whole cents as Chapter 34 taught, remainders assigned deterministically; follow-up: simplify debts to fewer transfers, and say why the minimum is hard in general).
  - **60, Machine coding: infrastructure classes:** a thread-safe rate limiter class (token bucket and sliding window behind one interface, an injectable clock; Chapter 27 did it across processes in Redis), a logger (levels, appenders, formatting, an asynchronous appender on Chapter 57's queue, flushed on shutdown), pub-sub (topics, subscribers, delivery on an executor, order kept per subscriber, a slow subscriber that can't block others), and a task scheduler (delayed, periodic and cancellable tasks, as `ScheduledThreadPoolExecutor` does, built on a priority queue and a worker). Then a timed mock interview on a prompt the learner hasn't seen: the chapter ships three prompts (sealed in a file the learner opens only when the timer starts) and the rubric, and says how to run it alone, with a peer, or with Claude as the interviewer (a short interviewer prompt the learner pastes into a session).
- **Concurrency on ARM:** 59's movie booking and 60's rate limiter, logger, pub-sub and scheduler are concurrent. Their suites join batch 12's ARM workflow, run many times on GitHub's arm64 runners, and their wrong implementations that drop a lock or a memory barrier go through the same checks (see `prompts/batch-12.md`, "ARM rigor").

## Choices to bring to the owner (before writing that chapter's lab)

**Decided on 2026-12-23** (owner, each the recommended option; see `AGENTS.md`, "Batch 13's four choices"): `step()` for 58, holds in memory for 59, and for 60 the three prompts below with Claude as the default interviewer. Don't ask again. The original text follows.

Recommend one in plain words, with the reason, and wait:

1. **58:** whether the elevator's simulated clock is a `step()` the tests call (recommend: deterministic, and the interview's usual shape) or real time with threads.
2. **59:** whether movie booking's holds are in memory only (recommend) or written to a file that survives a restart, as Chapter 52's checkpoints did.
3. **60:** the mock interview's three prompts (recommend from AlgoMaster's list but not built in Part VII: a meeting room scheduler, an in-memory file system, a snake and ladder game; check each lesson exists), and whether Claude-as-interviewer is the default (recommend: the owner has no study partner on a timetable).

## Readings to place (check each before citing)

- **AlgoMaster's practice problems and lessons:** `design-elevator-system`, `design-vending-machine`, `design-coffee-vending-machine` (58); `design-parking-lot`, `design-movie-booking-system`, `design-splitwise` (59); `design-rate-limiter`, `design-logging-framework`, `design-pub-sub`, `design-task-scheduler`, and the concurrency course's `design-thread-safe-rate-limiter`, `design-multithreaded-pub-sub-system`, `design-task-scheduler-with-dependencies` (60); the LLD course's `ood-approach`, `machine-coding-approach`, `identifying-entities` and `state-machine-diagram`. All existed in the sitemap on 2026-12-22; check each title.
- **Jordan has no life's LLD playlist** (live by oEmbed on 2026-12-22): Elevator System `4OjHA-BcJhw` (58), Design A Parking Garage `-TSwjzJB74k` (59), Design A Limit Order Book `nmYx6tQxtSs` (59's Go deeper, beside Chapter 34), Design An Air Traffic Controller `1chGrWLoK5E` (60's Go deeper).
- **Free:** Refactoring.Guru's State and Strategy patterns (58, 59); Java's `java.util.concurrent` documentation for `ScheduledThreadPoolExecutor` and `DelayQueue` (60); a free reference on the minimum-transfers problem for Splitwise's follow-up, checked before citing.

## Tabs and folders

- **Tabs:** under the Part VII tab, orders `b58`, `b59` and `b60`; each chapter's name becomes a mention chip in the Part VII page's table.
- **Folders:** `book/part-7-low-level-design/58-...md` to `60-...md`, `labs/ch58-state-machines/`, `labs/ch59-bookings/`, `labs/ch60-infrastructure/` (adjust if the titles suggest better names), and `solutions/labs/<same>/` on `reference-solutions`.
- **Indexes:** as batch 12 lists them. When Part VII is complete, Start here's "Written so far" line covers all seven parts, and `book/README.md`'s "not written yet" line goes.

## Order of work

1. Read `AGENTS.md`, `prompts/batch-12.md`, Chapters 55 to 57 as batch 12 wrote them (their promises about 58 to 60), and Chapters 27, 33 and 34 (echoed in 59 and 60).
2. Bring the choices above to the owner. Check the readings exist.
3. For each chapter, in order: each problem's spec, facade, tests and follow-up tests; the reference design and its build; the writer can't time the 90 minutes as a learner would, so check that the spec and facade fit them by comparing their size with AlgoMaster's and Jordan has no life's versions of the same problem; the starter fails, each step passes what it should, the reference passes the core and follow-up tests, also in random order; your own mutants; the ARM runs; then the draft, the doc tab, the export, the checks, commit and push.
4. Every index.
5. Reviews: one fresh technical reviewer per chapter and one reading reviewer for the three chapters and the Part VII page, as batch 12 ran them. Reproduce, fix, log in ERRATA, and re-run every accepted wrong implementation.
6. A final report, then propose Part VII's audit and wait.

## Usage limits

Keep `prompts/batch-13-progress.md` as a checklist, updated and pushed as items finish.
