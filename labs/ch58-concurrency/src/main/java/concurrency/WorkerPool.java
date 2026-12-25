package concurrency;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;

/**
 * A fixed set of worker threads taking tasks from a {@link BoundedQueue}: a thread pool, as
 * {@code java.util.concurrent.ThreadPoolExecutor} is one, built small enough to read.
 * <ul>
 *   <li>{@code submit} queues a task and returns its {@link Future}. A task that throws doesn't
 *       kill its worker: the exception is in the future.</li>
 *   <li>When the queue is full, the policy decides: {@code ABORT} throws
 *       {@link RejectedExecutionException}, {@code CALLER_RUNS} runs the task in the submitting
 *       thread, {@code DISCARD} drops it and returns a canceled future.</li>
 *   <li>{@code shutdown} refuses new tasks with {@link RejectedExecutionException}, whatever the
 *       policy, and lets the queued ones finish; {@code shutdownNow} also returns every queued
 *       task, none of which will start, and interrupts the running ones.</li>
 * </ul>
 * Workers are named {@code worker-1}, {@code worker-2} and so on.
 */
public final class WorkerPool {

    /** What {@code submit} does when the queue is full. */
    public enum Rejection { ABORT, CALLER_RUNS, DISCARD }

    private final Rejection policy;
    // Step 2: add your own fields here: the queue, the workers, and the pool's state.

    /** Starts {@code threads} workers at once. Throws {@link IllegalArgumentException} for fewer than 1 thread or a capacity below 1. */
    public WorkerPool(int threads, int queueCapacity, Rejection policy) {
        throw new UnsupportedOperationException("WorkerPool: not written yet (Step 2)");
    }

    public <T> Future<T> submit(Callable<T> task) {
        throw new UnsupportedOperationException("submit: not written yet (Step 2)");
    }

    public void shutdown() {
        throw new UnsupportedOperationException("shutdown: not written yet (Step 2)");
    }

    /** Stops at once: interrupts every running task, and returns the queued tasks that never started. */
    public List<Runnable> shutdownNow() {
        throw new UnsupportedOperationException("shutdownNow: not written yet (Step 2)");
    }

    public boolean isShutdown() {
        throw new UnsupportedOperationException("isShutdown: not written yet (Step 2)");
    }

    /** Whether every worker has exited, after a shutdown. */
    public boolean isTerminated() {
        throw new UnsupportedOperationException("isTerminated: not written yet (Step 2)");
    }

    /** Waits for every worker to exit after a shutdown; returns false if the timeout ran out first. */
    public boolean awaitTermination(Duration timeout) throws InterruptedException {
        throw new UnsupportedOperationException("awaitTermination: not written yet (Step 2)");
    }

    // Step 2: add your own helpers here.
}
