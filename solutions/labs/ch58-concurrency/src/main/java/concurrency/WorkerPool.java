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
    // learner: begin (Step 2) add your own fields here: the queue, the workers, and the pool's state.
    private static final Duration IDLE_CHECK = Duration.ofMillis(20);
    private final BoundedQueue<FutureTask<?>> queue;
    private final List<Thread> workers = new ArrayList<>();
    private final CountDownLatch exited;
    private final Object stateLock = new Object();
    private volatile boolean shutdown;
    private volatile boolean stopped;
    // learner: end

    /** Starts {@code threads} workers at once. Throws {@link IllegalArgumentException} for fewer than 1 thread or a capacity below 1. */
    public WorkerPool(int threads, int queueCapacity, Rejection policy) {
        this.policy = policy;
        // learner: Step 2
        if (threads < 1) {
            throw new IllegalArgumentException("threads must be 1 or more, not " + threads);
        }
        queue = new BoundedQueue<>(queueCapacity);
        exited = new CountDownLatch(threads);
        for (int i = 1; i <= threads; i++) {
            Thread worker = new Thread(this::work, "worker-" + i);
            workers.add(worker);
            worker.start();
        }
    }

    public <T> Future<T> submit(Callable<T> task) {
        // learner: Step 2
        FutureTask<T> future = new FutureTask<>(task);
        synchronized (stateLock) {
            if (shutdown) {
                throw new RejectedExecutionException("shut down");
            }
            try {
                if (queue.offer(future, Duration.ZERO)) {
                    return future;
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new RejectedExecutionException("interrupted while queuing", e);
            }
        }
        switch (policy) {
            case ABORT -> throw new RejectedExecutionException("queue full");
            case CALLER_RUNS -> {
                future.run();
                return future;
            }
            case DISCARD -> {
                CompletableFuture<T> dropped = new CompletableFuture<>();
                dropped.cancel(false);
                return dropped;
            }
        }
        throw new AssertionError(policy);
    }

    public void shutdown() {
        // learner: Step 2
        synchronized (stateLock) {
            shutdown = true;
        }
    }

    /** Stops at once: interrupts every running task, and returns the queued tasks that never started. */
    public List<Runnable> shutdownNow() {
        // learner: Step 2
        List<Runnable> never = new ArrayList<>();
        synchronized (stateLock) {
            shutdown = true;
            stopped = true;
            FutureTask<?> task;
            try {
                while ((task = queue.poll(Duration.ZERO)) != null) {
                    never.add(task);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        for (Thread worker : workers) {
            worker.interrupt();
        }
        return never;
    }

    public boolean isShutdown() {
        // learner: Step 2
        return shutdown;
    }

    /** Whether every worker has exited, after a shutdown. */
    public boolean isTerminated() {
        // learner: Step 2
        return exited.getCount() == 0;
    }

    /** Waits for every worker to exit after a shutdown; returns false if the timeout ran out first. */
    public boolean awaitTermination(Duration timeout) throws InterruptedException {
        // learner: Step 2
        return exited.await(TimeUnit.NANOSECONDS.convert(timeout), TimeUnit.NANOSECONDS);
    }

    // learner: begin (Step 2) add your own helpers here.
    private void work() {
        try {
            while (!stopped) {
                FutureTask<?> task;
                try {
                    task = queue.poll(IDLE_CHECK);
                } catch (InterruptedException e) {
                    continue;
                }
                if (task != null) {
                    task.run();
                    Thread.interrupted();
                } else if (shutdown && queue.size() == 0) {
                    return;
                }
            }
        } finally {
            exited.countDown();
        }
    }
    // learner: end
}
