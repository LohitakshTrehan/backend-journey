# The interviewer's follow-up: tasks that wait for other tasks

Open this only when your 90 minutes on the scheduler are up.

"The nightly report must run after the export and the cleanup have both finished, and never if either fails." Add a method to `Scheduler`:

```java
/**
 * Runs action once, as soon as every one of prerequisites has run without
 * throwing; at once if they all have. Tasks that one prerequisite's end releases are due at
 * the same moment, so they start in the order they were scheduled. If a prerequisite fails or
 * is cancelled, this task is cancelled, and so are the tasks that wait for it, down the chain.
 * pending() counts it while it waits. The prerequisites are one-shot tasks of this scheduler; none, a null, a
 * periodic task or another scheduler's task throws IllegalArgumentException.
 */
public Task scheduleAfter(Runnable action, Task... prerequisites)
```

As with the other kinds, it throws RejectedExecutionException after shutdown, a task waiting for its prerequisites still runs after shutdown once they have, and shutdownNow cancels it and counts it.

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/SchedulerFollowUpTest.java src/test/java/scheduler/
mvn test -Dtest='scheduler/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
