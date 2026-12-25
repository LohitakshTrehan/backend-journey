# Master prompt: a second audit of Part III

Written 2026-12-24, beside the audits of Parts I and II, IV, and V and VI. Start a fresh session (the owner picks the model) and say "Read `prompts/audit-part-3.md` and do it". Ask the owner to upload the DDIA first-edition PDF at the start: Part III leans on DDIA more than any other part, and its page ranges need a recheck (below). Never commit the PDF or any extract of it.

## The job

Run a second full adversarial pass over Part III (how systems scale): Chapters 15 to 24, all in Go. Each chapter has already had:

- a batch review with wrong implementations on 2026-12-16 or 17 (batches 1 to 4);
- the part audit on 2026-12-17;
- the whole book's second audit the same day.

ERRATA lists what each found: the sections "Chapters 14 to 16 (batch 1)" to "Chapters 23 and 24 (batch 4)" and "Part III, audited on 2026-12-17", plus the Corrections rows marked "Part III audit". A fresh reviewer with different blind spots still finds real bugs: the Part VII audit found one in Chapter 58 that its batch review had called harmless.

Part III was audited before the book's later standards, so check these too:

- **Wrong implementations:** close every one the tests accept, as the rule set on 2026-12-18 requires. Part III's reviews kept a few as "harmless" or "rare"; recheck each claim, and close it if it isn't truly equivalent.
- **DDIA page ranges:** a section's range runs to the page before the next section when that section starts at the top of a page. AGENTS.md says it applies from Chapter 20 on, and that Chapters 15 to 19 weren't rechecked. Recheck every DDIA citation and Read alongside entry in Chapters 15 to 24 against the PDF with `tools/ddia_pages.py`.
- **Each option explained:** since batch 5, lessons explain every design option with an example and its pros and cons, and Part III predates that. Note any option a chapter names without explaining it, as a reading finding.

Read `AGENTS.md` first. It holds:

- the chapter format, the verification standard and the doc connector's pitfalls;
- the sandbox notes, including Chapter 17's MongoDB and Cassandra images, Chapter 19's cluster run as `postgres`, Maelstrom for Chapters 22 and 23, and Go with `GOTOOLCHAIN`;
- each lab's description under "Progress" (Chapters 14 to 24) and its test count;
- every decision.

Don't reopen a decision the owner made; ask if a finding seems to need one changed.

## Running beside the other prompts

- **The visuals prompt** (`prompts/visuals.md`) may add visuals to Part III. Never run it on Part III while this audit runs: both edit and export the same doc tabs, and one export would undo the other.
- **The other audits** (Parts I and II, IV, V and VI) touch other chapters, but share `book/ERRATA.md`, `AGENTS.md`, `main` and `reference-solutions`. Chapter 15's Go service lives in `notes-app/go/` beside the Node app, and Chapter 4's text is cited from Chapters 16 and 21. Best: run this one alone. If another runs at the same time:
  - fetch and merge before every commit (`git fetch origin main && git merge --no-edit FETCH_HEAD`, and the same for `reference-solutions`);
  - keep ERRATA rows to your own chapters, and never force-push;
  - rerun Chapter 15's suite, and the Node app's if a merge touched it.

## Scope, in groups

Work group by group, and finish a group completely (fixed, rerun, exported, committed, pushed) before starting the next. Stop between groups, never in the middle of a fix. The groups go from the most likely to hold a real bug to the least.

1. **Group A: concurrency, transactions and consensus.**
   - **20, Partitioning:**
     - `Hash`, `ModN`, the ring of virtual nodes, `Slots` and `Ranges` that split;
     - the `Cluster`:
       - `Put`'s row lock and slot, and concurrent `Put`s of one note;
       - the global index written inside the transaction, and its errors;
       - `ByTagLocal` keeping only the owner shard's IDs;
       - `Rebalance`'s copy, switch and delete, with a failure at each point;
     - the tracer's `pauseAt` gate;
     - `cmd/moves`' table.
   - **21, Transactions and isolation:**
     - each of the five anomalies happening on every run through `testHook` and `pairUp`;
     - `InTx`'s retries of 40001 and 40P01, at `COMMIT` too;
     - each fix (`LikeAtomic`, `LikeLocked`, `Edit`, `ShiftReport`, the two `GoOffCall`s, `Pin`, `Swap`) under the isolation level the chapter says;
     - the SSI and 2PL claims against Postgres's docs.
   - **22, Faults, clocks and networks:**
     - `UniqueIDs` under Maelstrom and in-process with `-race`;
     - the broadcast under partitions (3c to 3e), and its message counts and latencies against the challenge's targets;
     - the EDN parser and the history scan;
     - the lease and fencing-token lesson.
   - **23, Consistency and consensus:**
     - `Counter` on `seq-kv`, with the string catch-up value and `seq-kv`'s stale reads;
     - `Kafka` on `lin-kv`: offsets, gaps and polls;
     - the lock service:
       - `FSM.Apply` deciding from the leader's time;
       - tokens as log indexes, and renewals;
       - `Snapshot` and `Restore`;
     - `Service.Holder` through `Barrier`;
     - `TestHolderIsLinearizable`'s timeouts;
     - the cluster's cut and restored links;
     - the fencing `Store`.
2. **Group B: storage, replication, models and encoding.**
   - **16, Storage engines:**
     - the log store's writes, reads and index;
     - fsync through `syncFile` and `syncDir`;
     - crash recovery with a torn last record;
     - segments, compaction and its swap;
     - the `RWMutex` and group commit;
     - `readRecord`'s `testHook`.
   - **19, Replication:**
     - `cluster.sh`;
     - the lag meter;
     - the read router's read-your-writes and monotonic reads from LSNs, with a replica that falls behind or comes back;
     - the synchronous standby claims.

     Each reviewer needs its own cluster (`PORT=5543` and so on).
   - **17, Data models:**
     - the three stores behind one `Store` interface;
     - the shape tests (queries counted, every Cassandra query naming a partition, every MongoDB query using an index);
     - comments and tags in each model;
     - `IF NOT EXISTS` and its Paxos claim;
     - `TestCompare`'s numbers.

     It needs MongoDB 8 and Cassandra 5 in Docker (Cassandra takes about a minute to be healthy, and about 760 MiB).
   - **18, Encoding and schema evolution:**
     - the hand-written wire decoder against protobuf's encoding spec (varints, zigzag, length-delimited fields, unknown fields);
     - the breaking-change checker's rules (deleted message or field, type groups, cardinality, JSON names, reserved numbers);
     - `old/notes.proto` against Chapter 10's `starters/ch10/notes.proto`;
     - `cmd/wire`'s quoted output.
3. **Group C: the rest.**
   - **15, Go in a week:**
     - the Go service's `GET /notes/{id}` and its parity with the Node app (`go/testdata/node-server.mjs`);
     - the in-flight limit: 503 with `Retry-After: 1` after 100 ms, and `MAX_IN_FLIGHT` 0;
     - goroutines, mutexes, semaphores and deadlock in the lesson;
     - the race detector's claims;
     - `main.go`'s exit on a failed listen;
     - the `TestMain` helper-process pattern.
   - **24, Reading the Google papers:**
     - TrueTime on simulated time (drift, syncs, ε's sawtooth);
     - commit wait;
     - the multi-version store's `ReadAt`;
     - `cmd/sawtooth`'s quoted output;
     - every claim about GFS, MapReduce, Bigtable, Chubby, Spanner and Dynamo against the papers themselves.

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

The owner's weekly allowance is limited, and the other audits draw on it too. Before each group, and before starting a fresh round of reviewers, ask the owner to check `/usage` if you can't see it, and stop between groups when the allowance runs low. Keep `prompts/audit-part-3-progress.md` current, so a later session can pick up exactly where this one stopped.

Spend the budget on finding and fixing, not on repeating work:

- Reviewers read the earlier ERRATA rows first, and don't report what's already fixed or recorded as equivalent.
- Keep the main session's own reading small, and let reviewers and fix agents carry the long runs.
- Maelstrom is slow:
  - each run takes 35 to 45 seconds, and Chapter 23's `TestKafka` 75 to 100;
  - parallel runs inflate latencies and can fail the latency checks, so run Maelstrom tests one at a time on the whole machine, never beside another reviewer's Maelstrom run;
  - judge a Maelstrom mutant by one run first, and repeat only the ones that pass.
- Don't rerun the quoted measurements (Chapter 16's timings, Chapter 17's `TestCompare`, Chapter 19's lag, Chapter 22's latencies, Chapter 23's runs) unless a fix changes the code a quoted number came from. Then rerun that one on a quiet machine and requote it with the date. Never time anything while reviewers or mutant runs load the machine.

## What this audit can't close

ERRATA's "Not yet verified" section lists what needs the owner's Mac, such as installs and the numbers each chapter asks the learner to measure. Don't try to work around these, and don't count them as findings.

## How to run it

1. **Set up the sandbox** as AGENTS.md's sandbox notes say:
   - Postgres 16 under `/var/lib/postgresql`;
   - Docker with `mongo:8` and `cassandra:5` through `mirror.gcr.io`, tagged with their normal names;
   - Chapter 19's cluster copied and run as `postgres` from `/var/lib/postgresql`, one per reviewer on its own ports;
   - Maelstrom v0.2.4 in the scratchpad, with `gnuplot-nox` and `graphviz`, and Java 21 (already there);
   - Go with `GOTOOLCHAIN=go1.27.5`, plus Go 1.25.0 for the oldest-version check;
   - `reference-solutions` checked out in a worktree.
2. **Take a baseline.** For each chapter in the group, check the counts AGENTS.md lists:
   - Chapter 15 from the end-of-Chapter-13 app plus `starters/ch15/`;
   - Chapters 16 to 24 from their `labs/` folders.

   Each starter must fail as listed, and each reference must pass. For each lab, run `go vet ./...`, `gofmt -l .` and `go test -race -count=3 ./...` (`-count=1` for the Maelstrom tests), and again with Go 1.25.0.
3. **Start fresh reviewers in parallel,** one per chapter or two:
   - in group A: 20 alone, 21 alone, and 22 with 23, so one reviewer owns the Maelstrom runs;
   - in group B: 16 alone, 19 alone, 17 alone and 18 alone;
   - in group C: 15 with 24.

   Give each:
   - the chapter's `book/` file, its starter and its reference;
   - a scratch folder of its own;
   - its own base database (`TEST_DATABASE_URL=postgres://postgres@127.0.0.1/reaudit20_base`, created first): Chapters 17, 20 and 21 name their databases and keyspace after it;
   - for Chapter 19, its own cluster.

   Tell each to:
   - read the chapter's earlier ERRATA rows;
   - write wrong implementations, and report every one the tests accept (each must build: a Go mutant that doesn't compile looks caught and isn't);
   - recheck every mutant the earlier reviews kept as harmless;
   - check the chapter's claims and quoted numbers against its code and primary sources (the papers, Postgres's docs, protobuf's encoding spec, Raft's paper, Maelstrom's own source for `seq-kv` and `lin-kv`);
   - reproduce its Break its.

   Reviewers report and never edit.
4. **Reproduce every finding yourself** before fixing it.
   - Fix in staged copies of the reference and the starter, then copy them into `reference-solutions` and `main`.
   - Part III's starters live in `labs/chNN-*/`, and Chapter 15's in `starters/ch15/`. They change by hand.
   - Keep chapters independent: a fix to Chapter 15 may not change the Node app, and its parity test must keep passing. If a change to earlier work seems unavoidable, explain why and ask the owner first.
5. **Close every wrong implementation the tests accept** unless it's equivalent to the reference, and rerun the reviewers' lists on the fixed code. A concurrency bug must fail on every run, as Chapter 20's do since the last audit: make it deterministic with the lab's hooks (`testHook`, `pairUp`, `pauseAt`), not by retrying the test. Record the equivalent ones and why. Keep each chapter's test count if you can, with stronger checks; if a count must change, recount it everywhere it appears.
6. **Doc first, then `book/`.** Change the chapter in the Claude Doc, export the tab, run `tools/postprocess_book.py`, and check it with `tools/check_quotes.py --partial`, `tools/curly_quotes.py` and `tools/sentence_lengths.py`. Quoted starter code changes through `tools/doc_code_ops.py`. DDIA citations keep the book's format, `(Ref: DDIA: chapter N page X-Y)`.
7. **Rerun everything the group touched:**
   - every starting state;
   - each lab's full check with both Go versions;
   - the Maelstrom tests one at a time;
   - every Break it, with its message quoted from the run.
8. **Record it.**
   - In ERRATA: a Corrections row per chapter marked "second Part III audit", and at the end a section "Part III, audited again on <date>", saying what ran and which chapters were done and which weren't.
   - In AGENTS.md: the labs' descriptions where the code changed, the counts if any changed, and the Progress section.
9. **Commit each chapter as it's finished:**
   - on a `claude/<topic>` branch; fast-forward `main` and push both; push `reference-solutions` separately;
   - end each commit message with the attribution lines from the session's system reminder;
   - never merge `reference-solutions` into `main`, and never commit a solution to `main`.

## The pictures

Chapters gained interactive pictures on 2026-12-25 (`prompts/visuals-plan-parts-3-7.md`; widget ids in AGENTS.md's tab list; the owner chose to build them before this audit). Each reviewer checks them with the chapter: every label, number and order of events against the text and the code, in every state, with `tools/widget_shots.mjs`. When a fix changes a fact a picture shows, change the picture in the same commit, and its image in `book/images/`.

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
- which DDIA ranges changed;
- what was left and why;
- the budget used.

Ask about any decision a finding raised, each with a recommendation.
