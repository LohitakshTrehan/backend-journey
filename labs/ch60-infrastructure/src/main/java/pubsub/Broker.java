package pubsub;

import java.util.concurrent.Executor;
import java.util.function.Consumer;

/**
 * Topics and subscribers inside one process, safe for many threads at once.
 *
 * <p><b>Topics.</b> A topic is a name made of parts joined by dots, each part one or more of the
 * ASCII letters (A to Z, a to z), digits, hyphens and underscores, such as "orders.created".
 *
 * <p><b>Subscribing.</b> {@link #subscribe} adds a subscriber with its handler. Every message
 * published to the topic after subscribe returns reaches the handler; none published before
 * subscribe was called does.
 *
 * <p><b>Delivering.</b> {@link #publish} hands the message to each of the topic's subscribers and
 * returns without waiting for any handler: handlers run on the executor given to the broker, never on
 * the publisher's thread. For each subscriber:
 * <ul>
 *   <li>its handler is never called from two threads at once;</li>
 *   <li>it gets its topic's messages in the order they were published, and every subscriber of a
 *       topic gets them in the same order, even when many threads publish at once;</li>
 *   <li>a handler that is slow, or never returns, delays no other subscriber, as long as the
 *       executor has a thread free;</li>
 *   <li>a handler that throws an exception still gets the messages after, and the exception stops
 *       at the broker: the executor never sees it.</li>
 * </ul>
 *
 * <p><b>Cancelling.</b> Once {@link Subscription#cancel} is called, no new call to the handler
 * starts, and cancel returns only when a call in progress has ended. Called from inside the handler,
 * cancel returns at once, and that call is the last. Cancelling twice does nothing. Once cancel and
 * any call in progress have ended, the broker holds no reference to the handler.
 *
 * <p><b>An executor that refuses.</b> If the executor throws when given a task (a
 * RejectedExecutionException, say), publish still hands the message to every subscriber, then
 * throws what the executor threw. The messages wait, and go out, in order, once the executor takes a
 * later task, which the next publish to that subscriber asks for.
 *
 * <p>A null executor, topic, handler or message, or a topic that isn't a name as above, throws
 * {@link IllegalArgumentException}. The broker never shuts the executor down.
 */
public final class Broker {
    // Step 5: add your own fields here.

    /** A broker that runs handlers on {@code executor}. */
    public Broker(Executor executor) {
        throw new UnsupportedOperationException("Broker: not written yet (Step 5)");
    }

    /** Subscribes {@code handler} to {@code topic}. */
    public Subscription subscribe(String topic, Consumer<String> handler) {
        throw new UnsupportedOperationException("subscribe: not written yet (Step 5)");
    }

    /** Hands {@code message} to every subscriber of {@code topic}, and returns without waiting for them. */
    public void publish(String topic, String message) {
        throw new UnsupportedOperationException("publish: not written yet (Step 5)");
    }
    // Step 5: add your own methods and classes as you need them.
}
