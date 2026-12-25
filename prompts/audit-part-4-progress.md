# Progress: second audit of Part IV

The session running `prompts/audit-part-4.md` ticks each item as it finishes, so a later session can resume. Started on 2026-12-25. The owner uploaded the DDIA PDF and chose "All three groups", so nobody needs to ask about the allowance between them.

## Setup

- [x] Postgres with `wal_level = logical`, Redis, Docker with Kafka and the SeaweedFS stack through mirrors, Go 1.27.5 and 1.25.0, `reference-solutions` worktree

## Group A: Chapters 26, 31, 32, 33 and 34

- [x] Baseline: starting states, step counts and references; the notes-app suite both ways with the Kafka, CDC and Redis bus opt-ins; the Go labs' full checks with both Go versions
- [x] Reviewers started: 26 alone, 31 with 32, 33 with 34, and two for clarity (26 with 31, 32 with 33 and 34)
- [ ] Chapter 26: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 31: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 32: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 33: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 34: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Group A clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group A rerun: every count as AGENTS.md lists, every Break it reproduced

## Group B: Chapters 27, 28, 29, 35 and 36

- [ ] Baseline, with the media opt-in for 36
- [ ] Reviewers started: 27 with 28, 29 alone, 35 alone, 36 alone
- [ ] Chapter 27: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 28: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 29: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 35: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 36: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Group B clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group B rerun: every count as AGENTS.md lists, every Break it reproduced

## Group C: Chapters 30, 37, 38, 25 and 39

- [ ] Baseline, with the promtool opt-in for 38
- [ ] Reviewers started: 30 with 25, 37 alone, 38 with 39
- [ ] Chapter 30: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 37: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 38: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 25: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 39: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Group C clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group C rerun: every count as AGENTS.md lists, every Break it reproduced

## Wrap-up

- [ ] ERRATA section "Part IV, audited again on <date>", naming the chapters done and not done
- [ ] AGENTS.md labs' descriptions, contract notes, counts and Progress updated
- [ ] Report to the owner, with the clarity counts per chapter and any decisions to ask
