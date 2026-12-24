# Master prompt: an audit of Parts I and II

Written 2026-12-24, beside the audits of Parts IV, V and VI. Start a fresh session (the owner picks the model) and say "Read `prompts/audit-parts-1-2.md` and do it".

**Run this one first.** The owner starts the book on Monday 2027-01-04, with Start here's Lab setup and Chapter 1, so Parts I and II are the first they'll read and the soonest any mistake costs them time.

## Why these parts need it most

Parts I and II (Start here, Chapters 1 to 14 and the two part pages) were written first, on 2026-12-15 and 16, before most of the book's standards existed. They had batch reviews that day, and the whole book had two audits on 2026-12-16 and 17. Those checked links, exports, counts and reading, not wrong implementations. ERRATA's sections "Part I", "Part II, Chapters 6 and 7", "Part II, Chapters 8 to 10", "Part II, Chapters 11 to 13", "Chapters 14 to 16 (batch 1)" and the two "whole book" audits list what ran.

What hasn't run here yet:

- **Mutants.** Reviewers didn't write mutants for Chapters 1 to 10. Only Chapters 11 to 14 had them (two harmless supervisor variants in Chapter 13 still pass). The rule to close every non-equivalent mutant came later (2026-12-18).
- **A part audit.** Parts III to VII each had a part audit with mutant-writing reviewers; Parts I and II never did.
- **A recheck of later changes.** Later work changed these chapters' code: Chapter 4's `inTransaction` now releases a failed client with its error (2026-12-19), and the Part IV audit touched shared code. These chapters' text and tests haven't been rechecked against the code as it stands.
- **The DDIA range rule.** It came later too. A section's range runs to the page before the next section when that section starts at the top of a page. It was applied from Chapter 20 on, and AGENTS.md says earlier chapters weren't rechecked.

Read `AGENTS.md` first. It holds the chapter format, the verification standard, the doc connector's pitfalls, the sandbox notes (Docker through mirrors, k6, Postgres, Redis), the notes app's contract (Chapters 6 to 13 under "Progress"), each starting state's counts, and every decision. Don't reopen a decision the owner made; ask if a finding seems to need one changed.

## The notes app is shared with later parts

Chapters 3 to 13 build the notes app that Parts IV and V extend (Chapters 26 to 28, 32, 35, 36 and 41 to 47). So a fix here must:

- keep every later chapter's tests passing (301 with `npm test`, plus the opt-ins);
- leave every later starting state failing exactly as AGENTS.md lists;
- go into every copy of the changed file: the reference app on `reference-solutions`, its `earlier-versions/chNN-*` copies, `starters/chNN/`, and any later starter that quotes or replaces it.

Chapters are independent: a fix may not change an earlier route's behavior or response, a store method, or an earlier test. If a change to earlier work seems unavoidable, explain why and ask the owner first, as the 2026-12-19 `release(err)` change was asked.

## Running beside the other prompts

- **The visuals prompt** (`prompts/visuals.md`) starts with Part I. Never run it on Parts I and II while this audit runs: both edit and export the same doc tabs, and one export would undo the other. Finish this audit, then run visuals on these parts.
- **The audits of Part IV and of Parts V and VI** touch other chapters, but share `book/ERRATA.md`, `AGENTS.md`, `main`, `reference-solutions` and the notes app. Best: run this one alone. If another runs at the same time:
  - fetch and merge before every commit (`git fetch origin main && git merge --no-edit FETCH_HEAD`, and the same for `reference-solutions`);
  - keep ERRATA rows to your own chapters, and never force-push;
  - rerun the whole notes-app suite after any merge that brought in another session's changes to it.

## Scope, in groups

Work group by group, and finish a group completely (fixed, rerun, exported, committed, pushed) before starting the next. Stop between groups, never in the middle of a fix. The groups go from the most likely to hold a real bug, or a security hole a learner would copy into real work, to the least.

1. **Group A: data, sign-in, security and API contracts.**
   - **4, SQL and relational databases:**
     - the schema, migrations and the migration runner;
     - the Postgres store's queries and their owner checks;
     - `inTransaction`: a failed client released with its error, and a failed `ROLLBACK` not hiding the first error;
     - the tag race and its two fixes;
     - `freshDatabase`;
     - the quoted `EXPLAIN` timings.
   - **6, Authentication and authorization:**
     - scrypt's settings against OWASP's;
     - session tokens: their entropy, storage as hashes, expiry and logout;
     - cookie attributes;
     - Google sign-in: state, nonce and PKCE, the ID token's issuer, audience and expiry;
     - every route's owner check, so one user can't read or change another's note.
   - **7, Security essentials:**
     - SSRF: the address checks, redirects, DNS rebinding, IPv6 and IPv4-mapped addresses;
     - the `net.BlockList` trap;
     - the security headers and the Content Security Policy;
     - input limits;
     - what the chapter says OWASP 2025 lists.
   - **10, API design:**
     - cursor pagination: stable order, ties, a cursor a client tampers with, and the rewritten `listPage` of Chapter 12;
     - idempotency keys: two concurrent requests with one key, a key reused with another body, and a stored response replayed byte for byte;
     - the OpenAPI spec against the real routes;
     - the gRPC service and its error mapping.
2. **Group B: the toolkit around the app.**
   - **8, Caching:**
     - cache-aside reads;
     - invalidation on every write method, so nothing stale survives an update or a delete;
     - TTLs;
     - the stampede guard within one process;
     - Redis down: the offline queue and the quoted 104 ms;
     - the bench's percentiles.
   - **9, Background jobs and queues:**
     - Redis Streams consumer groups;
     - acknowledging only after the work;
     - retries and the dead list;
     - a crashed worker's pending jobs claimed again;
     - `store.create` with an `id` as idempotency;
     - `POST /imports` and `GET /jobs/:id`;
     - the worker's shutdown.
   - **11, Observability:**
     - the structured log's `message` field, kept equal to Chapter 3's line;
     - spans for abandoned requests;
     - the metric names against OpenTelemetry's HTTP conventions;
     - histogram buckets;
     - trace context;
     - `queue.depth()`;
     - the pinned OpenTelemetry versions.
   - **13, Containers:**
     - the Dockerfile's layers and user;
     - `CMD` and signals;
     - the supervisor's restarts and backoff (and its two harmless variants: close them if they aren't truly equivalent);
     - Compose with three copies behind nginx;
     - health checks;
     - two workers.

     Its Docker tests need `DOCKER_TESTS=1`, built as AGENTS.md's Docker notes say.
3. **Group C: foundations, the rest, and the reading.**
   - **1, Following one request,** and its raw HTTP lab.
   - **2, Networking,** and its timed GET lab (DNS, TCP, TLS timings, and the quoted TLS error).
   - **3, Your first API server:** the routes, validation, error shapes, the body limit, and the request log.
   - **5, Shipping it:** config, graceful shutdown, the CI workflow, and the step that moves `.github`.
   - **12, Load testing:**
     - the k6 script;
     - the open and closed models;
     - the index and query rewrite;
     - each partial fix failing exactly the test it should;
     - the Part II milestone.
   - **14, Designing code:** the LRU cache, the task pool's concurrency limit and errors, the event-loop demo, and the SOLID and pattern claims.
   - **Start here:**
     - the Lab setup, every command checked against Homebrew's and each tool's own docs for an M1 Mac on macOS 26: formula names, keg-only links (`postgresql@16`, `openjdk@21`, `node@22`) and service commands;
     - the timeline's dates and weeks against the Decisions;
     - the contents table against the chapters as written.
   - **The part pages:** their tables, hours and weeks.

   **A reading review** of Start here and Chapters 1 to 5 by a fresh reviewer who reads as the owner will: an experienced frontend engineer, new to backend, on an M1 Mac, starting cold. They report every step that could stall a beginner: a command that assumes something not yet installed, a term used before it's explained, a missing "what you should see". Chapters 6 to 14 get the clarity review below, like every chapter.

## Clarity: no undefined words, nothing explained too thinly

The owner asked for this on 2026-12-24: "check if there are no obscure words without definitions or links to more details, also see if it explained less and if it did to explain more so reader can understand it properly". It is part of this audit for every chapter in scope, Start here and the part pages included, not an extra left for spare budget.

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

The owner's weekly allowance is limited, and the other audits draw on it too. Before each group, and before starting a fresh round of reviewers, ask the owner to check `/usage` if you can't see it, and stop between groups when the allowance runs low. Keep `prompts/audit-parts-1-2-progress.md` current, so a later session can pick up exactly where this one stopped.

Spend the budget on finding and fixing, not on repeating work:

- Reviewers read the earlier ERRATA rows first, and don't report what's already fixed or recorded as equivalent.
- Keep the main session's own reading small, and let reviewers and fix agents carry the long runs.
- Don't rerun the long measurements (Chapter 8's bench, Chapter 12's k6 runs, Chapter 13's rebuild times and the crash under 3,000 requests) unless a fix changes the code a quoted number came from. Then rerun that one on a quiet machine and requote it with the date. Never time anything while reviewers or mutant runs load the machine.
- Don't upgrade dependencies. Run `npm audit` on the notes app and the standalone labs. If a pinned package has a real advisory that reaches what the book does, tell the owner, with a recommendation, rather than changing versions (every later chapter pins against them).

## What this audit can't close

ERRATA's "Not yet verified" section lists what needs the owner's Mac. That includes the Lab setup itself, which has never run on one. Don't try to work around these, and don't count them as findings; a command that is plainly wrong for macOS, by the tool's own docs, is a finding.

## How to run it

1. **Set up the sandbox** as AGENTS.md's sandbox notes say: Postgres 16 under `/var/lib/postgresql`, Redis, Docker with images through a mirror (Chapter 11's `otel-lgtm` and Chapter 13's stack), and k6 v2.4.0 if a Chapter 12 number must be rerun. Check out `reference-solutions` in a worktree. Ask the owner to upload the DDIA first-edition PDF for the page-range recheck (Chapters 1 to 14's DDIA citations and Read alongside, by the range rule above). Never commit it or any extract of it.
2. **Take a baseline.** Build each chapter's starting state, and check the counts AGENTS.md lists:
   - Chapters 6 to 13: `tools/build_state.sh` (its header says how).
   - Chapters 3 to 5: the notes app on `main` plus `starters/ch04/` and `starters/ch05/`, as `starters/README.md` says.
   - Chapters 1, 2 and 14: their `labs/` folders.

   Each starter must fail as listed, and each reference must pass. Run the whole notes-app suite serially and with `--test-concurrency=7`, with Chapter 13's Docker tests (`DOCKER_TESTS=1`), and every later opt-in the app has, because a fix here can break Parts IV and V.
3. **Start fresh reviewers in parallel,** one per chapter or two:
   - in group A: 4 alone, 6 alone, 7 alone, 10 alone;
   - in group B: 8 with 9, 11 alone, 13 alone;
   - in group C: 1 with 2, 3 with 5, 12 with 14, Start here with the part pages, and the reading reviewer or reviewers.

   Give each:
   - the chapter's `book/` file, its starter and its reference;
   - a scratch folder of its own;
   - its own base database (`TEST_DATABASE_URL=postgres://postgres@127.0.0.1/audit06_base`, created first);
   - for Redis, its own key prefix.

   Tell each to:
   - read the chapter's earlier ERRATA rows;
   - write wrong implementations, and report every one the tests accept (each must load and run: a mutant with a syntax error looks caught and isn't);
   - for the security chapters (6 and 7), also try the attacks the chapter defends against, against the reference;
   - check the chapter's claims and quoted numbers against its code and primary sources (RFCs, OWASP, official docs);
   - reproduce its Break its.

   Reviewers report and never edit.
4. **Reproduce every finding yourself** before fixing it.
   - Fix in staged copies of the reference and the starter, then copy them into `reference-solutions` (with its `earlier-versions/` copies) and `main`.
   - A change to a shared file needs every later starting state recounted with `build_state.sh`, and the whole suite rerun.
5. **Close every wrong implementation the tests accept** unless it's equivalent to the reference, and rerun the reviewers' lists on the fixed code. Record the equivalent ones and why. Keep each chapter's test count if you can, with stronger checks; if a count must change, recount it everywhere it appears: the chapter, AGENTS.md and ERRATA.
6. **Doc first, then `book/`.** Change the chapter in the Claude Doc, export the tab, run `tools/postprocess_book.py`, and check it with `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`. Quoted starter code changes through `tools/doc_code_ops.py`.
7. **Rerun everything the group touched:**
   - every starting state and step count;
   - the whole notes-app suite both ways, with every opt-in the changes reach;
   - the standalone labs;
   - every Break it, with its message quoted from the run.
8. **Record it.**
   - In ERRATA: a Corrections row per chapter marked "Parts I and II audit", and at the end a section "Parts I and II, audited on <date>", saying what ran and which chapters were done and which weren't.
   - In AGENTS.md: the contract notes where the code changed, the counts if any changed, and the Progress section.
9. **Commit each chapter as it's finished:**
   - on a `claude/<topic>` branch; fast-forward `main` and push both; push `reference-solutions` separately;
   - end each commit message with the attribution lines from the session's system reminder;
   - never merge `reference-solutions` into `main`, and never commit a solution to `main`.

## Standing rules (the owner's)

- **No copyrighted extracts, no Google internals, no secrets,** and the owner's email nowhere, though the repo is private now. No DDIA text or extract is committed, and the PDF never is.
- **Ask first** before changing the book's structure, plan, numbering or timeline, or an earlier chapter's behavior: show the exact edits and wait. Ask before anything destructive, and never `rm -rf` a path built from a shell variable.
- **Be honest.** Never say something works unless it ran; label estimates as approximate; record what wasn't verified in ERRATA.
- **Do the better fix,** even when it takes longer, rather than explaining a known weakness away.
- If the owner says "wait, I have questions", stop and do nothing until they've asked them.
- **No pull requests** unless the owner asks. This session's GitHub connection can't delete remote branches: ask the owner to.

## At the end

Report to the owner in plain words:

- which groups were done;
- the worst findings and how each was fixed;
- what the tests now catch that they didn't;
- how many terms were defined or linked and how many passages were expanded in each chapter, with examples;
- what the reading review changed in Start here and Chapter 1;
- what was left and why;
- the budget used.

Ask about any decision a finding raised, each with a recommendation.
