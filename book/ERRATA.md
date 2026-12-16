# Errata and verification status

## Verified before publishing

### Part I

- All lab code ran: each starter fails its tests and a reference solution passes. That covers 4 tests each in Chapters 1 and 2, and 28 across Chapters 3 to 5, run on Postgres 16 and Node 22.
- Each Break it error quoted in Chapters 1 to 5 was reproduced, for example `curl: (52) Empty reply from server`, `ERR_TLS_CERT_ALTNAME_INVALID`, and a 5 MB body becoming a 500.
- The numbers quoted were measured. On 200,000 rows, a title lookup took 17.5 ms without an index and 0.08 ms with one. The Chapter 4 tag race ends with both tag sets.
- Every free link was checked to load. AlgoMaster lesson URLs were taken from the live course pages.

### Part II, Chapters 6 and 7

- All 55 tests pass with the reference solutions: 28 from Part I, 20 from Chapter 6 and 7 from Chapter 7. They pass three runs in a row one file at a time, and, since 2026-12-16, three runs in a row with `--test-concurrency=7`. Each chapter's starting point fails only where the chapter says it will.
- The naive import really fetches an internal page (an SSRF), and the `net.BlockList` trap in Chapter 7's Break it really blocks `8.8.8.8`.
- Every reading link loads. OWASP's #1 risks, its scrypt settings, and Google's ID-token issuers were checked against their sources.
- An independent reviewer read both chapters and the lab code, and every finding was fixed (see Corrections).

## Not yet verified

- The GitHub Actions workflow (Chapter 5) was checked as valid YAML but hasn't run on GitHub.
- The Cloud Run, Secret Manager and Neon deploy steps (Chapter 5) haven't run, because there's no Google Cloud account here.
- The macOS commands, including Homebrew installs and `openssl ... -addext` (Chapter 2 tests), weren't tested on a Mac, only on Linux. If macOS's LibreSSL rejects `-addext`, install OpenSSL with Homebrew and put it first on your PATH.
- AlgoMaster lessons were chosen from course outlines (titles and order), not from reading each lesson.
- DDIA section titles come from the first edition's structure and haven't yet been checked line by line against the book.
- The latency table in Chapter 1 uses widely cited approximate figures.
- Signing in with a real Google account (Chapter 6, Step 7) hasn't run. Its client code passes 6 tests against a local fake provider, and its account-linking logic is tested against Postgres, but no real Google OAuth client was available here.

## Corrections

| Date | Where | What changed |
| --- | --- | --- |
| 2026-12-16 | Chapters 4 and 6 tests | The Postgres test files shared `notes_test` and wiped each other's tables when run in parallel: three runs at `--test-concurrency=7` gave 7, 6 and 2 failures. Each Postgres test file now creates its own database (`notes_test_ch04`, `notes_test_ch06`) through a new complete helper, `test/db.mjs`, added in Chapter 4. Chapter 4's text and its quoted test changed to match. All 55 tests now pass in three parallel runs. The Chapter 4 and Chapter 6 starting states were rechecked test by test and are unchanged: 7 of Chapter 4's 10 tests fail at first, and 26 of 48 at the start of Chapter 6. |
| 2026-12-15 | Chapters 6 and 7 | Fixed before publishing, from an independent review. `google.mjs` could hand a password account to whoever registered the email first; it now links by Google's `sub`, and switches off an unproven password. The `notes_test` database is shared, so tests now run one file at a time (`--test-concurrency=1`), after 6 failures at 8-way parallelism. Stores now refuse calls without an owner scope. The text on PKCE, `state`, SameSite and GET, CSP, and the curl CSRF demo was corrected. Hard problem 1 now raises scrypt's memory limit. `verifyPassword` and `parseCookies` were hardened. Chapter 6 gained a sign-in UI step. |
