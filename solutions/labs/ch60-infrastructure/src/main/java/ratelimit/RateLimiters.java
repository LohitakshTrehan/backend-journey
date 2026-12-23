package ratelimit;

import java.time.Duration;
import java.time.InstantSource;

/**
 * Makes rate limiters. Each keeps a separate allowance per key (a user, an IP address), and each is
 * safe from many threads at once: however calls interleave, it never lets more requests through
 * than its rule allows. A null key throws {@link IllegalArgumentException}, as does any bad
 * argument here. Both read time from {@code clock}, and a clock that steps back counts as no time.
 */
public final class RateLimiters {
    private RateLimiters() {
    }

    /**
     * A token bucket per key. A key's bucket starts full, with {@code capacity} tokens, and refills
     * continuously at {@code refillPerSecond} tokens a second, never past {@code capacity}: half a
     * second at 10 a second adds 5, and a hundredth of a second adds a tenth of one. A request takes
     * one whole token, if there is one. Both numbers are at least 1.
     */
    public static RateLimiter tokenBucket(int capacity, int refillPerSecond, InstantSource clock) {
        // learner: Step 1
        if (capacity < 1 || refillPerSecond < 1) {
            throw new IllegalArgumentException("capacity and refill are at least 1: " + capacity + ", " + refillPerSecond);
        }
        if (clock == null) throw new IllegalArgumentException("no clock");
        return new TokenBucket(capacity, refillPerSecond, clock);
    }

    /**
     * A sliding window per key: a request goes if fewer than {@code limit} requests for its key went
     * in the {@code window} before it. A request that went at time t counts until t + window, and
     * not at that moment. A refused request doesn't count. {@code limit} is at least 1 and
     * {@code window} is longer than zero.
     */
    public static RateLimiter slidingWindow(int limit, Duration window, InstantSource clock) {
        // learner: Step 1
        if (limit < 1) throw new IllegalArgumentException("limit is at least 1: " + limit);
        if (window == null || window.isNegative() || window.isZero()) throw new IllegalArgumentException("window: " + window);
        if (clock == null) throw new IllegalArgumentException("no clock");
        return new SlidingWindow(limit, window, clock);
    }
    // learner: hidden (Step 2)

    /**
     * A limiter that lets a request through only when every one of {@code limiters} would, such as
     * 10 a second and 1,000 an hour together. A request it refuses takes nothing from any of them:
     * once {@code tryAcquire} returns false, each limiter is as it would have been without the
     * request. It never lets more through than any one of them allows, from many threads at once, and
     * a limiter that appears more than once (itself, or inside an allOf) counts each request once.
     * The limiters must be ones this class made, another allOf included; none, a null, or one made
     * elsewhere throws {@link IllegalArgumentException}.
     */
    public static RateLimiter allOf(RateLimiter... limiters) {
        if (limiters == null || limiters.length == 0) throw new IllegalArgumentException("no limiters");
        for (RateLimiter l : limiters) {
            if (!(l instanceof Combinable) && !(l instanceof AllOf)) {
                throw new IllegalArgumentException("not a limiter from RateLimiters: " + l);
            }
        }
        return new AllOf(limiters);
    }
    // learner: end
}
