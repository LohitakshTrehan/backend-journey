package pubsub;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executor;
import java.util.function.Consumer;
import java.util.regex.Pattern;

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
 * <p><b>Canceling.</b> Once {@link Subscription#cancel} is called, no new call to the handler
 * starts, and cancel returns only when a call in progress has ended. Called from inside the handler,
 * cancel returns at once, and that call is the last. Canceling twice does nothing. Once cancel and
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
    // learner: begin (Step 5)
    private static final Pattern TOPIC = Pattern.compile("[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*");
    private final Executor executor;
    private final Map<String, Topic> topics = new ConcurrentHashMap<>();
    private final List<Subscriber> wildcards = new CopyOnWriteArrayList<>();
    // learner: end

    /** A broker that runs handlers on {@code executor}. */
    public Broker(Executor executor) {
        // learner: Step 5
        if (executor == null) throw new IllegalArgumentException("no executor");
        this.executor = executor;
    }

    // learner: hidden (Step 6)
    // The follow-up changes what subscribe takes: its topic may now be a pattern.
    //
    //   A part that is "*" matches any one part, and "#" as the last part matches any number of
    //   parts, none included. "orders.*" matches "orders.created" but not "orders" or
    //   "orders.eu.created"; "orders.#" matches all three; "#" matches every topic. A subscriber gets
    //   each matching message once. Messages published to one topic reach all its subscribers,
    //   wildcard or not, in one order, and messages one thread publishes reach a wildcard subscriber
    //   in the order published, whatever their topics. Parts compare exactly, as topics do:
    //   "orders.*" doesn't match "Orders.created". Publishing to a topic that only wildcard
    //   subscribers match keeps nothing in the broker once publish returns. A "*" or "#" inside a
    //   part ("ord*"), or a "#" before the last part, throws IllegalArgumentException; publish still
    //   takes only a plain topic.
    // learner: end

    /** Subscribes {@code handler} to {@code topic}. */
    public Subscription subscribe(String topic, Consumer<String> handler) {
        // learner: Step 5
        TopicPattern pattern = TopicPattern.of(topic);
        if (handler == null) throw new IllegalArgumentException("no handler");
        if (pattern.isWildcard()) {
            Subscriber s = new Subscriber(handler, executor, pattern, wildcards::remove);
            wildcards.add(s);
            return s;
        }
        // A topic holding a subscriber never retires, so at removal the map's topic is the one it's in;
        // a second cancel finds none, or a newer topic without it.
        Subscriber s = new Subscriber(handler, executor, pattern, sub -> {
            Topic t = topics.get(topic);
            if (t != null) t.remove(sub);
        });
        while (!topics.computeIfAbsent(topic, k -> new Topic(k, topics)).add(s)) {
            // that topic retired as we found it: the next one is new
        }
        return s;
    }

    /** Hands {@code message} to every subscriber of {@code topic}, and returns without waiting for them. */
    public void publish(String topic, String message) {
        // learner: Step 5
        check(topic);
        if (message == null) throw new IllegalArgumentException("no message");
        while (true) {
            Topic t = wildcards.isEmpty() ? topics.get(topic) : topics.computeIfAbsent(topic, k -> new Topic(k, topics));
            if (t == null || t.publish(topic, message, wildcards)) return;
            // that topic retired as we found it: look again
        }
    }
    // learner: begin (Step 5) add your own methods and classes as you need them.

    private static void check(String topic) {
        if (topic == null || !TOPIC.matcher(topic).matches()) throw new IllegalArgumentException("not a topic: " + topic);
    }
    // learner: end
}
