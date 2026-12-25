package concurrency;

import java.time.Duration;
import java.util.Objects;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

/**
 * A first-in, first-out queue with a fixed capacity, safe for any number of threads: the
 * producer-consumer queue. {@code put} waits while the queue is full and {@code take} while it's
 * empty; {@code offer} and {@code poll} wait at most a timeout, and give up only if the queue stayed
 * full or empty all that time. Elements can't be null. A thread interrupted while it waits gets an
 * {@link InterruptedException}, and the queue is left as it was.
 */
public final class BoundedQueue<T> {

    // Step 1: add your own fields here: the items, a lock, and what threads wait on.

    /** Throws {@link IllegalArgumentException} for a capacity below 1. */
    public BoundedQueue(int capacity) {
        throw new UnsupportedOperationException("BoundedQueue: not written yet (Step 1)");
    }

    /** Adds the item, waiting for room. */
    public void put(T item) throws InterruptedException {
        throw new UnsupportedOperationException("put: not written yet (Step 1)");
    }

    /** Adds the item if there's room within the timeout; returns whether it did. */
    public boolean offer(T item, Duration timeout) throws InterruptedException {
        throw new UnsupportedOperationException("offer: not written yet (Step 1)");
    }

    /** Removes and returns the oldest item, waiting for one. */
    public T take() throws InterruptedException {
        throw new UnsupportedOperationException("take: not written yet (Step 1)");
    }

    /** Removes and returns the oldest item, or null if none arrives within the timeout. */
    public T poll(Duration timeout) throws InterruptedException {
        throw new UnsupportedOperationException("poll: not written yet (Step 1)");
    }

    public int size() {
        throw new UnsupportedOperationException("size: not written yet (Step 1)");
    }

    // Step 1: add your own helpers here.

}
