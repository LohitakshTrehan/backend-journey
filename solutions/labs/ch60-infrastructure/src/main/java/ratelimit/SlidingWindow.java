// learner: new file (Step 1)
package ratelimit;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** A sliding log: the times of the requests that went, per key, oldest first. */
final class SlidingWindow implements Undoable {
    private final int limit;
    private final Duration window;
    private final InstantSource clock;
    private final Map<String, Log> logs = new ConcurrentHashMap<>();

    private static final class Log {
        final ArrayDeque<Instant> times = new ArrayDeque<>();
        Instant latest = Instant.MIN;
    }

    SlidingWindow(int limit, Duration window, InstantSource clock) {
        this.limit = limit;
        this.window = window;
        this.clock = clock;
    }

    @Override
    public boolean tryAcquire(String key) {
        return acquire(key) != null;
    }

    @Override
    public Runnable acquire(String key) {
        if (key == null) throw new IllegalArgumentException("no key");
        Log log = logs.computeIfAbsent(key, k -> new Log());
        synchronized (log) {
            Instant now = clock.instant();
            if (now.isBefore(log.latest)) now = log.latest; // a clock that steps back: no time passed
            log.latest = now;
            while (!log.times.isEmpty() && !log.times.peekFirst().plus(window).isAfter(now)) log.times.pollFirst();
            if (log.times.size() >= limit) return null;
            log.times.addLast(now);
            Instant at = now;
            return () -> {
                synchronized (log) {
                    log.times.removeLastOccurrence(at); // requests at one instant are alike: any of them will do
                }
            };
        }
    }
}
