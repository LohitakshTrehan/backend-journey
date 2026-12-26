# Progress: second audit of Part IV

The session running `prompts/audit-part-4.md` ticks each item as it finishes, so a later session can resume. Started on 2026-12-25. The owner uploaded the DDIA PDF and chose "All three groups", so nobody needs to ask about the allowance between them.

Order of work (2026-12-25): the clarity reviews of all three groups ran first, beside Group A's technical reviews, because they barely use the CPU. Each reviewer's edits were checked, then put into the doc and `book/`. A technical reviewer reports, the main session decides and reproduces, the same reviewer fixes in staged copies, and the main session checks and commits. DDIA's page ranges were rechecked against the owner's PDF: 13 citations changed.

## Setup

- [x] Postgres with `wal_level = logical`, Redis, Docker with Kafka and the SeaweedFS stack through mirrors, Go 1.27.5 and 1.25.0, `reference-solutions` worktree

## Group A: Chapters 26, 31, 32, 33 and 34

- [x] Baseline: starting states, step counts and references; the notes-app suite both ways with the Kafka, CDC and Redis bus opt-ins; the Go labs' full checks with both Go versions
- [x] Reviewers started: 26 alone, 31 with 32, 33 with 34, and two for clarity (26 with 31, 32 with 33 and 34)
- [x] Chapter 26: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 31: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 32: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 33: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 34: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group A clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group A rerun: every count as AGENTS.md lists, every Break it reproduced

## Group B: Chapters 27, 28, 29, 35 and 36

- [x] Baseline, with the media opt-in for 36 (starting states and the notes app's references; the Go references in their reviewers' runs)
- [x] Reviewers started: 27 with 28, 29, 35, and 36 (the owner said yes to the last three chapters on 2026-12-25)
- [x] Chapter 27: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 28: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 29: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 35: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 36: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group B clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group B rerun: done for 27, 28, 29 and 35; 36's Break its wait for its review

## Group C: Chapters 30, 37, 38, 25 and 39

- [x] Baseline, with the promtool opt-in for 38
- [x] Reviewers started: 30 with 25, 37, and 38 with 39
- [x] Chapter 30: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 37: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 38: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 25: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 39: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group C clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group C rerun: done for 30, 37 and 25; 38's and 39's Break its wait for their review

## Wrap-up

- [x] ERRATA section "Part IV, audited again on 2026-12-25", naming the chapters done and not done: add 36, 38 and 39 to it when they're done
- [x] AGENTS.md labs' descriptions, contract notes, counts and Progress updated, for every chapter but 36, 38 and 39
- [ ] Report to the owner, with the clarity counts per chapter and any decisions to ask

## Where to go on

Left: a fresh technical review of 36 alone and of 38 with 39, then their fixes, as "How to run it" in `prompts/audit-part-4.md` says. Their clarity edits are done. What the next session should know:

- **36** needs the media stack (`compose.media.yaml`) and `MEDIA_TESTS=1`; without it, 10 of its 12 tests are skipped.
- **38**'s opt-in test needs `PROMTOOL`. It passes with the reference and fails in the starting state, on Prometheus 3.17.0's promtool.
- **39**'s worked design and its checker's comment were already corrected for Chapter 25's new rule: `check` reads the first json block that holds `inputs`.
- The reviewers read ERRATA's rows first, those marked "clarity only" included.
