# The interviewer's follow-up: two limits at once

Open this only when your 90 minutes on the rate limiter are up.

"Partners get 10 requests a second, and 1,000 an hour, both at once." Add a method to `RateLimiters`:

```java
/**
 * A limiter that lets a request through only when every one of limiters would, such as
 * 10 a second and 1,000 an hour together. A request it refuses takes nothing from any of them:
 * once tryAcquire returns false, each limiter is as it would have been without the
 * request. It never lets more through than any one of them allows, from many threads at once.
 * The limiters must be ones this class made, another allOf included; none, a null, or one made
 * elsewhere throws IllegalArgumentException.
 */
public static RateLimiter allOf(RateLimiter... limiters)
```

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/RateLimiterFollowUpTest.java src/test/java/ratelimit/
mvn test -Dtest='ratelimit/*'
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
