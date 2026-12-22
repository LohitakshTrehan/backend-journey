// learner: new file (Step 5)
package notifications.followup;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

import notifications.Message;
import notifications.Result;
import notifications.Sender;

/**
 * Decorator: a message whose id was sent within the window is dropped as a duplicate. Only a
 * message that was sent counts: one that failed, was held or was dropped may come again.
 */
public final class Deduplicating implements Sender {

    private final Sender inner;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Instant> sent = new HashMap<>();

    public Deduplicating(Sender inner, Duration window, Clock clock) {
        this.inner = inner;
        this.window = window;
        this.clock = clock;
    }

    @Override
    public Result send(Message message) {
        Instant now = clock.instant();
        Instant last = sent.get(message.id());
        if (last != null && now.isBefore(last.plus(window))) {
            return new Result.Dropped("duplicate");
        }
        Result result = inner.send(message);
        if (result instanceof Result.Sent) {
            sent.put(message.id(), now);
        }
        return result;
    }
}
