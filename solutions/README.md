# Reference solutions: never merge into main

Working solutions for every lab, so Claude can check each new chapter. `main` stays spoiler-free: the learner doesn't open this branch.

| Path | What it is |
| --- | --- |
| `labs/ch01-raw-http/server.mjs`, `labs/ch02-timed-get/timed-get.mjs` | Solutions to the standalone labs |
| `notes-app/` | The complete app at the end of Chapter 7: every starter from Chapters 3 to 7 applied and finished, with all 55 tests |
| `earlier-versions/ch05-*.mjs` | The app, Postgres store and config at the end of Chapter 5, for checking Chapter 6's starting state |
| `earlier-versions/ch06-app.mjs` | The app at the end of Chapter 6, before Chapter 7's security changes, for checking Chapter 7's starting state |

## Running them

Postgres must be running (see "Sandbox notes" in `CLAUDE.md` on `main`), with a `notes_test` database.

```bash
cp -R solutions/notes-app /tmp/notes-check && cd /tmp/notes-check
npm ci
TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test npm test   # expect 55 of 55
TEST_DATABASE_URL=postgres://postgres@127.0.0.1/notes_test node --test --test-concurrency=7 "test/*.test.mjs"   # must pass too: each Postgres test file makes its own notes_test_<name> database
```

For a lab: copy the starter's test file next to the solution, then run `node --test` there.

## Adding a chapter

1. Copy `notes-app/` somewhere temporary, apply the new `starters/chNN/`, and check that the new tests fail.
2. Write the solution, and check that all tests pass.
3. Copy the result back here, and save the previous app as `earlier-versions/chNN-app.mjs`.
4. Commit to this branch only.
