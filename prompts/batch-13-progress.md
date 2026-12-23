# Batch 13 progress

The session writing batch 13 (`prompts/batch-13.md`) keeps this file current, so a restarted session can pick up where it stopped.

## How to resume

1. Read `AGENTS.md` (`CLAUDE.md` imports it), `prompts/batch-13.md`, `prompts/batch-12.md` (its standing rules) and this file.
2. The `reference-solutions` worktree: `git fetch origin reference-solutions && git worktree add <scratchpad>/refsol reference-solutions`. Batch 13's references go in `solutions/labs/ch58-state-machines/`, `ch59-.../` and `ch60-.../`, each committed core first, then each follow-up on its own, so `git diff` measures the follow-ups.
3. Starters: `python3 tools/stub_java.py REF DEST --check --drop-imports` (new markers: `// learner: hidden (Step N)` ... `// learner: end` leave a follow-up's facade methods out of the starter).

## The owner's choices (2026-12-23)

- 58: the elevator's clock is a `step()` the tests call. 59: movie booking's holds live in memory only. 60: the mock interview's sealed prompts are a meeting room scheduler, an in-memory file system and a snake and ladder game, with Claude as the default interviewer.
- **Timeline** (approved): Chapters 59 and 60 take two weeks each (12 to 16 hours). Part VII becomes weeks 75 to 83, 54 to 72 hours, ending Aug 6, 2028. Edits to make with the indexes: Start here's intro "21 optional weeks" to 23, timeline paragraph "low-level design part 7 more" to 9, table row VII (75-83, 54-72, Aug 6, 2028), contents paragraph "week 75 to week 81" to 83, the roadmap label `lld-weeks` "Weeks 75–81" to "Weeks 75–83" (new screenshot); the Part VII page's intro "week 81" to 83 and rows 59 (12–16, 80–81) and 60 (12–16, 82–83).

## Checklist

- [x] Owner's choices and the timeline
- [x] Chapter 58 lab: reference (refsol commits 5220ebe, 07e314d, 830a6ee, 0a928e1), starter, counts (30 fail; 16, 23 of 37, 37, 43), random order, Maven 3.10.3, 62 mutants (3 equivalent pass)
- [x] Chapter 58 doc: tab `5bfeb1aa-2066` (order `b58` under Part VII), body `7fbcbf86-a071`, elevator widget `054a98f1-1c3c` (`book/images/ch58-elevator-design.png`), vending widget `38a6cd0a-7ce5` (`book/images/ch58-vending-states.png`); draft `<scratchpad>/drafts/ch58.md`; export identical to the draft
- [x] Chapter 58 committed and pushed (50379a6)
- [x] Chapter 59: lab (refsol e415b10 core, then 237f303, c39524f, 910e097, bbdc5fc, 6f887fb, e6d8812), 65 mutants (1 equivalent passes), doc tab `2ee6ef4e-4bca` (order `b59`), body `e1aa8943-4f4e`, hold widget `ee2bdcf9-3881` (`book/images/ch59-booking-hold.png`); ARM run 51279760573 started
- [x] Chapter 60: lab (refsol 726cc66 core, then 6a319ac, 0accee9, 40a4a86, 17ca078, 0206301, 5ce40ee, 691b3ed, 904e408 and the last), 108 mutants (3 pass: 1 equivalent, 1 memory only, 1 unobservable without a hook), doc tab `a0dd080a-425e` (order `b60`), body `f6fccda3-b63d`, queue widget `ff91eae1-8c9a` (`book/images/ch60-queue-worker.png`)
- [x] Indexes and the timeline edits (Start here, the roadmap, the Part VII page, book/README.md, README.md, labs/README.md)
- [x] Reviews (one technical per chapter, one reading; reports in the session's scratchpad), every finding fixed (ERRATA's five rows of 2026-12-23), mutants rerun until only equivalent, alternative or nearly equivalent ones pass
- [x] Final report; propose Part VII's audit
