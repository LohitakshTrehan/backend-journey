# Master prompt: a second audit of Parts V and VI, the five riskiest chapters

Written 2026-12-24, after the Part VII audit. Start a fresh session (the owner picks the model) and say "Read `prompts/audit-parts-5-6.md` and do it". The DDIA PDF isn't needed unless you recheck Chapter 54's page ranges, which the Part VI audit already checked.

## The job

Run a third adversarial pass over the parts of Part V (AI engineering) and Part VI (machine learning foundations) most likely to still hold real bugs. Each chapter has already had a batch review and a full audit: ERRATA's rows of 2026-12-19 to 2026-12-22, and its "Part V, audited" and "Part VI, audited" sections, list what they found. This pass exists because a fresh reviewer with different blind spots keeps finding things: the Part VII audit found a real bug in Chapter 57 that its batch review had called harmless.

Read `AGENTS.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, the sandbox notes, each lab's description and its test and step counts, and every decision. Don't reopen a decision the owner made; ask if a finding seems to need one changed.

## Scope

This prompt covers the five riskiest chapters below. The other ten chapters of Parts V and VI (40, 42, 44, 45 and 48 to 53) have their own prompt, `prompts/audit-parts-5-6-rest.md`, run as a separate session. Finish each chapter completely (fixed, rerun, exported, committed, pushed) before starting the next, and never stop in the middle of a fix.

1. **The five.** Part V's notes-app chapters with concurrency, streaming and security in them, and Part VI's service:
   - **41, Calling models from a backend:** the server-sent-events route, aborts when the browser leaves, the budget's reservation under concurrent requests, retries, the breaker and deadlines, and settling usage on every path.
   - **43, RAG pipelines:** retrieval and re-ranking deadlines, a browser that leaves mid-answer, the no-evidence path, citation checks, the prompt's fences, and the ingest's ids and ownership.
   - **46, Tool use and agents:** the approval flow (`claimWaiting`, stale runs, a double approval, a reply mixing reads and writes), argument checks, ownership of every tool call, the injected instruction, the step limit and budget, and the MCP server on all three protocol revisions.
   - **47, Shipping AI features:** redaction (real personal data and keys that slip through), grounding (a refusal or a lead-in carrying a claim), structured output and its one repair, the fallback chain with its breakers and `SLOW_CALLS`, the flag's percentage rollout, feedback, and the spans.
   - **54, Ranking, recommendations and ML in production:** `store.rebuild` and the write-ahead log, concurrent ratings, the artifact folders behind `current` and `switch_to`, the time windows and leakage, drift with no data, and the service's error answers.

A reading review of the text was done twice for both parts. Skip it unless the five are done and the budget allows; then give one reviewer the changed chapters only.

## Running beside the other prompt

The other ten chapters' session (`prompts/audit-parts-5-6-rest.md`) and Part IV's (`prompts/audit-part-4.md`) share `book/ERRATA.md`, `AGENTS.md`, `main` and `reference-solutions` with this one, and Part IV's shares the notes app too. After a merge that brings in another session's notes-app changes, rerun the whole notes-app suite. If both run at once, fetch and merge before every commit (`git fetch origin main && git merge --no-edit FETCH_HEAD`, and the same for `reference-solutions`), keep ERRATA rows to your own chapters, and never force-push.

## Clarity, for Chapters 41, 43, 46, 47 and 54 only (added by the owner on 2026-12-24)

One clarity reviewer per two or three chapters, reading as the owner will (a frontend engineer with 8 years of experience, new to backend and AI, reading in order), reports every term of art, acronym, tool or code name that the book doesn't define at first use or link, and every passage that explains too little. Fix each inline: a definition in plain words, a pointer back to the chapter that defined it, a link that loads with its real title, or the missing step with an example. No glossary, no moved sections, nothing that gives away a lab, a Check answer or a Hard problem. If a chapter outgrows its week, show the owner the exact timeline edits and wait. Each chapter's ERRATA row counts the terms defined or linked and the passages expanded, with the worst examples.

## The budget

The owner's weekly allowance is limited. As of 2026-12-24 about two thirds of the week was left, resetting on 2026-12-25 at 04:00 UTC; the session that wrote batch 13's fixes and the whole Part VII audit used about a third. These five chapters are smaller than that session's work. Before starting reviewers, and before each chapter's fixes, ask the owner to check `/usage` if you can't see it, and stop between chapters when the allowance runs low. Keep `prompts/audit-parts-5-6-progress.md` current, so a later session can pick up exactly where this one stopped.

Spend the budget on finding and fixing, not on repeating work: reviewers read the earlier ERRATA rows first and don't report what's already fixed or recorded as equivalent; keep the main session's own reading small, and let reviewers and fix agents carry the long runs.

## What this audit can't close

Some checks need the owner's Mac or a key, and ERRATA's "Not yet verified" section lists them: Ollama and its models, transformers.js's re-ranker on the Mac, MLX's fine-tune, every live Gemini call, Gemini Nano, the MCP server in a real host, the Mac's GPU through MPS, the Mac's training times, PyPI's `torch` and `torchvision` wheels, and the dataset downloads with GroupLens's certificate. Don't try to work around them, and don't count them as findings. The sandbox's fakes and fake servers stand in for them, and are fair game: a fake that doesn't behave like the real service is a finding.

## How to run it

1. **Set up the sandbox** as AGENTS.md's sandbox notes say: Postgres 16 under `/var/lib/postgresql` (Chapters 41 to 47), Redis, Docker with pgvector from `compose.vectors.yaml` through a mirror (Chapters 42 and 43's vector tests, with `VECTOR_TESTS=1`), and for Chapter 54 a Python 3.12 environment with PyTorch's CPU wheel (sandbox only). Check out `reference-solutions` in a worktree.
2. **Take a baseline.** For each of the five chapters, build its starting state as AGENTS.md's "Starting states" paragraph says, and check the counts it lists: each starter fails as listed, each step passes its count, and each reference passes. For the notes app, run the whole suite serially and with `--test-concurrency=7`, with the vector and Redis bus opt-ins. For Chapter 54, run `uv run pytest`, and twice more in random order.
3. **Start fresh reviewers in parallel,** one per chapter or two (41 with 43, 46 with 47, and 54 alone). Give each the chapter's `book/` file, its starter, its reference, a scratch folder of its own and, for Postgres, its own base database (`TEST_DATABASE_URL=postgres://postgres@127.0.0.1/reaudit41_base`, created first). Tell each to read the chapter's earlier ERRATA rows, write wrong implementations (each must build and import) and report every one the tests accept, check the chapter's claims against its code and the primary sources, and reproduce its Break its. Reviewers report and never edit.
4. **Reproduce every finding yourself** before fixing it. Fix in staged copies of the reference and the starter, then copy them into `reference-solutions` and `main`. For Chapter 54, regenerate the starter with `tools/stub_py.py`; the notes-app starters live in `starters/chNN/` and change by hand. Keep chapters independent: a fix may not change an earlier chapter's route, response, store method or test; if one seems unavoidable, explain why and ask the owner first.
5. **Close every wrong implementation the tests accept** unless it's equivalent to the reference, and rerun the reviewers' lists on the fixed code. Record the equivalent ones and why.
6. **Doc first, then `book/`.** Change the chapter in the Claude Doc, export the tab, run `tools/postprocess_book.py`, and check it with `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`. Quoted starter code changes through `tools/doc_code_ops.py`.
7. **Rerun everything the fixes touched:** every starting state and step count, the whole notes-app suite both ways (counts must stay as AGENTS.md lists them, or be recounted everywhere they appear), Chapter 54's suite three ways, and every Break it, with its message quoted from the run.
8. **Record it.** In ERRATA, a Corrections row per chapter marked "second Part V audit" or "second Part VI audit", and at the end a section "Parts V and VI, audited again on <date>" saying what ran, which chapters were done and which weren't. If the other prompt's session already wrote that section, add to it rather than writing a second one. In AGENTS.md, update the labs' descriptions where the code changed, the counts if any changed, and the Progress section.
9. **Commit each chapter as it's finished:** on a `claude/<topic>` branch, fast-forward `main`, push both, and push `reference-solutions` separately. End each commit message with the attribution lines from the session's system reminder. Never merge `reference-solutions` into `main`, and never commit a solution to `main`.

## Standing rules (the owner's)

- **No copyrighted extracts, no Google internals, no secrets,** and the owner's email nowhere, though the repo is private now.
- **Ask first** before changing the book's structure, plan, numbering or timeline, or an earlier chapter's behavior: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Be honest.** Never say something works unless it ran; label estimates as approximate; record what wasn't verified in ERRATA.
- **Do the better fix,** even when it takes longer, rather than explaining a known weakness away.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **No pull requests** unless the owner asks. This session's GitHub connection can't delete remote branches: ask the owner to.

## At the end

Report to the owner in plain words: which chapters were done, the worst findings and how each was fixed, what the tests now catch that they didn't, what was left and why, and the budget used. Ask about any decision a finding raised, each with a recommendation.
