# Interactive pictures that open from a clone: progress

What this is: the Decision of 2026-12-25 in `AGENTS.md`, "Interactive pictures open from a clone". How to build and check a page: step 4 under "Repo layout and sync" there.

Rules: no change to a widget's behavior or a chapter's text, except the line under each picture. A mistake found in a picture is reported to the owner, not fixed. Stop if another session is editing the book. Commit and push each part when it's finished.

- [x] Pilot: Chapter 20 (4 pages)
- [x] The owner approved the rest (2026-12-25), and the pilot is on `main`

Each part: read its widgets, save, build, check, look at every sheet, write the lines (`tools/postprocess_book.py` on a fresh export, or its `play_line` on the chapter), compare an export, check the links, commit, push.

- [x] Part I and its page (13)
- [x] Part II and its page (19)
- [x] Part III and its page (27 more)
- [x] Part IV and its page (35)
- [x] Part V and its page (26)
- [x] Part VI and its page (20)
- [x] Part VII and its page (16)

All 160 are done (2026-12-25). Each page matched the same widget built a second way at every step, about 13,400 steps in all, and its first state matched its picture. An export of one chapter in each part came out the same as `book/`.

Not checked: a Mac, Safari or Firefox; the dark colors against the doc's own (its screenshots are light only); and the pages against the doc by clicking through both.
