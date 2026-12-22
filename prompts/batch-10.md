# Master prompt: batch 10, Part VI Chapters 48 to 51

Written 2026-12-22, at the end of the session that audited Part V and planned Part VI. Paste it into a new session, or say "Read `prompts/batch-10.md` and do it".

## The job

Write batch 10 of *From the Browser Down* completely: the Part VI page and Chapters 48 to 51, the first four chapters of Part VI (machine learning foundations, optional). "Completely" means, for each chapter, the doc tab, the lab (starter and tests), the reference solution on `reference-solutions`, the export to `book/`, ERRATA and `CLAUDE.md`. Commit and push each chapter once it is finished, so a hard stop loses little. Then run the batch's reviews and fix what they find.

Read `CLAUDE.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, and every decision. The decision for this batch is "Part VI's plan" (2026-12-22), with its Kaggle rule. This prompt adds what `CLAUDE.md` doesn't hold.

## Standing rules (the owner's, unchanged)

- **The repo is public.** No DDIA or other copyrighted extracts, no Google internals (system names, dashboards, bugs, people), no secrets, and the owner's email nowhere. No dataset is committed: each lab downloads its data with a script, into a `.gitignore`d folder. Sandbox workarounds (proxy CA certs, `NODE_USE_ENV_PROXY`, mirror image names, the CPU wheel index for PyTorch) never go into the book.
- **Chapters are independent.** Part VI's labs are standalone folders in `labs/`; nothing in `notes-app/` changes. If a lab seems to need an earlier chapter's code (Chapter 40's sampling, for instance), copy the small piece into the lab and say so, as Chapter 31 copied `backoff.mjs`.
- **Ask first** before changing the book's structure, plan, numbering or timeline: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Doc first, then `book/`.** Never hand-edit `book/` alone. Exports now carry widget text (see `CLAUDE.md`'s pitfalls): copy only the changed lines, or fix `postprocess_book.py` to drop them first (better, and then every export diffs clean again; check that every earlier chapter still exports identical to `book/` after the fix).
- **No pull requests** unless the owner asks. **Never merge `reference-solutions` into `main`.** Never commit solutions to `main`.
- **Be honest.** Never say something works unless it ran; label estimates approximate; record what wasn't verified in ERRATA.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **Do the better fix**, even when it takes more effort: close every wrong implementation the tests accept unless it's equivalent to the reference, in the learner's code and in the chapter's complete code alike.
- This session's GitHub connection can't delete remote branches: ask the owner to.

## What is decided (details in `CLAUDE.md`, "Part VI's plan")

- **Weeks and hours:** two weeks a chapter, 12 to 16 hours each: 48 is weeks 61 and 62, 49 weeks 63 and 64, 50 weeks 65 and 66, 51 weeks 67 and 68. Part VI is weeks 61 to 74 (84 to 112 hours), ending Jun 4, 2028, as Start here says. If a chapter's real hours come out different, show the owner the exact timeline edits and wait.
- **Batches:** this batch is 48 to 51; batch 11 is 52 to 54.
- **Language and tools:** Python 3.12 (Start here installs `python@3.12` and `uv`), a `pyproject.toml` and `uv.lock` per lab, `pytest`. NumPy in every lab; scikit-learn in 49 and 50; PyTorch only in 51, to check the learner's gradients. Pin versions, and check each against PyPI on the day.
- **Shape of every chapter:** build the core idea from scratch in NumPy, then use the library, and compare the two (results and speed). Every lesson explains each option it names with an example and its pros and cons, as in Parts IV and V. Every chapter has a section on ML in production, aimed at the owner's L6 goal: leakage, skew between training and serving, offline against online metrics, A/B tests and monitoring, each where it fits.
- **Our own labs.** Karpathy's Zero to Hero (micrograd), Google's ML Crash Course and 3Blue1Brown are reading, not skeletons to copy. Design the starters, tests and steps ourselves.
- **Data:** open data a script downloads with no account. Kaggle is an extra (the owner's rule): its competitions go in Hard problems, scored on their leaderboards, and its Learn courses in Go deeper. The Mac is always the main path; Kaggle's free GPU matters from batch 11 on.
- **The labs:**
  - **48, Just enough math for ML:** derivatives and gradients by hand, checked numerically with central differences; vectors and matrices as NumPy arrays; least squares in closed form (the normal equations, and `lstsq` for why) against batch, mini-batch and stochastic gradient descent, on synthetic data with a known answer; learning rate too small, too large and divergent; softmax and cross-entropy, and why the log-sum-exp trick, back to Chapter 40's sampling (temperature is dividing the logits). It keeps Chapter 45's promise that Part VI explains gradient descent.
  - **49, The ML workflow:** a spam classifier on the UCI SMS Spam Collection (CC BY 4.0; check the license and the download URL on the day): a train, validation and test split; TF-IDF features; logistic regression from scratch (gradient descent from 48, with L2), then scikit-learn's; precision, recall, F1, the confusion matrix, a threshold chosen for a target precision, ROC and PR curves; cross-validation; and a planted leakage bug the tests catch (for example, TF-IDF fitted on all the data, or duplicates across the split). Kaggle's Titanic or NLP with Disaster Tweets is a Hard problem.
  - **50, Classic models:** a decision tree from scratch (Gini or squared error, depth and leaf limits), then scikit-learn's trees, random forests and gradient boosting (`HistGradientBoostingRegressor`), on California housing (`fetch_california_housing` downloads it; check its source and license); RMSE and MAE, a baseline first, feature importance and its traps; k-means from scratch (k-means++ start, inertia, the elbow) against scikit-learn's. Kaggle's House Prices is a Hard problem.
  - **51, Neural networks from scratch:** our own autograd, first on scalars (a `Value` with `+`, `*`, `tanh`, `exp`, backward by topological order), then on NumPy arrays (matmul, broadcasting, and its gradient); a small multilayer network trained with it (scikit-learn's 8×8 digits, which ship inside the library), each gradient checked against PyTorch's and against central differences. Kaggle's Digit Recognizer is a Hard problem.
- **Tests:** fast on the CPU (the suite in well under a minute), on small seeded data with tolerances; none downloads anything (the download scripts are checked separately, once). Full datasets run only in the chapter's experiments, whose numbers the text quotes as the sandbox's, labeled; the learner records their own on the Mac.

## Verifying in the sandbox

- **Python:** `uv` and Python 3.12 (`uv python install 3.12` if missing). Each lab: `uv sync`, then `uv run pytest -q`. The starter must fail the counts the chapter states, and the reference pass. Run the suite twice in a row and in random order (`pytest-randomly`, or `-p no:cacheprovider` with a shuffled order) to catch shared state; there are no databases, so no per-file database is needed.
- **PyTorch:** the CPU wheel from `download.pytorch.org` in the sandbox (Chapter 45's note), never in the book: the book installs `torch` from PyPI, which on Apple silicon includes MPS. 51 uses PyTorch only on the CPU.
- **Mutants:** Python mutants must import and run, as Go's must build (CLAUDE.md, "Mutants must build"); check each one does.
- **Numbers:** every number the text quotes comes from a run in the sandbox (CPU), labeled; no Mac speeds.
- **Links:** every link's status and title. Kaggle's pages render with JavaScript, so quote only what their titles show, or what a page's static HTML or a public API returns; say so in ERRATA. YouTube through oEmbed (standing approval).
- **Downloads:** run each download script once, check the file's size and a checksum, and write the checksum into the script so a changed file fails loudly.

## Readings to place (check each before citing)

- Start here's contents rows name "AlgoMaster ML: Mathematical Foundations" (48), "Core ML Concepts" (49), "Supervised Learning, Unsupervised Learning" (50) and "AlgoMaster Deep Learning: Foundations" (51). Find the course and its specific lessons, and check their titles: AlgoMaster's 404 pages can answer 200. If AlgoMaster has no such course, tell the owner and cite what it does have; don't invent a URL.
- Free: 3Blue1Brown's Essence of Linear Algebra and Neural Networks series (YouTube, through oEmbed); Google's Machine Learning Crash Course (49 and 50, Start here's Companions); Karpathy's "The spelled-out intro to neural networks and backpropagation: building micrograd" (51); scikit-learn's user guide pages for each model used; the UCI dataset page; Kaggle Learn's Intro to Machine Learning and Intermediate Machine Learning (Go deeper); Kaggle competitions for Hard problems (Titanic, NLP with Disaster Tweets, House Prices, Digit Recognizer), checked by title.
- Jordan has no life has nothing mapped to 48 to 51 (its recommendation videos are for 54).
- DDIA: none in this batch (Part VI cites DDIA only in Chapter 54), so the owner needn't upload the PDF for batch 10. Start here's rows 48 to 51 show no DDIA pages; keep it so.
- Kaggle's 5-Day Gen AI Intensive is already in Part V's Go deeper; don't repeat it here.

## New tabs and folders

- **The Part VI page** is a new Part tab, order `b6`, like the Part V page batch 8 made: its intro (optional; what it's for; the Mac first and Kaggle's GPU later), a table of its seven chapters (names as mention chips once written, hours, weeks), and a note on time. Its chapters nest under it with orders `b48` to `b54`.
- **Folders:** `book/part-6-ml-foundations/` (Part V used `part-5-ai-engineering`), `labs/ch48-math/`, `labs/ch49-workflow/`, `labs/ch50-classic/`, `labs/ch51-autograd/` (adjust to the chapter titles if they read better), and on `reference-solutions`, `solutions/labs/<same>/`.
- **Indexes:** the Part VI page, Start here's "Written so far" and labs paragraph, `book/README.md`, the root `README.md` (progress and Layout), `labs/README.md`, `solutions/README.md`, `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py`, and `CLAUDE.md` (tab ids, test counts, starting-state counts, Progress, a contract line per lab).

## Order of work

1. Read `CLAUDE.md`, `book/00-start-here.md`, the Part V page and Chapter 40 (sampling and softmax, which 48 returns to), and Chapter 45's lesson on LoRA and training (48 explains what it took for granted).
2. Set up Python, uv and the CPU PyTorch wheel; download each dataset once; check AlgoMaster's ML and Deep Learning courses exist. Report any blocker to the owner before writing around it.
3. For each chapter, in order: the lab first (starter, tests, reference; the starter fails and the reference passes), the experiments' runs, then the draft, rendered with `tools/render_draft.py`, the doc tab, the export, `check_quotes.py`, the curly-quote and sentence-length checks, then commit and push.
4. Every index, as above.
5. Reviews: one fresh technical reviewer per chapter (each with a scratch folder, writing wrong implementations in the learner's code and the complete code, checking each mutant imports and runs), and one reading reviewer for the Part VI page and all four chapters. Reproduce every finding, fix it, log it in ERRATA, and re-run every accepted wrong implementation until only equivalent ones pass.
6. A final report: what ran and passed, and what wasn't verified (anything on the Mac, MPS, Kaggle's pages beyond their titles, any link that couldn't be checked). Then propose batch 11 (Chapters 52 to 54) and wait.

## Usage limits

The owner watches a weekly usage limit (on 2026-12-22 it was 87% spent, resetting Friday). Keep `prompts/batch-10-progress.md` as a checklist (each chapter's lab, runs, doc, export, commit; the indexes; the reviews), updated and pushed as items finish, so a stop at any point resumes from it. If the owner asks for automatic resumption, do it as batch 8 did, with a scheduled task that reads the checklist, and delete the task when the batch ends.

## Waiting on the owner (not blocking)

- Delete the old branches listed in `CLAUDE.md`'s "Pending for the owner", and `claude/beautiful-cori-yuav6j` (batch 9, the Part V audit and this plan, fully merged) once that session ends.
- Run Start here's Lab setup and Chapter 1's lab on the Mac before 2027-01-04.
- Install Python 3.12 and uv before Chapter 45, which Part VI uses too.
