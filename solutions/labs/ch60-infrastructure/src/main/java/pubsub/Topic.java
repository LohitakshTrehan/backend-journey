// learner: new file (Step 5)
package pubsub;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.locks.ReentrantLock;

/**
 * A topic's subscribers. Publishing holds the topic's lock while it hands a message to every
 * subscriber, so two publishers' messages reach all subscribers in one order. Handing over never
 * waits for a handler, so the lock is held only briefly.
 */
final class Topic {
    private final ReentrantLock lock = new ReentrantLock();
    private final List<Subscriber> subscribers = new ArrayList<>();

    void add(Subscriber s) {
        lock.lock();
        try {
            subscribers.add(s);
        } finally {
            lock.unlock();
        }
    }

    void remove(Subscriber s) {
        lock.lock();
        try {
            subscribers.remove(s);
        } finally {
            lock.unlock();
        }
    }

    void publish(String topic, String message, List<Subscriber> wildcards) {
        RuntimeException refused = null;
        lock.lock();
        try {
            for (Subscriber s : subscribers) refused = offer(s, message, refused);
            for (Subscriber s : wildcards) {
                if (s.matches(topic)) refused = offer(s, message, refused);
            }
        } finally {
            lock.unlock();
        }
        if (refused != null) throw refused; // every subscriber has the message; the executor refused a task
    }

    private static RuntimeException offer(Subscriber s, String message, RuntimeException refused) {
        try {
            s.offer(message);
            return refused;
        } catch (RuntimeException e) {
            return refused != null ? refused : e;
        }
    }
}
