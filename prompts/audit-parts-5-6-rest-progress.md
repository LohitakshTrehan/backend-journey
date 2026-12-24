# Progress: second audit of Parts V and VI, the other ten chapters

The session running `prompts/audit-parts-5-6-rest.md` ticks each item as it finishes, so a later session can resume. Nothing has started yet.

## Setup

- [ ] Postgres, Docker with pgvector, Python 3.12 with PyTorch's CPU wheel and torchvision, `reference-solutions` worktree

## Group A: Chapters 42, 44 and 45

- [ ] Baseline: starting states, step counts and references; the notes-app suite serially and at `--test-concurrency=7` with `VECTOR_TESTS=1`
- [ ] Reviewers started: 42 alone, 44 with 45
- [ ] Chapter 42: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 44: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 45: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Group A clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group A rerun: every count as AGENTS.md lists, every Break it reproduced

## Group B: Chapters 52 and 53

- [ ] Baseline: starting states, step counts, references three ways
- [ ] Reviewers started: 52 and 53 apart
- [ ] Chapter 52: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 53: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed (retrained and requoted only if a fix changed its training or numbers)
- [ ] Group B clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group B rerun: every count as AGENTS.md lists, every Break it reproduced

## Group C: Chapters 48 to 51, then 40

- [ ] Baseline: starting states, step counts, references (Python three ways, Chapter 40's Node tests)
- [ ] Reviewers started: 48 with 49, 50 with 51, 40 alone
- [ ] Chapter 48: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 49: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 50: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 51: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 40: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Group C clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [ ] Group C rerun: every count as AGENTS.md lists, every Break it reproduced

## Wrap-up

- [ ] ERRATA's shared section "Parts V and VI, audited again on <date>", naming the chapters done and not done
- [ ] AGENTS.md labs' descriptions, counts and Progress updated
- [ ] Report to the owner, with the clarity counts per chapter and any decisions to ask
