# Progress: audit of Parts I and II

The session running `prompts/audit-parts-1-2.md` ticks each item as it finishes, so a later session can resume. Started 2026-12-24, on branch `claude/brave-dirac-takbfs`.

## Setup

- [x] Postgres, Redis, Docker with images through mirrors, `reference-solutions` worktree
- [x] DDIA PDF uploaded by the owner (for the page-range recheck), 2026-12-24
- [x] Baseline: Chapters 1 to 14's starting states and references as AGENTS.md lists; the notes-app suite serially and at concurrency 7, with `DOCKER_TESTS=1` and the later opt-ins; `npm audit` on the app and the standalone labs. Every count matched AGENTS.md; with every opt-in but Docker the app passes 329 of 333 (4 skipped) one file at a time and at concurrency 7, and Chapter 13's 4 Docker tests pass; `npm audit` finds nothing in the app or the labs of Chapters 30 and 31 (Chapters 1, 2 and 14 have no packages)

Wrong implementations run with `tools/mutate_node.py`, added for this audit.

## Group A: Chapters 4, 6, 7 and 10

- [x] Reviewers started: 4, 6, 7 and 10, each alone; clarity reviewers for 4 with 6 and 7 with 10
- [x] Chapter 4: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 6: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 7: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 10: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group A clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group A rerun: every count as AGENTS.md lists (later chapters' starting states too), every Break it reproduced. Done 2026-12-24: every starting state of Chapters 4, 6 to 13, 26 to 28, 32, 35, 36, 38 and 41 to 47 as listed; the app passes 301 with `npm test`, serially and at concurrency 7, and 329 with every opt-in but Docker (before the last test-only additions to Chapters 4 and 6)

## Group B: Chapters 8, 9, 11 and 13

- [x] Reviewers started 2026-12-24: 8 with 9, 11 alone, 13 alone; clarity reviewers for 8 with 9 and 11 with 13
- [x] Chapter 8: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 9: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 11: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 13: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Group B clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group B rerun: every count as AGENTS.md lists, every Break it reproduced. Done 2026-12-24: the starting states of Chapters 8 to 13, 26 to 28, 32, 35, 36, 38 and 41 to 47 as listed; the app passes 301 with `npm test`, serially, and 308 at concurrency 7 with the CDC, Redis bus and promtool opt-ins; Chapter 13's 4 Docker tests pass. The Kafka, vector and media opt-ins weren't rerun, since nothing they use changed: run them once more at the end of Group C

### Noted for Group B (2026-12-24, before it starts)

- The owner said there is allowance for Group B. Ask again before Group C.
- Chapter 8: "Keeping Systems in Sync" is DDIA 452-453, not 452-454, in the text and in Read alongside.
- Chapter 13: `supervisor.mjs` line 39 compares `import.meta.filename` with `process.argv[1]`, so it does nothing when run through a symbolic link, as `migrate.mjs` did before Chapter 4's fix.
- Chapter 9: Group A already changed `jobs.mjs` (`fetchTitle` reads about 1 MB as a stream, with a pattern that can't backtrack). Its reviewer starts from that version.
- Give the reviewers starting states built after commit 872f184, because Chapters 4's and 6's tests changed last.

## Group C: Chapters 1, 2, 3, 5, 12 and 14, Start here, the part pages, the reading

- [x] Reviewers started 2026-12-24 (the owner said to start Group C): 1 with 2, 3 with 5, 12 with 14, Start here with the part pages, reading reviewer for Start here and Chapters 1 to 5; clarity reviewers for Start here, the part pages, 1 and 2, for 3 with 5, and for 12 with 14
- [x] Chapter 1: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 2: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 3: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 5: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 12: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [x] Chapter 14: findings reproduced, fixed, rerun, doc and `book/`, ERRATA, committed
- [ ] Start here (Lab setup for an M1 Mac, timeline, contents) and the part pages: fixed, exported, committed. All but Part I's hours and weeks, which wait for the owner's choice (a fifth week, or four with corrected hours; asked 2026-12-24)
- [ ] Reading review of Start here and Chapters 1 to 5: fixes in, exported, committed
- [x] DDIA page ranges of Chapters 1 to 14 rechecked by the range rule. Checked 2026-12-24: three sections end a page early, because the next one starts at the top of a page. Fixed in Chapters 4 and 10; Fixed in Chapter 8 too. "The Slippery Concept of a Transaction" is 222-232 (Chapter 4), "Keeping Systems in Sync" 452-453 (Chapter 8, twice), "Thrift and Protocol Buffers" 117-121 (Chapter 10)
- [x] Group C clarity review: every chapter's obscure words defined or linked, thin passages explained more, in the doc and `book/`, ERRATA, committed
- [x] Group C rerun: every count as AGENTS.md lists, every Break it reproduced

### Noted for Group C by Group A's reviewers (not yet reproduced)

- Chapter 5, `start-server.mjs`: with the port already in use, Express 5 passes the listen error to the callback, so the app dies with `TypeError: Cannot read properties of null (reading 'port')` and never says `EADDRINUSE`. Both of Group B's reviewers saw it. Fix: `app.listen(port, (err) => { if (err) throw err; ... })`.
- First used without a definition, in Chapter 1: TTL (step 2), reverse proxy (step 6), RPC (step 8). In Chapter 5: SIGTERM and SIGKILL, Kubernetes and VMs, `image: postgres:16`, Dockerfile, service account, revision, canary. In Chapter 12: autovacuum, libuv's thread pool. The clarity reports in the scratchpad (`rev/clar-b1`, `rev/clar-b2`) propose definitions.

- Chapter 5, Step 5: the two `read -rs NAME   # paste ...` lines print `zsh: not an identifier: #` in zsh, unless `INTERACTIVE_COMMENTS` is set. Move the comments out of the commands.
- Chapter 5, Step 5: its definition of an advisory lock becomes a pointer to Chapter 4, once Chapter 4 defines it.
- Chapter 3, Check 2: "with backoff" is the word's first use in the book, undefined.

## Wrap-up

- [x] ERRATA section "Parts I and II, audited on <date>", naming the chapters done and not done
- [x] AGENTS.md contract notes, counts and Progress updated
- [ ] Report to the owner, with the clarity counts per chapter and any decisions to ask
