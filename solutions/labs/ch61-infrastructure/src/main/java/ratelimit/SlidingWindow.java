// learner: new file (Step 1)
package ratelimit;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** A sliding log: the times of the requests that went, per key, oldest first. */
final class SlidingWindow implements Combinable {
    private final int limit;
    private final Duration window;
    private final InstantSource clock;
    private final Map<String, Log> logs = new ConcurrentHashMap<>();
    private final long order = ORDER.incrementAndGet();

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
        if (key == null) throw new IllegalArgumentException("no key");
        Object log = stateFor(key);
        synchronized (log) {
            if (!allows(log)) return false;
            take(log);
            return true;
        }
    }

    @Override
    public Object stateFor(String key) {
        return logs.computeIfAbsent(key, k -> new Log());
    }

    @Override
    public boolean allows(Object state) {
        Log log = (Log) state;
        Instant now = clock.instant();
        if (now.isBefore(log.latest)) now = log.latest; // a clock that steps back: no time passed
        log.latest = now;
        while (!log.times.isEmpty() && !log.times.peekFirst().plus(window).isAfter(now)) log.times.pollFirst();
        return log.times.size() < limit;
    }

    @Override
    public void take(Object state) {
        Log log = (Log) state;
        log.times.addLast(log.latest);
    }

    @Override
    public long order() {
        return order;
    }
}
