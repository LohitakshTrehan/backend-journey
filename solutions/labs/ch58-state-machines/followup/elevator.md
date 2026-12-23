# The interviewer's follow-up: a car out of service

Open this only when your 90 minutes on the elevator are up.

"Maintenance needs to take a car out of service for a while, and put it back later." Add three
methods to `ElevatorSystem`:

```java
/**
 * Takes car out of service. Its hall calls go at once to the cars still in service, one at a
 * time in the order it was given them, by the usual cost rule. It keeps its car calls (people are
 * inside) and serves them, then waits with its doors closed. Meanwhile it takes no hall calls,
 * and pressing its buttons throws IllegalStateException. Taking out the last car in service
 * throws IllegalStateException; a car already out of service is left as it is.
 */
public void takeOutOfService(int car)

/** Puts car back in service: it takes hall calls and car calls again. */
public void returnToService(int car)

/** Whether car is in service. */
public boolean inService(int car)
```

A car number out of range throws `IllegalArgumentException`, as everywhere else.

Commit your core build first, so you can measure how much the twist changed. Then copy the test
in and run it:

```bash
cp followup/ElevatorFollowUpTest.java src/test/java/elevator/
mvn test
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
Note which files you edited and which you only added to.
