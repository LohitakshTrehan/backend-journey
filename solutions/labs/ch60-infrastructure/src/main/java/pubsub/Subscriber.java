// learner: new file (Step 5)
package pubsub;

import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;

/**
 * One subscriber's mailbox. At most one delivery task per subscriber is ever queued or running
 * ({@code scheduled}), so its handler runs on one thread at a time, in order. Each handler call
 * holds {@code delivering} and checks {@code canceled} first; cancel sets {@code canceled}, then
 * takes {@code delivering}, so it waits for a call in progress and no later call starts.
 */
final class Subscriber implements Subscription, Runnable {
    private final Consumer<String> handler;
    private final Executor executor;
    private final TopicPattern pattern;
    private final Consumer<Subscriber> removal;
    private final Queue<String> mailbox = new ConcurrentLinkedQueue<>();
    private final AtomicBoolean scheduled = new AtomicBoolean();
    private final ReentrantLock delivering = new ReentrantLock();
    private volatile boolean cancelled;

    Subscriber(Consumer<String> handler, Executor executor, TopicPattern pattern, Consumer<Subscriber> removal) {
        this.handler = handler;
        this.executor = executor;
        this.pattern = pattern;
        this.removal = removal;
    }

    boolean matches(String topic) {
        return pattern.matches(topic);
    }

    void offer(String message) {
        if (cancelled) return;
        mailbox.add(message);
        schedule();
    }

    private void schedule() {
        if (scheduled.compareAndSet(false, true)) {
            try {
                executor.execute(this);
            } catch (RuntimeException refused) {
                scheduled.set(false); // the messages wait in the mailbox for the next task the executor takes
                throw refused;
            }
        }
    }

    @Override
    public void run() {
        try {
            String m;
            while ((m = mailbox.poll()) != null) {
                delivering.lock();
                try {
                    if (cancelled) return;
                    try {
                        handler.accept(m);
                    } catch (RuntimeException e) {
                        // A handler's failure is its own; the next message still goes.
                    }
                } finally {
                    delivering.unlock();
                }
            }
        } finally {
            scheduled.set(false);
            // A message added after the last poll, but before scheduled was cleared, found the task
            // still scheduled and didn't start another: look once more.
            if (!cancelled && !mailbox.isEmpty()) {
                try {
                    schedule();
                } catch (RuntimeException refused) {
                    // The executor refused this task: the messages wait for the next publish, as with any
                    // refusal. Thrown from here, it would reach the executor's thread instead.
                }
            }
        }
    }

    @Override
    public void cancel() {
        cancelled = true; // first: a delivery that checks after this starts no call
        removal.accept(this);
        delivering.lock(); // then wait for a call in progress, if any
        try {
            mailbox.clear();
        } finally {
            delivering.unlock();
        }
    }
}
