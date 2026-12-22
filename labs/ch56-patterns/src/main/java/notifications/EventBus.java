package notifications;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;
import java.util.function.Consumer;

/**
 * Observer: publishers post events, and subscribers hear the ones of a type they asked for,
 * without either knowing the other. Single-threaded, like the browser's event loop:
 * <ul>
 *   <li>a listener hears every event that is an instance of its type, subtypes included, in the
 *       order the listeners subscribed;</li>
 *   <li>an event published while another is being delivered waits, and is delivered after it,
 *       in the order published, so every listener hears events in the same order;</li>
 *   <li>a listener that throws doesn't stop the others: the error goes to {@code onError};</li>
 *   <li>a listener closed during a delivery isn't called again, not even for that event; one
 *       that subscribes during a delivery first hears the next event.</li>
 * </ul>
 */
public final class EventBus {

    /** Closing a subscription stops its listener. Closing twice does nothing. */
    public interface Subscription extends AutoCloseable {
        @Override
        void close();
    }

    private final Consumer<RuntimeException> onError;
    // Step 2: add your own fields here.

    public EventBus(Consumer<RuntimeException> onError) {
        this.onError = onError;
    }

    public <E> Subscription subscribe(Class<E> type, Consumer<? super E> listener) {
        throw new UnsupportedOperationException("subscribe: not written yet (Step 2)");
    }

    public void publish(Object event) {
        throw new UnsupportedOperationException("publish: not written yet (Step 2)");
    }
}
