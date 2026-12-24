# Progress: second audit of Parts V and VI

The session running `prompts/audit-parts-5-6.md` ticks each item as it finishes, so a later session can resume. Started 2026-12-24 (02:02 UTC), on branch `claude/funny-albattani-ow6r42`.

## Setup

- [x] Postgres, Redis, Docker with pgvector, Python 3.12 with PyTorch's CPU wheel, `reference-solutions` worktree
- [x] Baseline: tier 1's starting states, step counts and references; the notes-app suite serially and at `--test-concurrency=7` with the opt-ins; Chapter 54 three ways: every count as AGENTS.md lists (310 passing and 23 skipped with `VECTOR_TESTS=1 REDIS_BUS_TESTS=1`, serially and at concurrency 7; 41 fails 22 of 23, 43 12 of 12, 46 16 of 17, 47 16 of 17, 54 24 of 26), and the five tabs exported identical to `book/`

## Tier 1

- [x] Reviewers started: 41 with 43, 46 with 47, 54 alone
- [ ] Chapter 41: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 43: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 46: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 47: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Chapter 54: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Tier 1 rerun: every count as AGENTS.md lists, every Break it reproduced, AGENTS.md updated

## Clarity (the owner's requirement of 2026-12-24, for Chapters 41, 43, 46, 47 and 54 only)

Obscure words defined in plain words at first use or linked, and thin passages expanded, as ready text from clarity reviewers; every definition checked against a primary source, every new link loaded; each chapter's ERRATA row counts them.

- [x] Clarity reviewers started: 41, 43 and 46; 47 and 54
- [ ] Chapter 41: terms defined or linked, passages expanded, counted
- [ ] Chapter 43: terms defined or linked, passages expanded, counted
- [ ] Chapter 46: terms defined or linked, passages expanded, counted
- [ ] Chapter 47: terms defined or linked, passages expanded, counted
- [ ] Chapter 54: terms defined or linked, passages expanded, counted
- [ ] Estimated hours still hold for each chapter (otherwise show the owner the exact timeline edits and wait)

## Tier 2 (only with budget left)

- [ ] Chapters 42, 44 and 45

## Tier 3 (only with budget left)

- [ ] Chapters 48 to 53, then 40

## Wrap-up

- [ ] ERRATA section "Parts V and VI, audited again on <date>", naming the tiers done and not done
- [ ] AGENTS.md Progress updated
- [ ] Report to the owner, with any decisions to ask
