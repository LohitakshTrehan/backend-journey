# The interviewer's follow-up: never wait for a log line

Open this only when your 90 minutes on logging are up.

"Under load, the disk fell behind, the queue filled, and every request thread waited to log a debug line. Requests matter more than debug lines." Add a method to `Logging`:

```java
/**
 * Like async, but a full queue never makes DEBUG or INFO lines wait: they are dropped
 * at once, and counted. WARN and ERROR lines still wait for room. The first line queued after
 * some were dropped is preceded in the target by a WARN line "[async] dropped N lines" ("line"
 * for 1); lines dropped with none queued after them are reported the same way at close, before
 * the target closes.
 */
public static Appender asyncDropping(Appender target, int capacity)
```

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/LoggingFollowUpTest.java src/test/java/logging/
mvn test -Dtest='logging/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
