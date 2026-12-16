# Starters

Files to add to `notes-app/` when you reach a chapter. Run the commands from the repo root.

**Chapter 4** adds the schema, the migration runner, the Postgres store starter, its tests, `test/db.mjs` (which gives each test file its own database) and a Postgres `server.mjs`:

```bash
cp -R starters/ch04/. notes-app/
```

**Chapter 5** adds the config and shutdown starters, the shutdown test fixture, the final `server.mjs`, a placeholder UI, its tests and the CI workflow:

```bash
cp -R starters/ch05/. notes-app/
```

The workflow belongs at the repo root, where GitHub looks for it. Chapter 5's Step 4 tells you when to move it there with `mv notes-app/.github .`, so CI doesn't fail on every push before then.

**Chapter 6** adds the users-and-sessions migration, the `passwords.mjs`, `auth.mjs` and `oidc.mjs` starters, the Google sign-in routes, a new `server.mjs`, a memory store that records owners, and the tests. It also replaces the Chapter 3 to 5 tests with versions that sign in through `fakeAuth()`:

```bash
cp -R starters/ch06/. notes-app/
```

**Chapter 7** adds the `security.mjs` starter and its tests:

```bash
cp -R starters/ch07/. notes-app/
```

Each chapter in the book says which of these files are complete and which you finish.
