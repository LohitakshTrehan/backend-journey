# Reference solutions: never merge into main

Working solutions for every lab, so Claude can check each new chapter. `main` stays spoiler-free: the learner doesn't open this branch.

| Path | What it is |
| --- | --- |
| `labs/ch01-raw-http/server.mjs`, `labs/ch02-timed-get/timed-get.mjs` | Solutions to the standalone labs |
| `notes-app/` | The complete app at the end of Chapter 10: every starter from Chapters 3 to 10 applied and finished, with all 85 tests, `worker.mjs` and the gRPC service |
| `earlier-versions/ch05-*.mjs` | The app, Postgres store and config at the end of Chapter 5, for checking Chapter 6's starting state |
| `earlier-versions/ch06-app.mjs` | The app at the end of Chapter 6, before Chapter 7's security changes, for checking Chapter 7's starting state |
| `earlier-versions/ch07-*`, `ch08-*`, `ch09-*` | `app.mjs`, `config.mjs`, `server.mjs`, `store-pg.mjs` and `package.json` at the end of Chapters 7, 8 and 9, plus `ch09-auth.mjs` (before Chapter 10's `userForToken`). Together with `notes-app/` they rebuild any chapter's starting point: every other file is the same as in `notes-app/`, or is added by a later chapter. |

## Running them

Postgres and Redis must be running (see "Sandbox notes" in `CLAUDE.md` on `main`), with a `notes_test` database.

```bash
cp -R solutions/notes-app /tmp/notes-check && cd /tmp/notes-check
npm ci
TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test npm test   # expect 85 of 85
TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test node --test --test-concurrency=7 "test/*.test.mjs"   # must pass too: each Postgres test file makes its own notes_test_<name> database, each Redis test file its own key prefix
```

For a lab: copy the starter's test file next to the solution, then run `node --test` there. Chapter 1's lab has 5 tests and Chapter 2's has 4.

## Adding a chapter

1. Copy `notes-app/` somewhere temporary, apply the new `starters/chNN/`, and check that the new tests fail.
2. Write the solution, and check that all tests pass.
3. Copy the result back here, and save the previous version of every file the chapter changed as `earlier-versions/chNN-<file>`, where NN is the previous chapter.
4. Commit to this branch only.
