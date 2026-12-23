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
    // learner: begin (Step 2)
    private final List<Listener<?>> listeners = new ArrayList<>();
    private final Queue<Object> waiting = new ArrayDeque<>();
    private boolean delivering;

    private static final class Listener<E> {
        final Class<E> type;
        final Consumer<? super E> consumer;
        boolean closed;

        Listener(Class<E> type, Consumer<? super E> consumer) {
            this.type = type;
            this.consumer = consumer;
        }

        void deliver(Object event) {
            if (!closed && type.isInstance(event)) {
                consumer.accept(type.cast(event));
            }
        }
    }
    // learner: end

    public EventBus(Consumer<RuntimeException> onError) {
        this.onError = onError;
    }

    /**
     * Subscribes a listener to events of a type, subtypes included. The bus holds the listener
     * until its subscription is closed, then lets go of it, so a closed listener can be collected.
     */
    public <E> Subscription subscribe(Class<E> type, Consumer<? super E> listener) {
        // learner: Step 2
        Listener<E> entry = new Listener<>(type, listener);
        listeners.add(entry);
        return () -> {
            entry.closed = true;
            listeners.remove(entry);
        };
    }

    /**
     * Delivers an event, or queues it while another is being delivered. If {@code onError} itself
     * throws, its exception reaches the publisher, the bus stays usable, and events still waiting
     * are delivered at the next publish, before that one.
     */
    public void publish(Object event) {
        // learner: Step 2
        waiting.add(event);
        if (delivering) {
            return;
        }
        delivering = true;
        try {
            Object next;
            while ((next = waiting.poll()) != null) {
                for (Listener<?> listener : List.copyOf(listeners)) {
                    try {
                        listener.deliver(next);
                    } catch (RuntimeException e) {
                        onError.accept(e);
                    }
                }
            }
        } finally {
            delivering = false;
        }
    }
}
