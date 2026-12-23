package ratelimit;

import java.time.Duration;
import java.time.InstantSource;

/**
 * Makes rate limiters. Each keeps a separate allowance per key (a user, an IP address), and each is
 * safe from many threads at once: however calls interleave, it never lets more requests through
 * than its rule allows. A null key throws {@link IllegalArgumentException}, as does any bad
 * argument here. Both read time from {@code clock}, and a clock that steps back counts as no time:
 * time counts again only once the clock passes the latest time the limiter has seen.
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
        throw new UnsupportedOperationException("tokenBucket: not written yet (Step 1)");
    }

    /**
     * A sliding window per key: a request goes if fewer than {@code limit} requests for its key went
     * in the {@code window} before it. A request that went at time t counts until t + window, and
     * not at that moment. A refused request doesn't count. {@code limit} is at least 1 and
     * {@code window} is longer than zero.
     */
    public static RateLimiter slidingWindow(int limit, Duration window, InstantSource clock) {
        throw new UnsupportedOperationException("slidingWindow: not written yet (Step 1)");
    }
}
