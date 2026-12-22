# Batch 12 progress

The session writing batch 12 (`prompts/batch-12.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `CLAUDE.md`, `prompts/batch-12.md` and this file.
2. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Batch 12's references go in `solutions/labs/ch55-solid/`, `ch56-patterns/` and `ch57-concurrency/`.
3. Java: JDK 21.0.13 and Maven 3.9.11 (`/opt/maven`) are in the sandbox; Maven Central answers through the proxy, with 429s on quick bursts of metadata requests (sleep 2 to 3 seconds between them).

## The owner's choices (2026-12-22)

- **55:** an online shop's order processor.
- **57:** the lock-free multi-producer queue is a Hard problem; **jcstress runs in the default `mvn test`** (owner's choice, not the recommendation).
- **ARM workflow:** a push to `reference-solutions` touching a Part VII lab, plus a manual run.

## Checked in the sandbox on 2026-12-22

- Maven Central: JUnit 5.14.5 (the last 5.x; 6.1.3 is current, same Jupiter API, Java 17 baseline), ArchUnit 1.5.1, jcstress 0.16 (2023, the latest), ASM 9.11.1, PIT 1.31.1 with pitest-junit5-plugin 1.2.3, JMH 1.37, Surefire 3.7.0, compiler plugin 3.16.0 (4.0 is beta), exec plugin 3.8.0.
- Homebrew: `maven` 3.10.3 depends on `openjdk` (the newest JDK), not `openjdk@21`; `openjdk@21` is 21.0.13.1, keg-only.

## Checklist

- [x] Owner's choices
- [ ] `tools/stub_java.py`, `tools/mutate_java.py`
- [ ] herdtools7 (`herd7`)
- [ ] ARM workflow on `reference-solutions`
- [ ] AlgoMaster lessons and free sources checked
- [ ] Part VII page (doc tab, export)
- [ ] Chapter 55: lab, reference, starter, mutants, ARM run, draft, doc, export, commit
- [ ] Chapter 56: same
- [ ] Chapter 57: same, plus herd7, jcstress, barrier mutants
- [ ] Indexes
- [ ] Reviews (one technical per chapter, one reading)
- [ ] Final report

## State of the work (update as it moves)

- Nothing written yet.
