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
