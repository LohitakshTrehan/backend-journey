# Errata and verification status

## Verified before publishing (Part I)

- All lab code ran: each starter fails its tests and a reference solution passes. That covers 4 tests each in Chapters 1 and 2, and 28 across Chapters 3 to 5, run on Postgres 16 and Node 22.
- Each Break it error quoted in Chapters 1 to 5 was reproduced, for example `curl: (52) Empty reply from server`, `ERR_TLS_CERT_ALTNAME_INVALID`, and a 5 MB body becoming a 500.
- The numbers quoted were measured. On 200,000 rows, a title lookup took 17.5 ms without an index and 0.08 ms with one. The Chapter 4 tag race ends with both tag sets.
- Every free link was checked to load. AlgoMaster lesson URLs were taken from the live course pages.

## Not yet verified

- The GitHub Actions workflow (Chapter 5) was checked as valid YAML but hasn't run on GitHub.
- The Cloud Run, Secret Manager and Neon deploy steps (Chapter 5) haven't run, because there's no Google Cloud account here.
- The macOS commands, including Homebrew installs and `openssl ... -addext` (Chapter 2 tests), weren't tested on a Mac, only on Linux. If macOS's LibreSSL rejects `-addext`, install OpenSSL with Homebrew and put it first on your PATH.
- AlgoMaster lessons were chosen from course outlines (titles and order), not from reading each lesson.
- DDIA section titles come from the first edition's structure and haven't yet been checked line by line against the book.
- The latency table in Chapter 1 uses widely cited approximate figures.

## Corrections

| Date | Where | What changed |
| --- | --- | --- |
