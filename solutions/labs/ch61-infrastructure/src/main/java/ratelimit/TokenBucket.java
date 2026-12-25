// learner: new file (Step 1)
package ratelimit;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tokens kept exactly, in billionths of a token: a second's refill is {@code rate} whole tokens,
 * and a nanosecond's is {@code rate} billionths. No doubles, so no drift.
 */
final class TokenBucket implements Combinable {
    private static final long ONE = 1_000_000_000L;
    private final long full;
    private final long rate;
    private final InstantSource clock;
    private final Map<String, Bucket> buckets = new ConcurrentHashMap<>();
    private final long order = ORDER.incrementAndGet();

    private static final class Bucket {
        long level;
        Instant at;

        Bucket(long level, Instant at) {
            this.level = level;
            this.at = at;
        }
    }

    TokenBucket(int capacity, int rate, InstantSource clock) {
        this.full = capacity * ONE;
        this.rate = rate;
        this.clock = clock;
    }

    @Override
    public boolean tryAcquire(String key) {
        if (key == null) throw new IllegalArgumentException("no key");
        Object bucket = stateFor(key);
        synchronized (bucket) {
            if (!allows(bucket)) return false;
            take(bucket);
            return true;
        }
    }

    @Override
    public Object stateFor(String key) {
        return buckets.computeIfAbsent(key, k -> new Bucket(full, clock.instant()));
    }

    @Override
    public boolean allows(Object state) {
        Bucket bucket = (Bucket) state;
        Instant now = clock.instant();
        if (now.isAfter(bucket.at)) {
            long elapsed = Duration.between(bucket.at, now).toNanos();
            long room = full - bucket.level;
            // Cap before multiplying: elapsed * rate could overflow a long after a long quiet spell.
            bucket.level = elapsed >= (room + rate - 1) / rate ? full : bucket.level + elapsed * rate;
            bucket.at = now;
        }
        return bucket.level >= ONE;
    }

    @Override
    public void take(Object state) {
        ((Bucket) state).level -= ONE;
    }

    @Override
    public long order() {
        return order;
    }
}
