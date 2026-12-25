# Master prompt: a second audit of Part IV

Written 2026-12-24, beside the two prompts for Parts V and VI. Start a fresh session (the owner picks the model) and say "Read `prompts/audit-part-4.md` and do it". Ask the owner to upload the DDIA first-edition PDF only if you recheck page ranges: Part IV cites DDIA throughout, and its audit already checked every range.

## The job

Run a second full adversarial pass over Part IV (system design): Chapters 25 to 39. Each chapter has already had a batch review on 2026-12-17 or 2026-12-18 and the part audit on 2026-12-19: ERRATA's rows of those days, and its "Part IV, audited" section, list what they found. A fresh reviewer with different blind spots still finds real bugs: the Part VII audit found one in Chapter 58 that its batch review had called harmless.

Read `AGENTS.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, the sandbox notes (Docker through mirrors included), each lab's description and its test and step counts, and every decision. Don't reopen a decision the owner made; ask if a finding seems to need one changed.

## Running beside the other prompts

The Parts V and VI prompts (`prompts/audit-parts-5-6.md` and `prompts/audit-parts-5-6-rest.md`) touch other chapters, but all three share `book/ERRATA.md`, `AGENTS.md`, `main` and `reference-solutions`, and the notes app itself (Part IV's Chapters 26 to 28, 32, 35 and 36 live in it beside Part V's).

- **Best:** run this one when neither of the others is running, so they don't spend the owner's allowance at once.
- **If they do run at the same time:** fetch and merge before every commit (`git fetch origin main && git merge --no-edit FETCH_HEAD`, and the same for `reference-solutions`), keep ERRATA rows to your own chapters, never force-push, and rerun the whole notes-app suite after any merge that brought in another session's changes to it.

## Scope, in groups

Work group by group, and finish a group completely (fixed, rerun, exported, committed, pushed) before starting the next. Stop between groups, never in the middle of a fix. The groups go from the most likely to hold a real bug to the least.

1. **Group A, delivery, money and concurrency:**
   - **26, Service boundaries and events:** the outbox written in the store's own transaction, the polling relay's lock and publishing, the CDC relay's acknowledgments (never acknowledge what isn't published, keepalives, the heartbeat), the Redis and Kafka buses' redelivery, and the history service's `applyEvent` (duplicates, order, tag counts). Its Kafka and CDC tests are opt-in (`KAFKA_BROKERS`, `CDC_TESTS=1`).
   - **31, Chat and realtime:** two servers joined by Redis, sequence numbers per conversation, acks and resends, the client's gap syncing and duplicate dropping, presence, and frames a malicious client sends.
   - **32, Notifications:** the dispatcher's deduplication, retries and dead letters, `SKIP LOCKED` claims, quiet hours across clock changes, preferences re-read at send time, redrives, and the providers' timeouts.
   - **33, Bookings and flash sales:** the oversell and its three fixes, holds that expire and the sweeper, `Confirm` safe to repeat, and the Redis gate's tokens (none lost, none doubled).
   - **34, Payments and ledgers:** postings that sum to zero, idempotency keys and request hashes, webhooks late, twice or out of order, reconciliation's locking order (no deadlock with a transfer or a webhook), and blocked lines.
2. **Group B, limits, IDs, search and media:**
   - **27, Rate limiter:** each Lua script's arithmetic and keys, clock steps, failing open, the headers, and sign-in throttling's key.
   - **28, Traffic spikes and live events:** the concurrency limit's priorities, reserved slots and aborts, `fetchWithRetry`'s retries and `Retry-After`, and the scaler on simulated time.
   - **29, IDs and a URL shortener:** Snowflake IDs under clock steps, the sequence's overflow, and the worker lease's renewal and expiry.
   - **35, Search and autocomplete:** week 1's engine (BM25 against the model, segments, merges, tombstones, the trie) and week 2's service (events applied to every generation, the reindex and its swap, excluded terms, pages, highlights).
   - **36, Media upload and CDN:** presigned parts and their sizes, resuming, completing in one transaction, the stale-upload sweep, thumbnails, signed URLs, and the edge's rules. Its media tests need the SeaweedFS stack (`MEDIA_TESTS=1`).
3. **Group C, the rest:**
   - **30, News feed and fan-out:** fan-out on write's pipelines and ordering, backfill and unfollow, deleted posts, and fan-out on read's single query.
   - **37, Batch and stream processing:** the MapReduce coordinator's leases and re-runs, atomic output, and the stream processor's windows, watermarks, late events and checkpoints.
   - **38, Reliability and operations:** timeouts, the retry budget, the breaker's states and probes, bulkheads, the SLO math and burn-rate alerts, `postgresTimeouts`, and the postmortem checker.
   - **25, A method for system design:** the estimator's arithmetic and units, and the checker's tolerance.
   - **39, Leading a design at Google:** the design-doc checker's sections, placeholders, numbers and milestone table.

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

The owner's weekly allowance is limited. As of 2026-12-24 about two thirds of the week was left, resetting on 2026-12-25 at 04:00 UTC, and the Parts V and VI prompts draw on the same allowance. Part IV is the largest part, so a full audit may well take more than one week's allowance: that's why the groups exist. Before each group, and before starting a fresh round of reviewers, ask the owner to check `/usage` if you can't see it, and stop between groups when the allowance runs low. Keep `prompts/audit-part-4-progress.md` current, so a later session can pick up exactly where this one stopped.

Spend the budget on finding and fixing, not on repeating work: reviewers read the earlier ERRATA rows first and don't report what's already fixed or recorded as equivalent; keep the main session's own reading small, and let reviewers and fix agents carry the long runs. Don't rerun the long measurements (Chapter 25's and 28's k6 runs, Chapter 30's benchmark, Chapter 35's comparison, Chapter 37's Spark and Flink jobs, Chapter 38's game days) unless a fix changes the code a quoted number came from; then rerun that one on a quiet machine and requote it with the date. Never time anything while reviewers or mutant runs load the machine.

## What this audit can't close

ERRATA's "Not yet verified" section lists what needs the owner's Mac, such as the installs, the services and the numbers the chapters ask the learner to measure on their own laptop. Don't try to work around these, and don't count them as findings.

## How to run it

1. **Set up the sandbox** as AGENTS.md's sandbox notes say: Postgres 16 under `/var/lib/postgresql` with `wal_level = logical` (Chapter 26's CDC tests), Redis, Docker with images through a mirror (Kafka for 26, SeaweedFS and nginx for 36), and Go with `GOTOOLCHAIN=go1.27.5`, plus Go 1.25.0 for the oldest-version check. Check out `reference-solutions` in a worktree.
2. **Take a baseline.** For each chapter in the group, build its starting state as AGENTS.md's "Starting states" paragraph says, and check the counts it lists: each starter fails as listed, each step passes its count, and each reference passes. For the notes app, run the whole suite serially and with `--test-concurrency=7`, with the opt-ins the group's chapters have. For the Go labs (29, 33, 34, 35's engine, 37), run `go vet ./...`, `gofmt -l .` and `go test -race -count=3 ./...`, and again with Go 1.25.0. For the standalone Node labs (25, 30, 31, 39), run their tests, Postgres ones with their own databases.
3. **Start fresh reviewers in parallel,** one per chapter or two: in group A, 26 alone, 31 with 32, and 33 with 34; in group B, 27 with 28, 29 alone, 35 alone and 36 alone; in group C, 30 with 25, 37 alone, and 38 with 39. Give each the chapter's `book/` file, its starter, its reference, a scratch folder of its own, its own base database (`TEST_DATABASE_URL=postgres://postgres@127.0.0.1/reaudit26_base`, created first) and, for Redis, its own key prefix. A reviewer of Chapter 26's CDC tests needs its own replication slots; the tests name them after the database. Tell each to read the chapter's earlier ERRATA rows, write wrong implementations and report every one the tests accept (each must build or load: a Go mutant that doesn't compile looks caught and isn't), check the chapter's claims and quoted numbers against its code and primary sources (RFCs, official docs), and reproduce its Break its. Reviewers report and never edit.
4. **Reproduce every finding yourself** before fixing it. Fix in staged copies of the reference and the starter, then copy them into `reference-solutions` and `main`. Part IV's starters live in `starters/chNN/` for the notes-app chapters and in `labs/chNN-*/` for the standalone labs, and change by hand. Keep chapters independent: a fix may not change an earlier chapter's route, response, store method or test, and Part V's chapters build on this part's notes-app code, so a change to it must leave every later chapter's tests passing. If a change to earlier work seems unavoidable, explain why and ask the owner first.
5. **Close every wrong implementation the tests accept** unless it's equivalent to the reference, and rerun the reviewers' lists on the fixed code. Record the equivalent ones and why.
6. **Doc first, then `book/`.** Change the chapter in the Claude Doc, export the tab, run `tools/postprocess_book.py`, and check it with `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`. Quoted starter code changes through `tools/doc_code_ops.py`.
7. **Rerun everything the group touched:** every starting state and step count; the whole notes-app suite both ways, with every opt-in the changes reach (counts must stay as AGENTS.md lists them, or be recounted everywhere they appear, Part V's chapters included); each Go lab's full check with both Go versions; and every Break it, with its message quoted from the run.
8. **Record it.** In ERRATA, a Corrections row per chapter marked "second Part IV audit", and at the end a section "Part IV, audited again on <date>", saying what ran and which chapters were done and which weren't. In AGENTS.md, update the labs' descriptions and the contract notes where the code changed, the counts if any changed, and the Progress section.
9. **Commit each chapter as it's finished:** on a `claude/<topic>` branch, fast-forward `main`, push both, and push `reference-solutions` separately. End each commit message with the attribution lines from the session's system reminder. Never merge `reference-solutions` into `main`, and never commit a solution to `main`.

## The pictures

Chapters gained interactive pictures on 2026-12-25 (`prompts/visuals-plan-parts-3-7.md`; widget ids in AGENTS.md's tab list; the owner chose to build them before this audit). Each reviewer checks them with the chapter: every label, number and order of events against the text and the code, in every state, with `tools/widget_shots.mjs`. When a fix changes a fact a picture shows, change the picture in the same commit, and its image in `book/images/`.

## Standing rules (the owner's)

- **No copyrighted extracts, no Google internals, no secrets,** and the owner's email nowhere, though the repo is private now. No DDIA text or extract is committed, and the PDF never is. Project Gutenberg's corpus is downloaded by script, never committed.
- **Ask first** before changing the book's structure, plan, numbering or timeline, or an earlier chapter's behavior: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Be honest.** Never say something works unless it ran; label estimates as approximate; record what wasn't verified in ERRATA.
- **Do the better fix,** even when it takes longer, rather than explaining a known weakness away.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **No pull requests** unless the owner asks. This session's GitHub connection can't delete remote branches: ask the owner to.

## At the end

Report to the owner in plain words: which groups were done, the worst findings and how each was fixed, what the tests now catch that they didn't, how many terms were defined or linked and how many passages were expanded in each chapter, with examples; what was left and why, and the budget used. Ask about any decision a finding raised, each with a recommendation.
