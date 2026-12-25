# Progress: second audit of Part III

The session running `prompts/audit-part-3.md` ticks each item as it finishes, so a later session can resume. Started on 2026-12-25. The owner chose "All of Group A", then a check of the allowance before Group B.

## Setup

- [x] DDIA PDF uploaded by the owner
- [x] Postgres, Docker with MongoDB 8 and Cassandra 5 through mirrors, Chapter 19's cluster as `postgres`, Maelstrom 0.2.4 with gnuplot and graphviz, Go 1.27.5 and 1.25.0, `reference-solutions` worktree

## Group A: Chapters 20, 21, 22 and 23

- [x] Baseline: starting states and references; each lab's full check with both Go versions; Maelstrom tests one at a time (Go 1.25.0 without Maelstrom at the baseline)
- [x] Reviewers started: 20 alone, 21 alone, 22 with 23, and two clarity reviewers (20 with 21, 22 with 23)
- [x] Chapter 20: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 21: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 22: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 23: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group A clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group A rerun: every count as AGENTS.md lists (Chapter 22 now 6, Chapter 23 now 14), every Break it reproduced (Chapter 22's 3 and 4 on Maelstrom by its reviewer only, since nothing they touch changed). Next: ask the owner about the allowance, then Group B

## Group B: Chapters 16, 19, 17 and 18

Notes for whoever starts it (2026-12-25):

- The owner checks `/usage` and says yes first. Four technical reviewers and about two for clarity; Group A's five used about 2.4 million tokens.
- Starters should fail 16 all 12, 17 all 11, 18 all 14 and 19 all 11.
- The Docker daemon stopped at its 2-hour limit: start it again for 17, with `mongo:8` and `cassandra:5` from `mirror.gcr.io/library/`. Give 19's reviewer a cluster of its own (`PORT=5543`, run as `postgres` from `/var/lib/postgresql`).
- Fix the two DDIA citations listed under "Across the part" for 17 and 18.
- Clarity: Chapter 19 never defines "quorum" in words, and Chapter 20's Hard problem 5 now glosses it as `w + r > n`.
- When a fix changes a widget, rebuild its page in `book/assets/` (AGENTS.md, "Repo layout and sync", step 4).
- In the same session, the reviewers' briefs and the doc-edit helpers are in the scratchpad: `rev/BRIEF-technical.md`, `rev/BRIEF-clarity.md`, `stage/mkops.py`, `exp/cmp.sh`.

- [x] Baseline, with MongoDB and Cassandra up for 17 and a cluster for 19: the starters failed 12, 11, 14 and 11, and every reference passed with Go 1.27.5 (`-race`, `-count=3`) and 1.25.0
- [x] Reviewers started: 16, 19, 17 and 18, each alone, and two for clarity (16 with 17, 18 with 19)
- [x] Chapter 16: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 19: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 17: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 18: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group B clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group B rerun: every count as AGENTS.md lists (Chapter 17 now 12), every Break it reproduced (Chapter 17's third by its reviewer only). Next: ask the owner about the allowance, then Group C

## Group C: Chapters 15 and 24

The owner said "Start Group C" on 2026-12-25.

- [x] Baseline, with Chapter 15's parity test against the Node app: the starters failed 19 and 9, and both references passed with Go 1.27.5 (`-race`, `-count=3`) and 1.25.0
- [x] Reviewers started: 15 with 24, and one for clarity (the same two chapters)
- [x] Chapter 15: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 24: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group C clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group C rerun: every count as AGENTS.md lists, every Break it reproduced

## Across the part

- [x] DDIA page ranges of Chapters 15 to 24 rechecked against the PDF by the range rule (done 2026-12-25), changes in doc and `book/` with each chapter: 17 (30-36 to 30-35), 18 (120-122 to 120-121), 20 (209-210 to 209), 21 (223-228 to 223-227), 23 (329-330 to 329, 358-360 to 358-359, 367-368 to 368, 369-370 to 369). Every Read alongside range was right

## Wrap-up

- [x] ERRATA section "Part III, audited again on 2026-12-25": every chapter done
- [x] AGENTS.md labs' descriptions, counts and Progress updated
- [x] Report to the owner, with the clarity counts per chapter and any decisions to ask

The audit is complete (2026-12-25).
