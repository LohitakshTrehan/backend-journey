# The interviewer's follow-up: settle up in fewer payments

Open this only when your 90 minutes on Splitwise are up.

"Nobody wants to make five payments when two would do." Add a method to `Splitwise`:

```java
/**
 * Payments that would settle every balance, made greedily: while anyone owes, the user who owes
 * the most pays the user who is owed the most the smaller of the two amounts; on a tie, the name
 * that sorts first. With n users whose balance isn't 0, that's at most n - 1 payments. It changes
 * nothing: it's a plan, not a record.
 */
public List<Debt> simplify()
```

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/SplitwiseFollowUpTest.java src/test/java/splitwise/
mvn test -Dtest='splitwise/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included, then
answer this: is the greedy plan always the shortest? One of the tests says no. Why is the
shortest one hard to find?
