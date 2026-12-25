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

    // learner: begin (Step 1) add your own fields here: the items, a lock, and what threads wait on.
    private final Object[] items;
    private int head;
    private int count;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notFull = lock.newCondition();
    private final Condition notEmpty = lock.newCondition();
    // learner: end

    /** Throws {@link IllegalArgumentException} for a capacity below 1. */
    public BoundedQueue(int capacity) {
        // learner: Step 1
        if (capacity < 1) {
            throw new IllegalArgumentException("capacity must be 1 or more, not " + capacity);
        }
        items = new Object[capacity];
    }

    /** Adds the item, waiting for room. */
    public void put(T item) throws InterruptedException {
        // learner: Step 1
        Objects.requireNonNull(item);
        lock.lockInterruptibly();
        try {
            while (count == items.length) {
                notFull.await();
            }
            enqueue(item);
        } finally {
            lock.unlock();
        }
    }

    /** Adds the item if there's room within the timeout; returns whether it did. */
    public boolean offer(T item, Duration timeout) throws InterruptedException {
        // learner: Step 1
        Objects.requireNonNull(item);
        long nanos = TimeUnit.NANOSECONDS.convert(timeout); // saturates, where toNanos() overflows
        lock.lockInterruptibly();
        try {
            while (count == items.length) {
                if (nanos <= 0) {
                    return false;
                }
                nanos = notFull.awaitNanos(nanos);
            }
            enqueue(item);
            return true;
        } finally {
            lock.unlock();
        }
    }

    /** Removes and returns the oldest item, waiting for one. */
    public T take() throws InterruptedException {
        // learner: Step 1
        lock.lockInterruptibly();
        try {
            while (count == 0) {
                notEmpty.await();
            }
            return dequeue();
        } finally {
            lock.unlock();
        }
    }

    /** Removes and returns the oldest item, or null if none arrives within the timeout. */
    public T poll(Duration timeout) throws InterruptedException {
        // learner: Step 1
        long nanos = TimeUnit.NANOSECONDS.convert(timeout); // saturates, where toNanos() overflows
        lock.lockInterruptibly();
        try {
            while (count == 0) {
                if (nanos <= 0) {
                    return null;
                }
                nanos = notEmpty.awaitNanos(nanos);
            }
            return dequeue();
        } finally {
            lock.unlock();
        }
    }

    public int size() {
        // learner: Step 1
        lock.lock();
        try {
            return count;
        } finally {
            lock.unlock();
        }
    }

    // learner: begin (Step 1) add your own helpers here.
    private void enqueue(T item) {
        items[(head + count) % items.length] = item;
        count++;
        notEmpty.signal();
    }

    @SuppressWarnings("unchecked")
    private T dequeue() {
        T item = (T) items[head];
        items[head] = null;
        head = (head + 1) % items.length;
        count--;
        notFull.signal();
        return item;
    }
    // learner: end

}
