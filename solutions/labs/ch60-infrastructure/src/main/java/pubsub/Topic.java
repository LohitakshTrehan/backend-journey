// learner: new file (Step 5)
package pubsub;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;

/**
 * A topic's subscribers. Publishing holds the topic's lock while it hands a message to every
 * subscriber, so two publishers' messages reach all subscribers in one order. Handing over never
 * waits for a handler, so the lock is held only briefly. A topic left with no subscribers retires:
 * it leaves the broker's map, and anyone still holding it tries again with the map's new one, so
 * the map holds only topics someone subscribes to.
 */
final class Topic {
    private final ReentrantLock lock = new ReentrantLock();
    private final List<Subscriber> subscribers = new ArrayList<>();
    private final String name;
    private final Map<String, Topic> topics;
    private boolean retired;

    Topic(String name, Map<String, Topic> topics) {
        this.name = name;
        this.topics = topics;
    }

    /** Adds a subscriber; false if this topic retired first, and the caller must find the current one. */
    boolean add(Subscriber s) {
        lock.lock();
        try {
            if (retired) return false;
            subscribers.add(s);
            return true;
        } finally {
            lock.unlock();
        }
    }

    void remove(Subscriber s) {
        lock.lock();
        try {
            subscribers.remove(s);
            retireIfEmpty();
        } finally {
            lock.unlock();
        }
    }

    /**
     * Hands the message to every subscriber, plain and matching wildcard, in one order; false if
     * this topic retired first, and the caller must find the current one.
     */
    boolean publish(String topic, String message, List<Subscriber> wildcards) {
        RuntimeException refused = null;
        lock.lock();
        try {
            if (retired) return false;
            for (Subscriber s : subscribers) refused = offer(s, message, refused);
            for (Subscriber s : wildcards) {
                if (s.matches(topic)) refused = offer(s, message, refused);
            }
            retireIfEmpty(); // a topic made only for wildcard subscribers leaves the map again
        } finally {
            lock.unlock();
        }
        if (refused != null) throw refused; // every subscriber has the message; the executor refused a task
        return true;
    }

    private void retireIfEmpty() {
        if (subscribers.isEmpty()) {
            retired = true;
            topics.remove(name, this);
        }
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
