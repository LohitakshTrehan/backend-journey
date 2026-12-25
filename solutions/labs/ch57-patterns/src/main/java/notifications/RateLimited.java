// learner: new file (Step 3)
package notifications;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;

/**
 * Decorator: a token bucket per user, as Chapter 27 built in Redis. Each user holds up to
 * {@code limit} tokens, refilled evenly over {@code window}; a normal message takes one, and is
 * dropped when none is left. Urgent messages neither wait nor take a token.
 */
final class RateLimited implements Sender {

    /** Tokens in units of 1/windowMillis of a token, so the arithmetic is exact. */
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
        long cost = window.toMillis();
        long full = cost * limit; // the builder checked that this fits in a long
        // Whole milliseconds: a real clock reads microseconds, and a fraction kept here would be
        // thrown away by toMillis on every call, so a user who tries often would never refill.
        Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        Bucket bucket = buckets.getOrDefault(message.to().userId(), new Bucket(full, now));
        long elapsed = Math.max(0, Math.min(cost, Duration.between(bucket.at(), now).toMillis()));
        long refill = elapsed * limit; // at most full, so this fits
        // Cap before adding: units + refill can reach twice full, which may not fit in a long.
        long units = refill >= full - bucket.units() ? full : bucket.units() + refill;
        // A clock that steps back refills nothing, and doesn't make the same time refill twice.
        Instant at = now.isAfter(bucket.at()) ? now : bucket.at();
        if (units < cost) {
            buckets.put(message.to().userId(), new Bucket(units, at));
            return new Result.Dropped("rate limited");
        }
        buckets.put(message.to().userId(), new Bucket(units - cost, at));
        return inner.send(message);
    }
}
