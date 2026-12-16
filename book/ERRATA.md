# Errata and verification status

## Verified before publishing

### Part I

- All lab code ran: each starter fails its tests and a reference solution passes. That covers 4 tests each in Chapters 1 and 2, and 28 across Chapters 3 to 5, run on Postgres 16 and Node 22.
- Each Break it error quoted in Chapters 1 to 5 was reproduced, for example `curl: (52) Empty reply from server`, `ERR_TLS_CERT_ALTNAME_INVALID`, and a 5 MB body becoming a 500.
- The numbers quoted were measured. On 200,000 rows, a title lookup took 17.5 ms without an index and 0.08 ms with one. The Chapter 4 tag race ends with both tag sets when nothing locks the note row, and with one set when `UPDATE notes` or `SELECT ... FOR UPDATE` runs first (rechecked 2026-12-16).
- Every free link was checked to load. AlgoMaster lesson URLs were taken from the live course pages.

### Part II, Chapters 6 and 7

- All 55 tests pass with the reference solutions: 28 from Part I, 20 from Chapter 6 and 7 from Chapter 7. They pass three runs in a row one file at a time, and, since 2026-12-16, three runs in a row with `--test-concurrency=7`. Each chapter's starting point fails only where the chapter says it will.
- The naive import really fetches an internal page (an SSRF), and the `net.BlockList` trap in Chapter 7's Break it really blocks `8.8.8.8`.
- Every reading link loads. OWASP's #1 risks, its scrypt settings, and Google's ID-token issuers were checked against their sources.
- An independent reviewer read both chapters and the lab code, and every finding was fixed (see Corrections).

### Part II, Chapters 8 to 10

- All 85 tests pass with the reference solutions: 55 from earlier chapters, 7 from Chapter 8, 8 from Chapter 9 and 15 from Chapter 10. They pass one file at a time, and three runs in a row with `--test-concurrency=7`. Test runs leave no Redis keys behind.
- Each chapter's starting point was checked test by test. Every earlier test keeps passing at every start, because these chapters only add. Chapter 8: 5 of its 7 tests fail at first, and the other 2 pass by design. Chapter 9: all 8 fail. Chapter 10: 14 of 15 fail, and the spec-validity test passes by design.
- The cache bench numbers in Chapter 8 come from three runs of each setting on a 4-core Linux sandbox. So do the import timings and the Redis-outage behavior quoted in Chapters 8 and 9: about 104 ms per read with the offline queue on, 1 to 5 ms with it off, 503 for imports, and a worker that exits 2.17 s after SIGTERM.
- Every Break it error in Chapters 8 to 10 was reproduced. The Chapter 10 check-then-insert race showed only with a 50 ms pause between the check and the insert, as the chapter says.
- The real server ran end to end with Postgres and Redis. Notes were cached with the right TTL, a worker imported example.com, a replayed POST was byte for byte the first response, and the chapter's gRPC client script listed notes.
- Every reading link loads. AlgoMaster lesson URLs were taken from the live course pages. AIP-158 and AIP-155 were quoted from google.aip.dev, the HTTP mapping from googleapis' `code.proto`, and Pub/Sub's exactly-once limits from its docs.

### The whole book, audited on 2026-12-16

- Every DDIA reference was checked against the first edition itself (copyright 2017): the 15 chapter numbers in Start here's contents table, and the 13 section references in Chapters 1 to 10, down to headings such as "Acknowledgments and redelivery" and "Idempotence". One was corrected (see Corrections).
- All 13 tabs of the doc match `book/` exactly. Every chapter has the required sections in order, 3 or 4 Break it items, 5 Check questions with answers, and 4 or 5 Hard problems.
- All 214 external links in the book and the READMEs load. The other 28 URLs in the text are deliberate non-links, such as localhost examples and the SSRF demo addresses. GitHub's web pages refuse scripted requests from the sandbox, so the one GitHub link was confirmed through its raw README.
- Each standalone lab's starter fails its 4 tests and its solution passes them. Chapter 3 starts with 1 of 12 passing. The reference app passes all 85 tests one file at a time and in three runs with `--test-concurrency=7`.
- The public repo holds no secrets, no internal details and no copyrighted material.

## Not yet verified

- The GitHub Actions workflow (Chapter 5) was checked as valid YAML but hasn't run on GitHub.
- The Cloud Run, Secret Manager and Neon deploy steps (Chapter 5) haven't run, because there's no Google Cloud account here.
- The macOS commands, including Homebrew installs and `openssl ... -addext` (Chapter 2 tests), weren't tested on a Mac, only on Linux. If macOS's LibreSSL rejects `-addext`, install OpenSSL with Homebrew and put it first on your PATH.
- AlgoMaster lessons were chosen from course outlines (titles and order), not from reading each lesson.
- The latency table in Chapter 1 uses widely cited approximate figures.
- The CI workflow's Redis service (Chapter 8, Step 4) was checked as valid YAML but hasn't run on GitHub.
- Chapters 8 and 9 stop and start Redis with `brew services`. That wasn't tested on a Mac. The crash and timeout behaviors were reproduced on Linux by stopping Redis with `redis-cli shutdown`.
- Bench numbers and timings come from one Linux sandbox. The import timings went through the sandbox's HTTPS proxy, so they include it.
- The Hard problems in Chapters 8 to 10 were checked for feasibility but not built.
- Part I's Hard problems weren't built either. The "Done when" sentences added to them on 2026-12-16 were checked against the text and the reference app only. For example, the fixed `list()` in Chapter 4 runs one query, so "1,001 queries against 1" holds.
- Signing in with a real Google account (Chapter 6, Step 7) hasn't run. Its client code passes 6 tests against a local fake provider, and its account-linking logic is tested against Postgres, but no real Google OAuth client was available here.

## Corrections

| Date | Where | What changed |
| --- | --- | --- |
| 2026-12-16 | Chapters 3 and 4 (fresh review) | A fresh reviewer read Part I. Chapter 4's all-or-nothing test passed a `create()` with no transaction that wrote its tags before the note; a test-only trigger now makes the tag link fail after the note row, so either order fails without a transaction. Hard problem 5's tag race never happens through `update()`, because its `UPDATE notes` locks the row first; the problem now targets `setTags` on its own, and the answer explains why `update()` is already safe. `migrate.mjs` silently did nothing from a folder whose path has a space; it now compares `import.meta.filename` with `process.argv[1]`. The Chapter 3 tests didn't check the body rules (a string of at most 10,000 characters), an array body, or an empty PATCH, and Chapter 4's didn't check tag trimming or invalid tags on PATCH; those are now assertions in existing tests, so the counts stay the same. Text fixes: 429 is the retryable 4xx; `express.json()` already rejects `null` and numbers; Express sends weak ETags, which `If-Match` never matches, and `fetch` adds `Cache-Control: no-cache` when you set `If-None-Match`; Break it 1 and 2 in Chapter 3 and Break it 1 in Chapter 4 now quote their exact errors; the plans show `Parallel Seq Scan` and `top-N heapsort`; Step 5 no longer truncates the rows Break it 3 needs; full-text search needs varied seed text; test databases are created empty, not copied. Chapter 4's starting state is 8 failures of 10, not 7, with two independently written Chapter 3 solutions. Chapter 3 still starts at 1 of 12, and Chapter 6 at 26 of 48 failing. |
| 2026-12-16 | Part I hard problems | 20 of Part I's 24 Hard problems had no "Done when" sentence, which Chapters 6 to 10 give every build. Each now has one, often in place of a "Write a test that..." or "Prove it..." sentence. Chapter 1's problem 1 and Chapter 3's problem 4 already had one. Chapter 1's problem 4 and Chapter 2's problem 4 are reasoning puzzles with an answer, so they need none. Chapter 4's problem 3 gained a paragraph after its list. |
| 2026-12-16 | Whole book (audit) | Start here's contents table paired Chapter 27 (a Snowflake-style ID generator) with DDIA chapter 6, which never discusses ID generation; it now cites chapter 9, "Noncausal sequence number generators", and chapter 6. Chapter 6 quoted an old `parseCookies` that its starter had replaced with a hardened one; the quote now matches. Start here and Chapter 3 still described the app as stopping at Chapter 5, and five READMEs still described Part I only. Start here now says Redis 7 or later, as Homebrew installs Redis 8. One British spelling became US. |
| 2026-12-16 | Chapters 8 to 10 | Fixed before publishing, from an independent review. A cache that skipped the scope check passed every Chapter 8 test, because an unrelated TypeError matched the test's regex; the test now matches the store's own message and also tries an empty scope on a hit. Cache keys now lowercase the note id, since Postgres accepts a UUID in either case and a write could otherwise leave a stale copy under another spelling. `percentile` multiplies before dividing, because `(7 / 100) * 100` is 7.000000000000001. The worker recreates a consumer group that Redis lost (`NOGROUP`), keeps its `XAUTOCLAIM` cursor between calls, and fails fast while Redis is down, so SIGTERM isn't stuck. `listPage` now picks the page before joining tags: page 1 of 200,000 notes went from 217 ms to about 1.5 ms. The concurrency test for idempotency keys is now deterministic (a 20 ms delay on its queries); without it a check-then-insert race passed 10 of 10 runs. gRPC maps 4xx statuses to their matching codes. The text no longer claims every choice follows the AIPs, and names the page-token rule it bends. It also corrects the claims about deleting cache keys "in any order", about offset paging skipping notes, and about contract tests preventing all drift. Hard problem 1 in Chapter 9 now uses a new store method and route, so earlier routes stay unchanged. Later, US spelling and a postprocess false positive (a bullet starting with "Answer") were fixed. |
| 2026-12-16 | Chapters 4 and 6 tests | The Postgres test files shared `notes_test` and wiped each other's tables when run in parallel: three runs at `--test-concurrency=7` gave 7, 6 and 2 failures. Each Postgres test file now creates its own database (`notes_test_ch04`, `notes_test_ch06`) through a new complete helper, `test/db.mjs`, added in Chapter 4. Chapter 4's text and its quoted test changed to match. All 55 tests now pass in three parallel runs. The Chapter 4 and Chapter 6 starting states were rechecked test by test and are unchanged: 8 of Chapter 4's 10 tests fail at first (corrected later the same day from 7), and 26 of 48 at the start of Chapter 6. |
| 2026-12-15 | Chapters 6 and 7 | Fixed before publishing, from an independent review. `google.mjs` could hand a password account to whoever registered the email first; it now links by Google's `sub`, and switches off an unproven password. The `notes_test` database is shared, so tests now run one file at a time (`--test-concurrency=1`), after 6 failures at 8-way parallelism. Stores now refuse calls without an owner scope. The text on PKCE, `state`, SameSite and GET, CSP, and the curl CSRF demo was corrected. Hard problem 1 now raises scrypt's memory limit. `verifyPassword` and `parseCookies` were hardened. Chapter 6 gained a sign-in UI step. |
