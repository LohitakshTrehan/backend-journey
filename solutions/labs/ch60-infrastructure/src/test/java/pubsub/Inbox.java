package pubsub;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

/** A test handler: records each message and the thread it ran on, and notices calls that overlap. */
class Inbox implements Consumer<String> {
    private final List<String> got = new ArrayList<>();
    private final List<String> threads = new ArrayList<>();
    private final AtomicInteger inside = new AtomicInteger();
    final AtomicInteger overlaps = new AtomicInteger();

    @Override
    public void accept(String message) {
        if (inside.incrementAndGet() != 1) overlaps.incrementAndGet();
        try {
            before(message);
            synchronized (this) {
                got.add(message);
                threads.add(Thread.currentThread().getName());
                notifyAll();
            }
            after(message);
        } finally {
            inside.decrementAndGet();
        }
    }

    /** Subscribes a handler nothing else holds to {@code topic}, cancels it, and waits for the garbage collector to take it. */
    static boolean letGoOnceCancelled(Broker broker, String topic) throws InterruptedException {
        java.lang.ref.WeakReference<Consumer<String>> ref = cancelledHandler(broker, topic);
        long until = System.nanoTime() + 10_000_000_000L;
        while (ref.get() != null && System.nanoTime() < until) {
            System.gc();
            Thread.sleep(20);
        }
        return ref.get() == null;
    }

    private static java.lang.ref.WeakReference<Consumer<String>> cancelledHandler(Broker broker, String topic) {
        Consumer<String> handler = new Inbox();
        broker.subscribe(topic, handler).cancel();
        return new java.lang.ref.WeakReference<>(handler);
    }

    /** Publishes to a fresh topic name nothing else holds, and waits for the garbage collector to take the name. */
    static boolean topicLetGoOncePublished(Broker broker, String prefix) throws InterruptedException {
        java.lang.ref.WeakReference<String> ref = publishedOnce(broker, prefix);
        long until = System.nanoTime() + 10_000_000_000L;
        while (ref.get() != null && System.nanoTime() < until) {
            System.gc();
            Thread.sleep(20);
        }
        return ref.get() == null;
    }

    private static java.lang.ref.WeakReference<String> publishedOnce(Broker broker, String prefix) {
        String topic = new String(prefix + "." + System.nanoTime());
        broker.publish(topic, "x");
        return new java.lang.ref.WeakReference<>(topic);
    }

    /** Runs before a message is recorded. */
    void before(String message) {
    }

    /** Runs after a message is recorded. */
    void after(String message) {
    }

    synchronized List<String> got() {
        return List.copyOf(got);
    }

    synchronized List<String> threads() {
        return List.copyOf(threads);
    }

    /** Waits up to {@code millis} for {@code n} messages; returns those that came. */
    synchronized List<String> await(int n, long millis) throws InterruptedException {
        long until = System.nanoTime() + millis * 1_000_000;
        while (got.size() < n) {
            long left = until - System.nanoTime();
            if (left <= 0) break;
            wait(Math.max(1, left / 1_000_000));
        }
        return List.copyOf(got);
    }
}
