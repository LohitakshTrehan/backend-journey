package pubsub;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * Topics and subscribers inside one process, safe for many threads at once.
 *
 * <p><b>Topics.</b> A topic is a name made of parts joined by dots, each part one or more letters,
 * digits, hyphens or underscores, such as "orders.created".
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
 *   <li>a handler that throws still gets the messages after.</li>
 * </ul>
 *
 * <p><b>Cancelling.</b> Once {@link Subscription#cancel} is called, no new call to the handler
 * starts, and cancel returns only when a call in progress has ended. Called from inside the handler,
 * cancel returns at once, and that call is the last. Cancelling twice does nothing.
 *
 * <p>A null executor, topic, handler or message, or a topic that isn't a name as above, throws
 * {@link IllegalArgumentException}. The broker never shuts the executor down.
 */
public final class Broker {
    // learner: begin (Step 5)
    private static final Pattern TOPIC = Pattern.compile("[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*");
    private final Executor executor;
    private final Map<String, Topic> topics = new ConcurrentHashMap<>();
    // learner: end

    /** A broker that runs handlers on {@code executor}. */
    public Broker(Executor executor) {
        // learner: Step 5
        if (executor == null) throw new IllegalArgumentException("no executor");
        this.executor = executor;
    }

    /** Subscribes {@code handler} to {@code topic}. */
    public Subscription subscribe(String topic, Consumer<String> handler) {
        // learner: Step 5
        check(topic);
        if (handler == null) throw new IllegalArgumentException("no handler");
        Topic t = topics.computeIfAbsent(topic, k -> new Topic());
        Subscriber s = new Subscriber(handler, executor, t);
        t.add(s);
        return s;
    }

    /** Hands {@code message} to every subscriber of {@code topic}, and returns without waiting for them. */
    public void publish(String topic, String message) {
        // learner: Step 5
        check(topic);
        if (message == null) throw new IllegalArgumentException("no message");
        Topic t = topics.get(topic);
        if (t != null) t.publish(message);
    }
    // learner: begin (Step 5) add your own methods and classes as you need them.

    private static void check(String topic) {
        if (topic == null || !TOPIC.matcher(topic).matches()) throw new IllegalArgumentException("not a topic: " + topic);
    }
    // learner: end
}
