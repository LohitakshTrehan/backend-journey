# Master prompt: visuals that make the hard parts easier

Written 2026-12-24 at the owner's request: "in whole book, images are way less in each chapter and each parts. find where its difficult text and see if an image or a gif can help. create something other than text ... like maybe interactive thing if thats supported by claude docs ... goal is to simplify things using visual learning. make sure you dont make mistakes while creating, created assets should be of highest quality and inserted in doc at proper points where they are intended to."

Start a fresh session (the owner picks the model) and say "Read `prompts/visuals.md` and do it". Read `AGENTS.md` first: the chapter format, the verification standard, the doc connector's pitfalls (widgets included), the tab and widget ids, and every decision. Don't reopen a decision the owner made.

## Where the book stands

On 2026-12-24 the book had 63 pictures in 60 chapters and 7 part pages:

- **One picture per chapter,** almost everywhere.
- **None** in Chapters 2 (networking), 4 (SQL), 5 (shipping it) and 7 (security), or on any part page.
- **More than one** only in Chapter 47 (four) and Chapter 58 (two).

Chapters run 3,200 to 10,500 words, so most hard ideas are carried by words alone. Each existing picture is a widget, listed in AGENTS.md beside its tab. `book/` shows each one as a PNG screenshot through `DIAGRAMS` in `tools/postprocess_book.py`.

## The job

1. Find the passages a learner is most likely to stall on.
2. Where a visual would make one clearly easier to grasp, design that visual, build it, check it, and place it at the exact point in the doc where it helps.
3. Then export to `book/`.

The aim is understanding, not decoration: every visual must earn its place by making a specific hard idea easier. A chapter that reads well with its one picture can stay as it is.

## What Claude Docs can show

Read the connector's guides before building anything: `guide` with `topic.index`, `topic.diagram`, `topic.charts` and `topic.uploads`. Their rules override anything here that disagrees. On 2026-12-24 they said:

- **Diagram:** a widget node whose code is one React module returning an `<svg>`. It is shown where an `embed` block points at it. Colors are theme tokens (`var(--cds-...)`), so it works in light and dark.
- **Chart:** a widget whose code is one `<claude.Visualize>` tag. It draws from declared rows, so every number on it comes from data. Use it for anything placed on a scale.
- **Interactive and animated widgets are supported:**
  - React state (`useState`), inline handlers (`onClick`, `onMouseEnter`), and inputs such as sliders and buttons beside the svg in one `<div>`.
  - Dragging with `onPointerMove`.
  - Motion through a `transition` style, or `setInterval` inside `useEffect`.
  - The guides refuse `<animate>`, `<set>`, `<foreignObject>`, `querySelector`, `setAttribute`, window size and a few others.
- **Images:** a file uploaded to the doc's artifact becomes a blob, cited as `![alt](blob/<id>)`. Upload only when no pending block is left: an upload can show the owner an approval card and stop the turn.
- **Screenshots:** `read` with `{"kind":"screenshot"}` shows how a widget renders, and saves a PNG.

So the options, in order of preference:

1. **An interactive widget,** when the idea is a process or a trade-off the learner should play with. Use step-through controls, a slider that changes a parameter, a "play" button for an animation, or hover to see which part is which. Examples: a token bucket filling and draining as requests arrive; two transactions stepping through a write skew; Raft electing a leader as you cut nodes off; temperature reshaping a softmax.
2. **A static diagram,** when the idea is a shape: a layout, a flow, a structure or a comparison.
3. **A chart,** when the idea is numbers the chapter already quotes from a real run.
4. **An uploaded image or GIF,** only for things a widget can't draw: for example a real screenshot of a tool's interface the learner will see (Grafana, Jaeger, k6's summary), taken from a real run in the sandbox. Check first that a GIF animates in the doc and in the exported `book/` (Step 1); prefer an animated widget when it can show the same thing, because widgets follow the theme and can be edited and commented on.

## Rules that keep the quality high

These are the owner's "make sure you don't make mistakes". Every visual meets all of them before it ships.

- **Correct, to the source.** Every label, arrow, number and step matches the chapter's text, the lab's reference code, and primary sources (RFCs, official docs). Put in no number the chapter doesn't already quote from a real run, and invent no durations, sizes or percentages. If a visual needs a number the book doesn't have, measure it in the sandbox first and quote it in the text as well, labeled with its date.
- **Simulations compute; they don't pretend.** An interactive widget that simulates an algorithm (a token bucket, BM25, consistent hashing, a softmax, LOOK scheduling, a vector clock) does so with real code: pure functions at the top of the module. Copy those functions into a scratch test and check them against the lab's reference solution on at least ten inputs, edge cases included (an empty bucket, a clock step back, temperature near 0, a key that hashes to the ring's end). Record the check in the progress file.
- **No spoilers.** A visual may show what an algorithm does, but never the lab's solution code, a Hard problem's answer, or a Check answer outside its toggle. Where a visual would answer a Check question, put it after that section, or leave that case out.
- **The default view teaches alone.** An interactive or animated widget starts paused, in a state that makes sense as a still picture. That frame is what `book/` shows, and what a reader sees before touching anything. Animation runs only when the reader presses play, and every animation has pause and step controls. Nothing moves forever on its own.
- **Readable.**
  - Follow the guides' look: theme tokens only, `fill` on every `<text>`, one accent color for what matters, and one arrow marker.
  - Every `<text>` gets a literal `data-claude-text-id`, and no variable is named `top` (AGENTS.md's widget pitfalls).
  - Use plain words in labels, as the book's style asks, with no label under about 12 px and nothing overlapping.
  - Use the `viewBox` width the guides give (760), so visuals match across the book.
- **Accessible.** `role='img'` and an `aria-label` naming what the picture shows. Each control has a visible label. Nothing is told by color alone.
- **Placed where it helps.**
  - The visual goes right after the sentence that introduces the idea, or right before the paragraph it unpacks, never at a section's end "for reference".
  - Its embed `caption` says what it shows.
  - A sentence beside it tells the reader what to look for, or what to try ("Drag the slider past 2 and watch every step overshoot").
  - The text around it doesn't repeat what the picture already says, so cut words it makes redundant. Don't remove a fact the picture lacks.
- **Seen before shipping.** Screenshot every widget after publishing, and again in each state the controls reach that matters: the default, one step in, the end, and the extremes of each slider. Read each screenshot and fix any overlap, cut-off text or wrong value. Check dark mode if a screenshot can show it; if it can't, check that only theme tokens are used.
- **Chapters stay independent,** and the book's structure, numbering and timeline don't change. A visual adds to a chapter. It doesn't move sections, rename headings or change a lab. If a chapter's hours would grow because of new visuals (they shouldn't: visuals should make reading faster), tell the owner.

## How to run it

1. **Learn the tools on a scratch doc,** never the book. Make a throwaway Claude Doc and build in it:
   - one interactive widget (a slider and a step button),
   - one animated widget (play, pause and step),
   - one chart,
   - one uploaded PNG and one GIF.

   Then check four things:
   - what each looks like in a screenshot;
   - whether the GIF animates in the doc;
   - what each exports as in the markdown export (an interactive widget should export as a `*Diagram: ...*` placeholder, as today's do; check it);
   - how `tools/postprocess_book.py` handles each.

   Write what you learn under "Sandbox notes" or the connector pitfalls in AGENTS.md, then delete the scratch doc (ask first: deleting asks the owner to confirm).
2. **Take stock.** List every existing visual per tab: what it shows, whether it's static or interactive, and whether it has a problem (overlap, a stale label, a wrong value). Fix a broken existing visual in place: keep its widget id and its text ids, and redraw only what's wrong.
3. **Find the hard passages,** with fresh reading reviewers in parallel, one per part. Give each the part's `book/` files and this brief:
   - Read as the owner would: an experienced frontend engineer, new to backend.
   - List the 3 to 6 passages per chapter where a learner is most likely to stall, re-read or misunderstand.
   - For each passage, give:
     - the exact heading and opening words;
     - why words struggle there (a process over time, many moving parts, a spatial layout, a trade-off with a knob, numbers that need a scale);
     - the visual that would help, and its kind (interactive, static, chart or image);
     - what it would show, step by step;
     - where its facts come from (a code file, a quoted measurement, an RFC).
   - Rank them by how much the visual would help.
   - Reviewers report and never edit.

   Seeds to check, not a list to build: Chapter 2's handshakes (TCP, TLS 1.3, DNS lookup) as one stepped timeline; Chapter 4's B-tree lookup and a query plan; Chapter 5's path from a commit to a running server; Chapter 7's attacks (XSS, CSRF, SSRF) as request flows with the defense marked; Chapter 16's LSM writes, flushes and compaction, stepped; Chapter 19's replication lag and read-your-writes; Chapter 20's ring, with nodes you add and remove; Chapter 21's anomalies as two timelines you step through; Chapter 23's Raft election and log; Chapter 27's token bucket and sliding window against the same burst; Chapter 29's Snowflake bit layout; Chapter 33's oversell race and its three fixes; Chapter 34's postings as T-accounts; Chapter 35's inverted index and BM25 with its knobs; Chapter 37's event-time windows and watermark; Chapter 38's burn-rate windows; Chapter 40's BPE merges and sampling knobs; Chapter 42's vectors and cosine similarity; Chapter 44's recall@k, MRR and nDCG on one ranked list; Chapter 49's threshold sliding along precision and recall; Chapter 50's tree splits; Chapter 51's backward pass through a small graph; Chapter 52's convolution sliding over an image; Chapter 53's attention weights and the causal mask; Chapter 57's memory reordering and the ring buffer's two indexes; Chapter 58's elevator under LOOK. Check each against the stock list: a chapter whose one picture already shows it needs something else, or nothing.
4. **Plan, then ask.** Write `prompts/visuals-plan.md`: one row per proposed visual (chapter, passage, kind, what it shows, source of truth, size estimate S, M or L). Expect about 2 to 4 new visuals in a typical chapter, more in the densest, and none where nothing is hard. Add at least one for each of Chapters 2, 4, 5 and 7, and consider a small map for each part page (how its chapters build on each other). Show the owner the plan's totals and the part order. **Build a pilot:** two chapters, one systems chapter and one ML chapter (for example 21 and 53, but only from parts whose audit is done: check each audit's progress file), each with a static, an interactive and, if planned, an animated visual. Then stop and ask the owner to look at them in the doc and approve the style before building the rest. The house style the owner approves goes into AGENTS.md's Decisions.
5. **Build, one chapter at a time,** in the order the owner will read: Part I first (they start on 2027-01-04), then II, III, IV, V, VI, VII. For each visual:
   - Draft it.
   - Check its simulation functions against the reference (above).
   - Create the widget and embed it in the same `batch`, as `topic.diagram` shows.
   - Add or trim the sentence beside it.
   - Screenshot each state, read the screenshots, and fix what's wrong.
6. **Review each part fresh** once its visuals are in: one reviewer per part, given the screenshots, the widget code and the chapter. The reviewer checks every visual for technical errors, labels that disagree with the text or code, spoilers, readability and placement, and tries each control's extremes. Reproduce each finding before fixing it.
7. **Export.** For each changed tab:
   - Export it, and run `tools/postprocess_book.py`.
   - Save each new widget's default-state screenshot as `book/images/chNN-<name>.png`, and add its title's start to `DIAGRAMS`; the start must be unique.
   - Give an interactive widget an image alt text saying what it shows, and a short line after it in the doc saying it's interactive in the living book (the PNG can't be).
   - Check the export changed only what you meant to: diff it against the last `book/` file, then run `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`.
8. **Record and commit.**
   - Add each new widget's id to the chapter's entry in AGENTS.md's tab list, as the existing ones are ("its ring widget `...`").
   - Add an ERRATA row per part ("visuals added", listing each visual and any fix to an old one).
   - Tick the progress file.
   - Commit each chapter on its own, and push: the branch, then `main` fast-forwarded.
   - No lab changes, so `reference-solutions` isn't touched.

## Running beside the audit prompts

The audits of Parts I and II (`prompts/audit-parts-1-2.md`), of Part III (`prompts/audit-part-3.md`), of Part IV (`prompts/audit-part-4.md`), of Parts V and VI (`prompts/audit-parts-5-6.md`, `prompts/audit-parts-5-6-rest.md`) and of Part VII (`prompts/audit-part-7.md`) edit the same doc tabs and `book/` files. Never add visuals to a part while its audit is running: both would edit and export the same tabs, and one export would undo the other. Every part now has an audit prompt, waiting or running, so add visuals to a part only once its audit is done. Run the audit of Parts I and II before adding visuals to them: the owner reads them first, from 2027-01-04. If any audit runs at the same time on another part, fetch and merge before every commit, and keep ERRATA rows to your own chapters.

## The budget

The owner's weekly allowance is limited, and the audits draw on it too. Visuals cost many connector calls and screenshots. Work part by part, finishing each part completely (built, reviewed, exported, committed, pushed) before the next, and stop between parts when the allowance runs low. Before each part, ask the owner to check `/usage` if you can't see it. Keep `prompts/visuals-progress.md` current, so a later session can pick up exactly where this one stopped. Keep the main session's reading small: reviewers carry the long reads.

## When you finish

Tell the owner, plainly:

- how many visuals were added, per part and of each kind;
- which old visuals were fixed;
- what couldn't be checked (for example dark mode, if no screenshot shows it, or a GIF that doesn't animate in `book/`);
- anything that needs their decision.

Don't call a visual right unless it was screenshotted, read and reviewed.
