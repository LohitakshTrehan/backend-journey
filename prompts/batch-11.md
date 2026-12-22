# Master prompt: batch 11, Part VI Chapters 52 to 54

Written 2026-12-22, at the end of the session that wrote and reviewed batch 10 (Chapters 48 to 51). Paste it into a new session, or say "Read `prompts/batch-11.md` and do it". Ask the owner to upload the DDIA first-edition PDF at the start: Chapter 54 cites its chapters 10 and 11.

## The job

Write batch 11 of *From the Browser Down* completely: Chapters 52 to 54, the last three chapters of Part VI (machine learning foundations, optional). "Completely" means, for each chapter, the doc tab, the lab (starter and tests), the reference solution on `reference-solutions`, the export to `book/`, ERRATA and `CLAUDE.md`. Commit and push each chapter once it is finished, so a hard stop loses little. Then run the batch's reviews and fix what they find. Part VI is then complete: propose its audit, as Part V had on 2026-12-21, and wait.

Read `CLAUDE.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, and every decision. The decisions for this batch are "Part VI's plan" (2026-12-22), with its Kaggle rule, and "Batch 11's defaults" (2026-12-22). Read batch 10's four ERRATA rows of 2026-12-22 too: they list what reviewers found in Chapters 48 to 51, and the same mistakes are easy to repeat. This prompt adds what `CLAUDE.md` doesn't hold.

## Standing rules (the owner's, unchanged)

- **The repo is public.** No DDIA or other copyrighted extracts, no Google internals (system names, dashboards, bugs, people), no secrets, and the owner's email nowhere. No dataset is committed: each lab downloads its data with a script, into a `.gitignore`d folder. MovieLens's license forbids redistribution, so its files never enter the repo, not even as a test fixture. Sandbox workarounds (proxy CA certs, `NODE_USE_ENV_PROXY`, mirror image names, the CPU wheel index for PyTorch) never go into the book.
- **Chapters are independent.** Part VI's labs are standalone folders in `labs/`; nothing in `notes-app/` changes. If a lab needs an earlier chapter's code (Chapter 40's BPE and sampling, Chapter 44's ranking metrics, Chapter 50's boosting), port or copy the small piece into the lab, say so, and check the copy against the original on the same input.
- **Ask first** before changing the book's structure, plan, numbering or timeline: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Doc first, then `book/`.** Never hand-edit `book/` alone.
- **No pull requests** unless the owner asks. **Never merge `reference-solutions` into `main`.** Never commit solutions to `main`.
- **Be honest.** Never say something works unless it ran; label estimates approximate; record what wasn't verified in ERRATA.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **Do the better fix**, even when it takes more effort: close every wrong implementation the tests accept unless it's equivalent to the reference, in the learner's code and in the chapter's complete code alike.
- This session's GitHub connection can't delete remote branches: ask the owner to.

## What is decided

From "Part VI's plan" and "Batch 11's defaults" in `CLAUDE.md`:

- **Weeks and hours:** two weeks a chapter, 12 to 16 hours each: 52 is weeks 69 and 70, 53 weeks 71 and 72, 54 weeks 73 and 74, ending Jun 4, 2028, as Start here says. If a chapter's real hours come out different, show the owner the exact timeline edits and wait.
- **Language and tools:** Python 3.12, `uv` (`pyproject.toml`, `uv.lock`, `.python-version`), `pytest`, as in batch 10. NumPy in every lab, PyTorch in all three. Pin versions, and check each against PyPI on the day.
- **Shape of every chapter:** build the core idea from scratch in NumPy, then use the library, and compare the two (results and speed). Every lesson explains each option it names with an example and its pros and cons. Every chapter has a section on ML in production: leakage, skew between training and serving, offline against online metrics, A/B tests and monitoring, each where it fits.
- **The Mac first, Kaggle as the fallback.** Every lab runs on the owner's M1 MacBook Air (16 GB, 8 cores, a 7-core GPU, no fan). Where a run is slow on it (52's training, 53's longer run), the chapter says to try a free Kaggle GPU notebook if the Mac can't, and adds a Hard problem or question to solve on Kaggle. Check Kaggle's GPU quota and terms on the day before quoting any. The book quotes no Mac speeds: the learner measures and records their own.
- **The labs:**
  - **52, Deep learning with PyTorch:** a CNN on CIFAR-10. From scratch first: a 2-D convolution in NumPy (`im2col`, then a matrix product), its forward checked against `torch.nn.functional.conv2d` and its gradient against PyTorch's. Then PyTorch proper: `Dataset` and `DataLoader`, `nn.Module`, a small CNN with batch normalization and dropout, data augmentation (random crop with padding, horizontal flip), a learning-rate schedule (warmup then cosine, or one-cycle: explain both), weight decay, checkpoints you can resume, and the same training on MPS against the CPU (the chapter shows how; the learner records the times). CIFAR-10 comes through torchvision (owner, 2026-12-22): a script downloads it once (about 170 MB, approximate: check the size and checksum on the day); tests never download, and run on tiny synthetic images on the CPU. Overfitting, the validation curve, and early stopping, back to Chapter 49.
  - **53, Transformers from the inside:** a tiny decoder-only transformer trained on this book's own text (`book/*.md`; leave out `ERRATA.md`, as Chapter 45 did). From scratch first: scaled dot-product attention in NumPy with the causal mask, checked against `torch.nn.functional.scaled_dot_product_attention`; multi-head attention; positions (learned against sinusoidal, explained; rotary as a Hard problem); the block (layer norm, attention, an MLP, residual connections, which Chapter 51 promised); then the model in PyTorch, trained first on characters, then on Chapter 40's byte-level BPE (ported to Python in the lab, its output checked against Chapter 40's reference `bpe.mjs` on the same text, the fixture made by running the JS once). Generation with Chapter 40's sampling (temperature, top-k, top-p, ported and checked the same way), and a KV cache: cached generation must produce the same tokens as uncached, and the chapter measures the speedup. Loss and perplexity (Chapter 45's loss is this cross-entropy). The model stays tiny (about a million weights, approximate) so a CPU run finishes; the longer run is Kaggle's.
  - **54, Ranking, recommendations and ML in production:** MovieLens 100K, downloaded by script from GroupLens (check the URL, size, checksum and license terms on the day; never committed). A time-based split (the leak a random split makes, back to Chapter 49), a popularity baseline first, candidate generation by matrix factorization from scratch in NumPy (alternating least squares or SGD: explain both, build one) against two towers in PyTorch, then a ranker over the candidates (Chapter 50's boosting through scikit-learn, or logistic regression), with offline metrics: recall@k, MRR and nDCG@k (Chapter 44 wrote them in JavaScript: port them and check the port on Chapter 44's test values). Then it's served by a small Python service: FastAPI (owner, 2026-12-22), reading features from a feature store in SQLite (owner), the same feature code at training and serving (training-serving skew, the theme of 48 to 51's production sections), a request log, and drift monitoring by the population stability index, PSI (owner), on each feature against training. Cold start, feedback loops and position bias in the lesson; shadow mode and an A/B test's guardrails in the production section. A model exported to ONNX and served from Node with `onnxruntime-node` is a Hard problem (Chapter 50 promised it; Chapter 51 promised "from Node as a Hard problem"). DDIA chapters 10 and 11 (batch and stream processing: offline features as a batch job, online features as derived data kept fresh) are cited where the lesson uses them, with pages from the owner's PDF.
- **Tests:** fast on the CPU (each suite in well under a minute), on small seeded data with tolerances; none downloads anything. Full datasets run only in the chapter's experiments, whose numbers the text quotes as the sandbox's, labeled; the learner records their own on the Mac.

## Choices to bring to the owner (before writing that chapter's lab)

Recommend one in plain words, with the reason, and wait. These are smaller than the plan, but each changes a lab:

1. **52:** the schedule taught by the lab (recommend warmup then cosine, with one-cycle explained); and whether the from-scratch convolution includes its backward pass (recommend yes, checked against PyTorch, as Chapter 51 did for matmul).
2. **53:** whether the BPE port is complete code (recommend complete: Chapter 40 taught it; this chapter's new work is attention), and the model's size and the CPU run's length for the chapter's numbers.
3. **54:** ALS or SGD for the from-scratch factorization (recommend ALS: no learning rate, and each step is Chapter 48's least squares); whether two towers is the library comparison in the lab or a Hard problem (recommend the lab: it's how production systems generate candidates); and the ranker (recommend scikit-learn's `HistGradientBoostingClassifier`, Chapter 50's model).

## Lessons from batch 10's reviews (apply them while writing, not after)

- **Made-up test data that separates perfectly hides bugs.** In Chapter 49 every threshold scored 100%, so a pipeline reporting validation's metrics as test's passed. Give the tests' data noise, or a second case with noise, so mix-ups show.
- **Read library defaults in the installed source, not from memory.** `RandomForestRegressor` uses every feature at every split (plain bagging); `HistGradientBoostingRegressor` stops early by default above 10,000 rows; scikit-learn 1.10 deprecated `C`. Check torchvision's transforms, `DataLoader`'s defaults (workers, `drop_last`), PyTorch's `scaled_dot_product_attention` arguments, and FastAPI's the same way.
- **Time things fairly.** PyTorch's first optimizer took about 1.4 seconds to load its compiler, which made Chapter 51's comparison look ten times worse than the real three. Warm up before timing, state the thread count, never time while reviewers or mutant runs load the machine, and quote ranges over several runs.
- **Compute every count the text quotes from the data,** with the exact condition: Chapter 50 said 992 houses at exactly 5.00001, where 965 were and 992 was the count at 5.0 or more.
- **A docstring the chapter quotes must state every requirement its tests check** (Chapter 48's `losses[0]`, and epochs counting from 1).
- **Compare gradients on graphs with fan-in, skip connections and broadcasting on both sides**, and a value used by several operations: Chapter 51's first tests let 17 real autograd bugs through. 52's convolution and 53's attention need the same.
- **Mutation-test your own lab before the review** with `tools/mutate_py.py`, as batch 10 did, and close what it finds.
- **Doc edits:** a `find` that crosses bold text loses the bold in a markdown replace unless the replacement repeats it (Chapter 51's Check question 5). `tools/sentence_lengths.py` joins a sentence that starts in lowercase, or a closing parenthetical, to its neighbor, so start sentences with a capital and avoid a parenthesis after the period. `tools/doc_edits.py` now escapes quotes in markdown replacements and warns about pipes, list markers and quotes in text replacements; a new table row still needs a whole-table replace with `ifHash` and `ifRev`.

## Verifying in the sandbox

- **Python:** `uv` and Python 3.12. Batch 10 used a venv from `/usr/bin/python3.12` with `uv pip install`: NumPy, scikit-learn and pytest from PyPI, and PyTorch from `https://download.pytorch.org/whl/cpu` (sandbox only; the book installs `torch` and `torchvision` from PyPI, which on Apple silicon include MPS). torchvision must match torch's version: take both from the CPU index here. For each lab, check that the starter fails the counts the chapter states, each step passes what it says, and the reference passes all, also in random order twice (`pytest-randomly` 5.1.0 in the venv).
- **Starters and mutants:** `tools/stub_py.py` makes a starter from the reference (each named function's body after its docstring becomes `raise NotImplementedError("name: not written yet (Step N)")`); `tools/mutate_py.py` runs mutants that must import. Give each reviewer its own copy of the lab with a venv, and a work folder.
- **MPS:** the sandbox has none. The chapters show the device code and test it on the CPU; ERRATA says MPS wasn't run.
- **FastAPI:** test the service in-process with its `TestClient` (or `httpx`), and run it once with `uvicorn` against a real port, with a test that has a timeout and stops the server.
- **Node, for 54's Hard problem:** the ONNX export can be checked in the sandbox (`torch.onnx.export`, then `onnxruntime-node` in a throwaway Node folder, predictions equal to PyTorch's to a tolerance); the Hard problem's answer quotes that run.
- **Numbers:** every number the text quotes comes from a run in the sandbox (CPU), labeled; no Mac speeds.
- **Links:** every link's status and title. Kaggle's pages render with JavaScript: quote only what their titles show. YouTube through oEmbed (standing approval).
- **Downloads:** run each download script once, check the file's size and a SHA-256, and write the checksum into the script so a changed file fails loudly.

## Readings to place (check each before citing)

- **Start here's rows 52 to 54** still name AlgoMaster courses that don't exist ("Deep Learning: Optimization & Training, Practical Deep Learning", "Deep Learning: Deep Architectures", "ML: ML Engineering & Tools"). Replace them, as batch 10 did for 48 to 51, with lessons that exist and that each chapter cites: AlgoMaster's ML System Design course (`/learn/ml-system-design/...`, which has recommendation, ranking, feature store, serving and monitoring lessons to look for), its AI/ML animations (`/animations/ai-ml/ml-...`: look for CNN, attention or transformer, and embeddings), and its AI Engineering course. Check every title: AlgoMaster's 404 pages can answer 200.
- **Free:** CS231n's notes on convolutional networks (52); *Dive into Deep Learning* (d2l.ai, free online; 52 and 53); PyTorch's tutorials (training a classifier; `torch.compile` only if used); Karpathy's "Let's build GPT: from scratch, in code, spelled out" and his makemore series (53); 3Blue1Brown's "Transformers, the tech behind LLMs" and "Attention in transformers" (Deep Learning chapters 5 and 6; 53); "Attention Is All You Need" (Vaswani and others, 2017) and "The Annotated Transformer" (53); Google's Recommendation Systems course and Rules of ML (54; Rules of ML is already in Start here's row 54); GroupLens's MovieLens page (54); the YouTube two-towers paper (Yi and others, 2019) and the Wide & Deep paper (54). Check each by title and status, and YouTube through oEmbed.
- **Jordan has no life** (`CLAUDE.md`'s map): for 54, TikTok Monolith `8WVthsOAJgM` and Recommendation Engine (2.0) `QrZTmiZSRcw`; check both through oEmbed.
- **DDIA:** chapter 10 (389-436) and chapter 11 (439-487) for 54 only; narrow each citation to its section's pages with `tools/ddia_pages.py` on a `pdftotext -layout` extract of the owner's upload, kept in the scratchpad. Update Start here's row 54 to the pages cited.
- **Kaggle:** a CIFAR-10 or image-classification competition or notebook for 52's Hard problem, a text-generation notebook for 53's longer run, and a recommender dataset or competition for 54, each checked by title; Kaggle Learn's "Intro to Deep Learning" answered 404 on 2026-12-22, so find its current name or leave it out.

## Tabs and folders

- **Tabs:** under the Part VI tab (`7b116e8b-e0c0`), orders `b52`, `b53` and `b54`. Make each chapter's name a mention chip in the Part VI page's table once written, as batch 10 did.
- **Folders:** `book/part-6-ml-foundations/52-...md` to `54-...md` (titles from Start here's rows, adjusted if they read better), `labs/ch52-cnn/`, `labs/ch53-transformer/` and `labs/ch54-recommender/` (adjust if the titles suggest better names), and on `reference-solutions`, `solutions/labs/<same>/`.
- **Indexes:** the Part VI page, Start here's "Written so far" line and labs paragraph, `book/README.md`, the root `README.md` (progress and Layout), `labs/README.md`, `solutions/README.md`, `LINKS` and `DIAGRAMS` in `tools/postprocess_book.py` (Start here's "Written so far" entry changes when Part VI is complete: it then reads like the other parts), and `CLAUDE.md` (tab ids, test counts, starting-state counts, Progress, a contract line per lab, the promises these chapters make).

## Order of work

1. Read `CLAUDE.md`, `book/00-start-here.md`, the Part VI page and Chapters 48 to 51 (their production sections and their promises about 52 to 54), Chapter 40 (BPE and sampling, which 53 ports), Chapter 44 (the ranking metrics 54 ports) and Chapter 45 (the loss and LoRA that 53 explains from the inside).
2. Set up Python, uv, the CPU PyTorch and torchvision wheels, and FastAPI; download CIFAR-10 and MovieLens 100K once each and check them; check AlgoMaster's lessons exist. Bring the choices above to the owner. Report any blocker before writing around it.
3. For each chapter, in order: the lab first (starter, tests, reference; the starter fails, each step passes what it should, the reference passes), your own mutants, the experiments' runs, then the draft, rendered with `tools/render_draft.py`, the doc tab, the export, `check_quotes.py --partial`, the curly-quote and sentence-length checks, then commit and push (the branch, then `main`, then `reference-solutions`).
4. Every index, as above.
5. Reviews: one fresh technical reviewer per chapter (each with its own lab copy and venv and a work folder, writing wrong implementations in the learner's code and the complete code, checking each mutant imports and runs, rerunning every experiment and Break it), and one reading reviewer for the three chapters and the Part VI page. Reproduce every finding, fix it, log it in ERRATA, and re-run every accepted wrong implementation until only equivalent ones pass. Re-time anything the reviewers' load may have slowed, on a quiet machine.
6. A final report: what ran and passed, and what wasn't verified (anything on the Mac, MPS, Kaggle's pages beyond their titles, any link that couldn't be checked). Then propose Part VI's audit and wait.

## Usage limits

The owner watches a weekly usage limit. Keep `prompts/batch-11-progress.md` as a checklist (each chapter's lab, runs, doc, export, commit; the indexes; the reviews), updated and pushed as items finish, so a stop at any point resumes from it. If the owner asks for automatic resumption, do it as batch 8 did, with a scheduled task that reads the checklist, and delete the task when the batch ends.

## Waiting on the owner (not blocking)

- Upload the DDIA first-edition PDF at the start of this session (Chapter 54).
- Delete the old branches listed in `CLAUDE.md`'s "Pending for the owner", including `claude/stoic-archimedes-u3s14e` (batch 10, fully merged) once that session ends.
- Run Start here's Lab setup and Chapter 1's lab on the Mac before 2027-01-04.
