# Progress: visuals that make the hard parts easier

The session running `prompts/visuals.md` ticks each item as it finishes, so a later session can resume. Started 2026-12-25, for Parts I and II only, with a pilot of one chapter instead of two (the owner's instructions).

Every part is in scope, all seven, in reading order. Each part waits for its own audit to finish (`audit-parts-1-2`, `audit-part-3`, `audit-part-4`, `audit-parts-5-6` and `audit-parts-5-6-rest`, `audit-part-7`): check that audit's progress file before starting the part.

## Setup

- [x] Guides read: `topic.index`, `topic.diagram`, `topic.charts`, `topic.uploads`
- [x] Scratch doc: an interactive widget, an animated widget, a chart, a PNG and a GIF built, screenshotted and exported; `postprocess_book.py`'s handling checked; findings in AGENTS.md. Whether the GIF moves in the doc needs the owner's eyes
- [ ] Scratch doc deleted (with the owner's confirmation): "Scratch: widget tests", https://claude.ai/artifact/2UV7FmSHVmS27UxPZgDXNZ
- [x] Stock list, Parts I and II: ten pictures, eight with a small fix to make (in `visuals-plan.md`)
- [x] Hard passages found for Parts I and II: `visuals-report-part-1.md` (24 candidates) and `visuals-report-part-2.md` (29)
- [x] `prompts/visuals-plan.md` written: 44 visuals (18 in Part I, 26 in Part II), totals shown to the owner on 2026-12-25
- [x] Pilot built: Chapter 2, four visuals (DNS static, slow start and handshakes interactive, lost packet animated)
  - [x] Simulations checked: slow start against a real CUBIC connection at 100 ms (10 sizes) and a packet-by-packet model (40 settings); the lost packet against a reassembly model (70 states); the handshakes timed with curl on the same link (100, 204 and 306 ms)
  - [x] Every state rendered in light and dark, and at phone width, with `tools/widget_shots.mjs`; first states screenshotted in the doc
  - [x] Fresh review: 14 findings, three of them high (arrows that showed the wrong cause of the wait, a slider that often did nothing, a lost packet that didn't say whose it was). Fixed, except: the phone's small labels (the 760 frame causes them; reported to the owner), "roughly 14 KB" in the text beside 14.6 KB in the picture, and a "Replay" label
  - [x] Exported, `DIAGRAMS`, ERRATA, AGENTS.md, committed
- [x] Pilot approved by the owner (2026-12-25: "Build the rest"); house style in AGENTS.md's Decisions

## Part I: Chapters 1 to 5

- [x] Visuals built and checked: 18, with the pilot's four; every simulation against an independent model or the real program, every state in light and dark
- [x] Fresh review done: 11 findings (four high) and 8 smaller ones, all fixed
- [x] Exported, images and `DIAGRAMS` added, quotes and style checked
- [x] AGENTS.md widget ids, ERRATA row, committed per chapter and pushed

## Part II: Chapters 6 to 14

- [x] Visuals built and checked: 26 (19 interactive, 6 static, one screenshot), and six older pictures fixed; every simulation against Postgres, Redis, Prometheus, Docker, Chromium, Node or the reference code, every state in light and dark, every first state at phone width
- [x] Fresh review done, two reviewers: 34 findings (five high), all fixed, and the checks rerun
- [x] Exported, images and `DIAGRAMS` added, quotes, gold phrases and style checked
- [x] AGENTS.md widget ids, ERRATA row, committed per chapter and pushed

## Part III: Chapters 15 to 24

- [ ] Visuals built and checked
- [ ] Fresh review done, findings fixed
- [ ] Exported and checked
- [ ] Recorded, committed, pushed

## Part IV: Chapters 25 to 39

- [ ] Visuals built and checked
- [ ] Fresh review done, findings fixed
- [ ] Exported and checked
- [ ] Recorded, committed, pushed

## Part V: Chapters 40 to 47

- [ ] Visuals built and checked
- [ ] Fresh review done, findings fixed
- [ ] Exported and checked
- [ ] Recorded, committed, pushed

## Part VI: Chapters 48 to 54

- [ ] Visuals built and checked
- [ ] Fresh review done, findings fixed
- [ ] Exported and checked
- [ ] Recorded, committed, pushed

## Part VII: Chapters 55 to 60

- [ ] Visuals built and checked
- [ ] Fresh review done, findings fixed
- [ ] Exported and checked
- [ ] Recorded, committed, pushed

## Finish

- [x] Report to the owner for Parts I and II (2026-12-25)
- [ ] Report to the owner for Parts III to VII: counts per part and kind, old visuals fixed, what couldn't be checked
