# Master prompt: a second audit of Parts V and VI, the other eleven chapters

Written 2026-12-24, beside `prompts/audit-parts-5-6.md`, which covers the five riskiest chapters (41, 43, 46, 47 and 55). This one covers the rest: Chapters 40, 42, 44, 45 and 48 in Part V, and 49 to 54 in Part VI. For Chapter 48, new on 2026-12-25, it's the first audit. Start a fresh session (the owner picks the model) and say "Read `prompts/audit-parts-5-6-rest.md` and do it". The DDIA PDF is optional: Chapters 42, 44, 45 and 48 cite DDIA, and their page ranges were checked when they were written, so upload it only if you want them checked again.

**Numbers changed on 2026-12-25.** Chapters 48 to 60 became 49 to 61, to make room for a new Chapter 48, "Serving models at scale". ERRATA's rows, AGENTS.md's dated entries, and the finished prompts and reports still use the old numbers.

## The job

Run an adversarial pass over these eleven chapters. For ten of them it's the third: each has already had a batch review and a full audit, and ERRATA's rows of 2026-12-19 to 2026-12-22, with its "Part V, audited" and "Part VI, audited" sections, list what they found. A fresh reviewer with different blind spots still finds real bugs: the Part VII audit found one in Chapter 58 that its batch review had called harmless.

**Chapter 48, Serving models at scale, has never been audited.** It was added after this prompt was first written, and had only the reviews every new chapter gets, on 2026-12-25. So give it a first audit, not a second:

- its own technical reviewer, with no other chapter;
- every claim and formula checked against the papers and docs it cites, and every link opened;
- every number recomputed from its lab, and every Break it and Hard problem answer reproduced;
- the clarity pass below, on every section;
- its five pictures walked state by state, every sentence in them read.

Read `AGENTS.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, the sandbox notes, each lab's description and its test and step counts, and every decision. Don't reopen a decision the owner made; ask if a finding seems to need one changed.

## Running beside the other prompt

The two prompts touch different chapters but share `book/ERRATA.md`, `AGENTS.md`, `main` and `reference-solutions`, as does Part IV's (`prompts/audit-part-4.md`), which also shares the notes app: after a merge that brings in another session's notes-app changes, rerun the whole notes-app suite.

- **Best:** run this one after the other prompt's session has finished, so the two don't spend the owner's allowance at once.
- **If they do run at the same time:** fetch and merge before every commit (`git fetch origin main && git merge --no-edit FETCH_HEAD`, and the same for `reference-solutions`), keep ERRATA rows to your own chapters, and never force-push.
- Both write to the section "Parts V and VI, audited again on <date>" at the end: whichever session finishes second adds to it rather than writing a second one.

## Scope, in groups

Work group by group, and finish a group completely (fixed, rerun, exported, committed, pushed) before starting the next. Stop between groups, never in the middle of a fix.

1. **Group A, Part V's other chapters:**
   - **42, Embeddings and vector search:** `applyEvent`'s version check and a newer event racing one being embedded, tombstones, the exact search's plan against HNSW's, `hnsw.ef_search` set only for its own transaction, reciprocal rank fusion's ties and repeated ids, hybrid search's two searches run together, the backfill, and the server refusing another model's vectors. Its vector tests need pgvector in Docker (`VECTOR_TESTS=1`).
   - **44, Evals:** the metrics' edge cases (nothing relevant, a repeated id, gains of 0), Cohen's kappa when chance agreement is 1, `parseVerdict` on replies that almost fit, the gate's thresholds and its margin at exactly the threshold, `summarize` with failed questions, and `answerAll` going on after a question fails.
   - **45, Prompting, RAG or fine-tuning:** the contamination check's n-grams on short texts, `splitByGroup`'s hashing, the form task's validation and scoring, the OpenAI-format adapter's stream (a missing `[DONE]`, reasoning that must never become text, the last usage chunk), and the closing tags each prompt escapes. Its PEFT numbers were measured in the sandbox and are labeled so; don't rerun the fine-tunes, which took hours on the CPU.
   - **48, Serving models at scale:** the KV cache arithmetic against real model configurations; the scheduler's order when requests arrive, finish and run out of memory in the same pass; blocks freed once and only once, shared prefixes included; a paused request losing no token; prompts read in chunks giving the same answers, later; the time to the first token and the gaps measured from the right moments; and the estimate for a million people, unit by unit. Its lab (`labs/ch48-serving/`) is in Node, on simulated time, with no services.
2. **Group B, Part VI's PyTorch chapters:**
   - **53, Deep learning with PyTorch:** `im2col`, `col2im` and the convolution's backward pass against PyTorch, augmentation, the warmup and cosine schedule, early stopping, and saving and resuming (a resumed run must match an unbroken one exactly).
   - **54, Transformers from the inside:** the causal mask, multi-head attention against PyTorch, the KV cache giving the same results as a full pass, positions starting at the cache's length, `generate` past the context, and the BPE and sampler ports against `fixtures/chapter40.json`.
3. **Group C, the rest:**
   - **49, Just enough math for ML:** numeric gradients, the three kinds of gradient descent, `Diverged`, `max_stable_lr`, and softmax and cross-entropy kept stable.
   - **50, The ML workflow:** the split that keeps repeated messages together, TF-IDF, logistic regression, thresholds picked on validation only, and the pipeline's three planted leaks.
   - **51, Classic models:** the tree's splits and leaves, boosting matching scikit-learn, and k-means++.
   - **52, Neural networks from scratch:** gradients that add up, the topological order, broadcasting undone in the backward pass, and the fused cross-entropy.
   - **40, How LLMs work:** the BPE's training ties and stop rule, encoding by merge rank, sampling's order (top-k, top-p, then temperature), the token budget, cost's rounding, and the speed numbers. Its experiments need Ollama, which the sandbox ran once; don't rerun them.

## Clarity: no undefined words, nothing explained too thinly

The owner asked for this on 2026-12-24: "check if there are no obscure words without definitions or links to more details, also see if it explained less and if it did to explain more so reader can understand it properly". It is part of this audit for every chapter in scope, not an extra left for spare budget.

**Who reads.** Start clarity reviewers with each group's technical reviewers, one per two or three chapters. Each reads as the owner will: a frontend engineer with 8 years of experience, new to backend, reading the book in order. Clarity reviewers report and never edit. For each finding they give:

- the heading and opening words;
- the word or passage;
- what a reader wouldn't understand;
- a proposed fix: a definition, a link with its URL, or the added explanation.

**What they look for.**

1. **Obscure words.** Every term of art, acronym, tool name or piece of jargon must either be defined in plain words where the book first uses it, or link to a page that explains it.
   - Examples: fsync, quorum, idempotent, p99, write-ahead log, backpressure, logit, embedding, MVCC.
   - A term defined in an earlier chapter counts as defined. If that was long ago (another part) or it's easy to forget, add a short reminder or a pointer ("the write-ahead log from Chapter 16").
   - Spell out acronyms at first use.
   - Explain code names used in prose (a function, a flag, a header).
   - Words a frontend engineer already knows (HTTP methods and status codes, JSON, promises, the DOM) need nothing.
2. **Too thin.** Look for any place where the text:
   - states a result without the why;
   - skips a step of reasoning;
   - gives one sentence to an idea that needs a paragraph and an example;
   - names an option without explaining it;
   - leans on DDIA or another source instead of explaining it itself.

   Explain more: add the missing step, a concrete example with numbers, a comparison with something from frontend work where it truly fits, or a small table.

**How to fix.**

- **Check every definition and explanation** against primary sources (RFCs, official docs, the papers) before it goes in.
- **Check every new link:** it must load with its page's real title. Remember AGENTS.md's note on AlgoMaster pages that answer 200 with "404 - Page Not Found". Prefer the book's own sources: AlgoMaster, the official docs, MDN, RFCs.
- **Define a word where it first appears:** in the same sentence, or the next one. The book has no glossary, and adding one would be a structure change to ask the owner about first. A term several chapters use is defined once, at its first use, and later chapters point back to it.
- **Add what's missing; don't restate what's there.** Keep the book's style: plain words, one idea per sentence, sentences around 30 words and never over 50.
- **No spoilers:** nothing that gives away a lab's solution, a Check answer outside its toggle, or a Hard problem's answer.
- **The structure stays.** Don't move sections or rename headings.
- **Hours:** if the added text makes a chapter longer than its week's estimate allows, show the owner the exact timeline edits and wait.
- **Doc first, then `book/`,** checked as for any other fix. Each chapter's ERRATA row also says how many terms were defined or linked and how many passages were expanded, with the worst examples.

## The budget

The owner's weekly allowance is limited. As of 2026-12-24 about two thirds of the week was left, resetting on 2026-12-25 at 04:00 UTC, and the other prompt draws on the same allowance. Before each group, and before starting a fresh round of reviewers, ask the owner to check `/usage` if you can't see it, and stop between groups when the allowance runs low. Keep `prompts/audit-parts-5-6-rest-progress.md` current, so a later session can pick up exactly where this one stopped.

Spend the budget on finding and fixing, not on repeating work: reviewers read the earlier ERRATA rows first and don't report what's already fixed or recorded as equivalent; keep the main session's own reading small, and let reviewers and fix agents carry the long runs. Never time anything while reviewers or mutant runs load the machine.

## What this audit can't close

Some checks need the owner's Mac or a key, and ERRATA's "Not yet verified" section lists them: Ollama and its models (Chapter 40's experiments), MLX's fine-tune (45), every live Gemini call (42's embedder, 44's judge), the Mac's GPU through MPS (52 to 54), the Mac's training times (53 and 54), PyPI's `torch` and `torchvision` wheels, and the dataset downloads. For Chapter 48: parallel questions to Ollama on the Mac (Step 7 ran in the sandbox, on its CPU), and vLLM on a GPU notebook (Hard problem 4, never run). Don't try to work around them, and don't count them as findings. The sandbox's fakes and fake servers stand in for them, and are fair game: a fake that doesn't behave like the real service is a finding.

## How to run it

1. **Set up the sandbox** as AGENTS.md's sandbox notes say: Postgres 16 under `/var/lib/postgresql` and Docker with pgvector from `compose.vectors.yaml` through a mirror (group A), and for groups B and C a Python 3.12 environment with PyTorch's CPU wheel and, for Chapter 53, torchvision as the sandbox notes describe (sandbox only). Check out `reference-solutions` in a worktree.
2. **Take a baseline.** For each chapter in the group, build its starting state as AGENTS.md's "Starting states" paragraph says, and check the counts it lists: each starter fails as listed, each step passes its count, and each reference passes. For group A, run the notes-app suite serially and with `--test-concurrency=7`, with `VECTOR_TESTS=1`. For the Python labs, run `uv run pytest`, and twice more in random order. For Chapters 40 and 48, run their Node tests.
3. **Start fresh reviewers in parallel,** one per chapter or two: in group A, 42 alone, 44 with 45, and 48 alone; in group B, 53 and 54 apart; in group C, 49 with 50, 51 with 52, and 40 alone. Give each the chapter's `book/` file, its starter, its reference, a scratch folder of its own and, for Postgres, its own base database (`TEST_DATABASE_URL=postgres://postgres@127.0.0.1/reaudit42_base`, created first). Tell each to read the chapter's earlier ERRATA rows, write wrong implementations and report every one the tests accept (Python mutants through `tools/mutate_py.py`, which checks each one imports; Node mutants must load), check the chapter's claims and quoted numbers against its code and primary sources, and reproduce its Break its. Reviewers report and never edit.
4. **Reproduce every finding yourself** before fixing it. Fix in staged copies of the reference and the starter, then copy them into `reference-solutions` and `main`. Regenerate a Python starter with `tools/stub_py.py`; the notes-app starters live in `starters/chNN/`, and Chapters 40's and 48's in `labs/ch40-llm/` and `labs/ch48-serving/`, and change by hand. Keep chapters independent: a fix may not change an earlier chapter's route, response, store method or test; if one seems unavoidable, explain why and ask the owner first.
5. **Close every wrong implementation the tests accept** unless it's equivalent to the reference, and rerun the reviewers' lists on the fixed code. Record the equivalent ones and why.
6. **Requote only what changed.** A number the text quotes from an experiment is rerun only if a fix changes the code it came from, on a quiet machine, and requoted with the date. Chapter 54's corpus is the book itself: follow the owner's decision "Chapter 53 is retrained and requoted" (its old number) only if a fix changes its training or its quoted numbers, and then once, at the end of group B, on the book as it stands.
7. **Doc first, then `book/`.** Change the chapter in the Claude Doc, export the tab, run `tools/postprocess_book.py`, and check it with `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`. Quoted starter code changes through `tools/doc_code_ops.py`.
8. **Rerun everything the group touched:** every starting state and step count, the notes-app suite both ways (counts must stay as AGENTS.md lists them, or be recounted everywhere they appear), each Python suite three ways, Chapter 40's and 48's tests, and every Break it, with its message quoted from the run.
9. **Record it.** In ERRATA, a Corrections row per chapter marked "second Part V audit" ("first audit" for Chapter 48) or "second Part VI audit", and the shared section "Parts V and VI, audited again on <date>", saying what ran and which chapters were done and which weren't. In AGENTS.md, update the labs' descriptions where the code changed, the counts if any changed, and the Progress section.
10. **Commit each chapter as it's finished:** on a `claude/<topic>` branch, fast-forward `main`, push both, and push `reference-solutions` separately. End each commit message with the attribution lines from the session's system reminder. Never merge `reference-solutions` into `main`, and never commit a solution to `main`.

## The pictures

Chapters gained interactive pictures on 2026-12-25 (`prompts/visuals-plan-parts-3-7.md`; widget ids in AGENTS.md's tab list; the owner chose to build them before this audit). Each reviewer checks them with the chapter: every label, number and order of events against the text and the code, in every state, with `tools/widget_shots.mjs`. When a fix changes a fact a picture shows, change the picture in the same commit, and its image in `book/images/`.

## Standing rules (the owner's)

- **No copyrighted extracts, no Google internals, no secrets,** and the owner's email nowhere, though the repo is private now. No dataset is committed; MovieLens's license forbids it outright.
- **Ask first** before changing the book's structure, plan, numbering or timeline, or an earlier chapter's behavior: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Be honest.** Never say something works unless it ran; label estimates as approximate; record what wasn't verified in ERRATA.
- **Do the better fix,** even when it takes longer, rather than explaining a known weakness away.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **No pull requests** unless the owner asks. This session's GitHub connection can't delete remote branches: ask the owner to.

## At the end

Report to the owner in plain words: which groups were done, the worst findings and how each was fixed, what the tests now catch that they didn't, how many terms were defined or linked and how many passages were expanded in each chapter, with examples; what was left and why, and the budget used. Ask about any decision a finding raised, each with a recommendation.
