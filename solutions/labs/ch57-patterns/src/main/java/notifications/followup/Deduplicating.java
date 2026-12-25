// learner: new file (Step 5)
package notifications.followup;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

import notifications.Message;
import notifications.Result;
import notifications.Sender;

/**
 * Decorator: a message whose id was sent within the window is dropped as a duplicate. Only a
 * message that was sent counts: one that failed, was held or was dropped may come again. An id is
 * forgotten once its window has passed, so the map doesn't grow with every message ever sent.
 */
public final class Deduplicating implements Sender {

    private final Sender inner;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Instant> sent = new LinkedHashMap<>(); // oldest send first

    public Deduplicating(Sender inner, Duration window, Clock clock) {
        this.inner = inner;
        this.window = window;
        this.clock = clock;
    }

    @Override
    public Result send(Message message) {
        Instant now = clock.instant();
        forgetExpired(now);
        Instant last = sent.get(message.id());
        if (last != null && now.isBefore(last.plus(window))) {
            return new Result.Dropped("duplicate");
        }
        Result result = inner.send(message);
        if (result instanceof Result.Sent) {
            sent.remove(message.id()); // so it moves to the end, as the newest send
            sent.put(message.id(), now);
        }
        return result;
    }

    /** Drops ids whose window has passed, oldest first, stopping at the first still in its window. */
    private void forgetExpired(Instant now) {
        Iterator<Instant> times = sent.values().iterator();
        while (times.hasNext() && !now.isBefore(times.next().plus(window))) {
            times.remove();
        }
    }
}
