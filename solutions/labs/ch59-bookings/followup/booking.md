# The interviewer's follow-up: seats side by side

Open this only when your 90 minutes on movie booking are up.

"Groups want to sit together, and they don't care which seats." Add a method to `BookingSystem`:

```java
/**
 * Holds count seats side by side in one row: the first row, from A, that has that many free
 * seats next to each other, and in it the leftmost such seats. Like hold, it's all or nothing,
 * expires the same way, and is safe from many threads at once. When no row has room, it throws
 * SeatsUnavailableException with an empty list and, like a refused hold, uses no hold id. count
 * goes from 1 to the show's seats per row;
 * anything else, an unknown show or a blank user throws IllegalArgumentException.
 */
public Hold holdTogether(String show, String user, int count)
```

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/BookingFollowUpTest.java src/test/java/booking/
mvn test -Dtest='booking/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
