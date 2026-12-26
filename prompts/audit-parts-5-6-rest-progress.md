# Progress: second audit of Parts V and VI, the other eleven chapters

The session running `prompts/audit-parts-5-6-rest.md` ticks each item as it finishes, so a later session can resume. Started on 2026-12-26, on branch `claude/affectionate-meitner-vi3a50`. The owner uploaded the DDIA PDF and chose "All three groups", so nobody needs to ask about the allowance between them.

Order of work: the clarity reviews of all three groups and Chapter 40's technical review run beside Group A, because they barely use the CPU. A technical reviewer reports, the main session decides and reproduces, the same reviewer fixes in staged copies, and the main session checks and commits. The reviewer then syncs its own tab of the doc, and the main session compares the export with `book/`.

## Setup

- [x] Postgres, Docker with pgvector, Python 3.12 with PyTorch's CPU wheel and torchvision, `reference-solutions` worktree

## Group A: Chapters 42, 44, 45 and 48

- [x] Baseline: starting states and references as AGENTS.md lists (42 fails 11 of 11, 44 10 of 10, 45 14 of 15, 48 19 of 19); the notes-app suite, 309 passing and 24 skipped with `VECTOR_TESTS=1`, serially and at `--test-concurrency=7`; the eleven tabs exported identical to `book/`; the four DDIA ranges rechecked
- [x] Reviewers started: 42 alone, 44 with 45, 48 alone, and two for clarity (42 with 44 and 45, 48 with 40)
- [x] Chapter 42: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 44: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 45: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 48 (its first audit): sources, numbers, Break its, Hard problem answers and pictures checked; findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group A clarity review (42: 14 terms, 13 passages; 44: 10 and 9; 45: 17 and 9; 48: 12 and 18): every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group A rerun: every count as AGENTS.md lists, every Break it reproduced

## Group B: Chapters 53 and 54

- [x] Baseline: starting states (53 fails 21 of 21, 54 19 of 22), references three ways
- [x] Reviewers started: 53 and 54 apart, and one for clarity
- [x] Chapter 53: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 54: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed (no fix changed its training or numbers, so nothing was retrained)
- [x] Group B clarity review (53: 29 terms, 17 passages; 54: 17 and 13): every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group B rerun: every count as AGENTS.md lists, every Break it reproduced

## Group C: Chapters 49 to 52, then 40

- [x] Baseline: starting states (49 fails 22, 50 18, 51 15, 52 13, 40 23), references (Python three ways, Chapter 40's Node tests)
- [x] Reviewers started: 49 with 50, 51 with 52, 40 alone, and two for clarity (49 with 50, 51 with 52)
- [x] Chapter 49: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 50: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 51: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 52: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 40: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group C clarity review (49: 27 terms, 19 passages; 50: 23 and 12; 51: 24 and 14; 52: 22 and 15; 40: 26 and 12): every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group C rerun: every count as AGENTS.md lists, every Break it reproduced

## Wrap-up

- [x] ERRATA's section "Parts V and VI, the other eleven chapters, on 2026-12-26", after the first prompt's, naming the chapters done and not done
- [x] AGENTS.md labs' descriptions, counts and Progress updated
- [x] Report to the owner, with the clarity counts per chapter and any decisions to ask

Complete on 2026-12-26: nothing is left for a later session. The last rerun used the two pushed branches: every starting state failed and every reference passed as AGENTS.md lists, and the notes app passed 309 with `VECTOR_TESTS=1` (24 skipped), one file at a time and at `--test-concurrency=7`. Four follow-ups in chapters outside this audit were fixed the same day, once the owner had said "Fix all four": the default Gemini model (41, 44, 47), `relay.mjs` through a symbolic link (26, and the same line in 31), a reply that breaks off (46), and saves on a Mac (55). ERRATA has a row for each.
