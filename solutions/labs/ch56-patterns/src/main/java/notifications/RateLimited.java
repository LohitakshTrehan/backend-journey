// learner: new file (Step 3)
package notifications;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

/**
 * Decorator: a token bucket per user, as Chapter 27 built in Redis. Each user holds up to
 * {@code limit} tokens, refilled evenly over {@code window}; a normal message takes one, and is
 * dropped when none is left. Urgent messages neither wait nor take a token.
 */
final class RateLimited implements Sender {

    /** Tokens in units of 1/windowNanos of a token, so the arithmetic is exact. */
    private record Bucket(long units, Instant at) {
    }

    private final Sender inner;
    private final int limit;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Bucket> buckets = new HashMap<>();

    RateLimited(Sender inner, int limit, Duration window, Clock clock) {
        this.inner = inner;
        this.limit = limit;
        this.window = window;
        this.clock = clock;
    }

    @Override
    public Result send(Message message) {
        if (message.urgency() == Urgency.URGENT) {
            return inner.send(message);
        }
        long cost = window.toNanos();
        long full = cost * limit;
        Instant now = clock.instant();
        Bucket bucket = buckets.getOrDefault(message.to().userId(), new Bucket(full, now));
        long elapsed = Math.max(0, Math.min(cost, Duration.between(bucket.at(), now).toNanos()));
        long units = Math.min(full, bucket.units() + elapsed * limit);
        if (units < cost) {
            buckets.put(message.to().userId(), new Bucket(units, now));
            return new Result.Dropped("rate limited");
        }
        buckets.put(message.to().userId(), new Bucket(units - cost, now));
        return inner.send(message);
    }
}
