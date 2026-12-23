# Batch 12 progress

The session writing batch 12 (`prompts/batch-12.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `AGENTS.md` (`CLAUDE.md` imports it), `prompts/batch-12.md` and this file.
2. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Batch 12's references go in `solutions/labs/ch55-solid/`, `ch56-patterns/` and `ch57-concurrency/`.
3. Java: JDK 21.0.13 and Maven 3.9.11 (`/opt/maven`) are in the sandbox; Maven Central answers through the proxy, with 429s on quick bursts of metadata requests (sleep 2 to 3 seconds between them).

## The owner's choices (2026-12-22)

- **55:** an online shop's order processor.
- **57:** the lock-free multi-producer queue is a Hard problem; **jcstress runs in the default `mvn test`** (owner's choice, not the recommendation).
- **ARM workflow:** a push to `reference-solutions` touching a Part VII lab, plus a manual run.

## Promised to the owner (2026-12-22)

- The owner asked about **Fray, VMLens and Lincheck** for Chapter 57. Answer given: none replaces the ARM checks (all three explore interleavings on an idealized memory model). When building Chapter 57's week 1, check each one's Maven Central version, Java 21 support, whether it runs in this sandbox, and how long a run takes; likely Lincheck for the bounded queue's linearizability, Fray to replay the thread pool and the deadlock deterministically, VMLens's data-race detection in a Hard problem or Go deeper. **Bring the results to the owner before wiring any of them into `mvn test`.**

## Checked in the sandbox on 2026-12-22

- Maven Central: JUnit 5.14.5 (the last 5.x; 6.1.3 is current, same Jupiter API, Java 17 baseline), ArchUnit 1.5.1, jcstress 0.16 (2023, the latest), ASM 9.11.1, PIT 1.31.1 with pitest-junit5-plugin 1.2.3, JMH 1.37, Surefire 3.7.0, compiler plugin 3.16.0 (4.0 is beta), exec plugin 3.8.0.
- Homebrew: `maven` 3.10.3 depends on `openjdk` (the newest JDK), not `openjdk@21`; `openjdk@21` is 21.0.13.1, keg-only.

## Checklist

- [x] Owner's choices
- [x] `tools/stub_java.py` (with `--through N` for each step's state, and `// learner: before Step K:` for a method a later step changes), `tools/mutate_java.py` (multi-edit mutants, `--jobs`, `--only`)
- [x] herdtools7 7.59 (`herd7`): `opam` switch `herd` (`eval $(opam env --switch=herd)`), after `apt-get install opam ocaml libgmp-dev`; also installed `qemu-user`, `gcc-aarch64-linux-gnu`, `libc6-dev-arm64-cross`
- [x] ARM workflow `.github/workflows/part7-arm.yml` on `main` and `reference-solutions`, manual only (`lab`, `repeat` inputs); `tools/arm-test.sh` runs locally on ARM or offers it on x86. Standing approval to run it, sparingly. Chapter 55's reference passed 5 of 5 on it.
- [x] AlgoMaster LLD lessons for 55 and 56 checked (titles in `<scratchpad>/logs/algo55.txt`); `simple-factory` is a 404
- [x] Part VII page: tab `714c2538-c8b3` (order `b7`), body `8cc4a578-d4f4`; exported to `book/part-7-low-level-design/README.md` (chapter names plain until each chapter tab exists)
- [x] Chapter 55: tab `31f94621-23a0` (order `b55` under Part VII), body `11bdc48c-db9a`, design widget `b27ecb54-eb8f` (`book/images/ch55-design.png`); draft `<scratchpad>/drafts/ch55.md`; exported and committed (4f5fd24). Indexes (Start here row 55, Lab setup's Maven row, READMEs, CLAUDE.md) wait for the index step.
- [x] Chapter 56: tab `784532e0-a7ef` (order `b56`), body `a742457d-4755`, chain widget `16e80e24-a85c` (`book/images/ch56-chain.png`); draft `<scratchpad>/drafts/ch56.md`; committed (7a28bef). Steps 0/23, 5, 10, 22, 23, then 26 with the follow-up; 65 mutants all caught; ARM 3 of 3.
- [x] Chapter 57: same, plus herd7, jcstress, barrier mutants (f394109)
- [x] Indexes (f394109, c79b52d, c3bac07)
- [x] Reviews (one technical per chapter, one reading): every finding reproduced and fixed; Chapter 55 in 097fa28, 56 and 57 in 35a4a47 (reference 0bd617f)
- [ ] Final report

## State of the work (update as it moves)

- **Other requests done on 2026-12-22:** an all-rights-reserved `LICENSE` (no AI, no Claude) and a README line; the repo is private; DRY, KISS, YAGNI, Demeter, tell-don't-ask and cohesion added to Chapter 55's lesson.
- **Chapter 55:** reference in `<scratchpad>/refsol/solutions/labs/ch55-solid/` (33 tests pass, also twice in random order with Maven 3.10.3 from `<scratchpad>/tools-dl/apache-maven-3.10.3`); starter in `labs/ch55-solid/` from `tools/stub_java.py` (fails 29 of 33). Steps pass 4, 12, 21, 31, 33 (`stub_java.py REF DEST --through N`). Mutants in `<scratchpad>/mutants/ch55.py` (58): all caught but "tax rules after shipping id" (equivalent: shipping can't throw); rerun after the last test change. PIT on the legacy class: the 8 characterization tests kill 45 of 60; all tests kill 58 of 60 (the survivors: the `discount > subtotal` cap's boundary, equivalent, and `today()`, the seam tests replace). Done.
- **Chapter 57:** week 1 written in `<scratchpad>/refsol/solutions/labs/ch57-concurrency/` (package `concurrency`: `BoundedQueue`, `WorkerPool`, `Bank`; 14 tests pass). Next: week 2 (`SpscRing` in a memory-mapped file, a second JVM, ASM barrier check, jcstress in `mvn test`), the experiments (virtual threads), herd7 litmus tests, the Fray, VMLens and Lincheck check for the owner.
- **Chapter 56 (done):** reference in `<scratchpad>/refsol/solutions/labs/ch56-patterns/` (package `notifications`): channels (strategy) behind a `Channels` factory, an `EventBus` (observer), decorators (retry, rate limit, quiet hours) composed by `Notifier.Builder`, `NotificationRules`; Step 5 is a follow-up test file in `followup/` that the learner copies in (a deduplicating decorator and a webhook channel).

- **Chapter 57 doc (2026-12-23):** tab `8cf6ec59-6ecc` (order `b57`, under Part VII), body `34e1b78a-8ac7`; pending blocks `m7ag7wnht1n.320` to `.326` (Node, Week 1, Week 2, Reading, Lab, Break it and Check, Hard problems). Draft `<scratchpad>/drafts/ch57.md`. Fray profile in the reference (`mvn test -Pfray`, 4 Fray tests; 5 Fray mutants all caught). Starter in `labs/ch57-concurrency/` fails 20 of 21; steps pass 5, 12, 14, 21; Fray tests fail 4 of 4 on the starter. Experiments in `<scratchpad>/results57/experiments.md`. ARM run 51142149288: 3 of 3 reference runs passed; without the barrier check, jcstress caught 2 of 6 barrier mutants (offer plain release, offer opaque release).
- **2026-12-23, after Chapter 57's commit (f394109):** indexes done (Start here's Maven row and JAVA_HOME note, Written so far, labs paragraph, rows 55 to 57; book/README.md; README.md; labs/README.md; solutions/README.md on the reference branch; AGENTS.md ids, counts, contract, Java rule). CLAUDE.md is now AGENTS.md, with a one-line CLAUDE.md (`@AGENTS.md`), at the owner's request (c79b52d). Fresh reviews running: one reading reviewer (Part page, 55 to 57, Start here) and one technical reviewer per chapter, in `<scratchpad>/review55`, `review56`, `review57`, `reviewread`. A jcstress tough-mode run of the reference (started 00:36, quiet until the reviewers started at about 01:00) was still running after 24 minutes: Step 6 says "a few minutes", which must change to the measured time.
- **Reviews, 2026-12-23:** the reading reviewer's 35 findings are in; the checkable ones were reproduced (ArchUnit's freeze store fails its first run without `freeze.store.default.allowStoreCreation=true`; `DiscardPolicy`'s future never completes; Chapter 14 covers all five SOLID principles; the cents identity holds to $1,000,000). Edit lists wait in `<scratchpad>/fix55`, `fix56`, `fix57`, `fixpart` (`reading.py`), to merge with the technical reviewers'. Already applied and exported: Start here's row 57 (owner approved acquire and release), its `JAVA_HOME` line (a fixed path, no `brew --prefix`) and Linux note, and the Part page's split sentence defining a facade.
- **Reviews done, 2026-12-23:** Chapter 55 (097fa28; still 33 tests). Chapter 56 (35a4a47, reference 0bd617f): `notify` became `send`; the rate limit counts milliseconds, refuses a limit it can't count, caps a refill before adding it (a new test found the reference overflowing near the maximum), and ignores a clock that steps back; quiet hours end at the jump; the bus lets go of closed listeners and keeps queued events when `onError` throws; 43 tests, 50 with the follow-up; steps 7, 15, 39, 43. Chapter 57 (same commits): the barrier check records every access through a rewritten `SpscRing` (all 19 barrier mutants caught; a ring caching the other index still passes); `junit-platform.properties` makes hangs fail; saturating timeouts; jcstress in `target/` with a 20-minute deadline; 30 tests; steps 8, 17, 21, 30; `LB+rel+ctrl` litmus test; 19 barrier mutants in `arm-mutants.py`. ARM run 51233910081 for the 19. Mutant reruns in `<scratchpad>/fix56/final-*.out` and `<scratchpad>/fix57-final-*.out` (script `<scratchpad>/run-all-mutants.sh`).
- **Second round, 2026-12-23:** all mutant sets reran (`<scratchpad>/run-all-mutants.sh`). Chapter 56: 7 equivalent pass; a new overflow test found the reference's refill overflow, fixed (cap before adding). Chapter 57: the reviewer's week-1 set left 21 passing; 9 equivalent, 6 closed by new tests (slot cleared, `size` and `balance` not hoisted, stray interrupt, `isTerminated`, `submit` keeps the interrupt), 1 by a capacity check, 2 by new Fray tests (CALLER_RUNS racing shutdown; `shutdownNow` with a running and a queued task); not caught: a timed offer restarting its timeout, flags without `volatile` (in ERRATA). 36 tests, 6 Fray tests; steps 10, 22, 27, 36. ARM run 51233910081: reference 3 of 3 (30 tests), stress tests caught 7 of 19 barrier mutants without the barrier check.
- **The last two gaps, closed (2026-12-23, owner: "Are you sure this can't be done?"):** `SpuriousWakeupTest` (waits rewritten to wake early, as Java permits: the timed offer and poll that restart their timeout, and `if` for `while`, fail every run) and `RaceCheckTest` (a vector-clock happens-before race detector over the rewritten queue, pool and bank: non-volatile flags, unlocked or wrongly locked `size` and `balance` fail every run; four correct alternatives pass; 20 of 20 reference runs clean; the 12 equivalent mutants still pass). 41 tests; steps 13, 26, 32, 41. Mutants in `<scratchpad>/mut57/spurious.py`, `races.py`, `equivalent.py`.

