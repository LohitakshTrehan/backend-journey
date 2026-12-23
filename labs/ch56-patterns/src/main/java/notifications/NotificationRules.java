package notifications;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.function.Function;

/** Which messages each kind of event sends, and the subscription that sends them. */
public final class NotificationRules {

    private NotificationRules() {
    }

    /**
     * The messages an event sends, one per recipient, each with the id {@code eventId:userId}:
     * <ul>
     *   <li>a comment: every watcher but its author, once each, in the order the event lists
     *       them, titled "New comment on " and the note's title, with the body
     *       "{author} left a comment.";</li>
     *   <li>a password change: urgent, titled "Your password was changed", with the body
     *       "If this wasn't you, reset your password now.";</li>
     *   <li>a failed payment: titled "A payment failed", with the body "Your payment of $12.34
     *       didn't go through." for 1234 cents.</li>
     * </ul>
     * A user the directory doesn't know gets nothing.
     */
    public static List<Message> messagesFor(Event event, Function<String, Optional<Recipient>> directory) {
        throw new UnsupportedOperationException("messagesFor: not written yet (Step 4)");
    }

    /** Subscribes to every event on the bus and sends its messages through the notifier. */
    public static EventBus.Subscription attach(EventBus bus, Notifier notifier,
                                               Function<String, Optional<Recipient>> directory) {
        throw new UnsupportedOperationException("attach: not written yet (Step 4)");
    }
}
