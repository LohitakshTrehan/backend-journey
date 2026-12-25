package scheduler;

import java.time.Duration;
import java.util.concurrent.RejectedExecutionException;

/**
 * Runs tasks after a delay, or again and again, on worker threads of its own, as Java's
 * ScheduledThreadPoolExecutor does. Safe for many threads at once.
 *
 * <p><b>Time.</b> Delays are measured with {@link System#nanoTime}, from the call that schedules the
 * task. A task never starts before it's due, and starts as soon as a worker is free after that. Of
 * tasks due at the same moment, the one scheduled first starts first.
 *
 * <p><b>Kinds.</b> {@link #schedule} runs a task once. {@link #scheduleAtFixedRate} runs it again
 * and again: run k, counting from 0, is due {@code initialDelay + k * period} after the call. Runs of
 * one task never overlap: a run that ends after the next one is due makes the next start at once.
 * {@link #scheduleWithFixedDelay} runs it first after {@code initialDelay}, then each time
 * {@code delay} after the previous run ends.
 *
 * <p><b>Failures.</b> A run that throws, an {@link Error} included, never stops a worker, and an
 * interrupt a run leaves on its thread is cleared before the next. A periodic task whose run throws
 * is done, and never runs again.
 *
 * <p><b>Canceling.</b> {@link Task#cancel} stops a task. One that hasn't started leaves the queue at
 * once: {@link #pending} counts the tasks waiting to run, not runs in progress.
 *
 * <p><b>Shutting down.</b> After {@link #shutdown}, scheduling throws
 * {@link RejectedExecutionException}; one-shot tasks already scheduled still run when due, and
 * periodic tasks are canceled (a run in progress is the last). Once no task is left, the workers
 * end, idle ones included. {@link #shutdownNow} also
 * cancels every task waiting, interrupts runs in progress, and returns how many waiting tasks it
 * canceled.
 * {@link #awaitTermination} waits until every worker has ended, and returns whether they had.
 *
 * <p>A thread count below 1, a null action or duration, a negative delay, or a period or delay of
 * zero or less for a periodic task throws {@link IllegalArgumentException}.
 */
public final class Scheduler {
    // Step 7: add your own fields here.

    /** A scheduler with {@code threads} worker threads, started at once. */
    public Scheduler(int threads) {
        throw new UnsupportedOperationException("Scheduler: not written yet (Step 7)");
    }

    /** Runs {@code action} once, {@code delay} from now. */
    public Task schedule(Runnable action, Duration delay) {
        throw new UnsupportedOperationException("schedule: not written yet (Step 7)");
    }

    /** Runs {@code action} at {@code initialDelay}, then every {@code period} after that. */
    public Task scheduleAtFixedRate(Runnable action, Duration initialDelay, Duration period) {
        throw new UnsupportedOperationException("scheduleAtFixedRate: not written yet (Step 7)");
    }

    /** Runs {@code action} at {@code initialDelay}, then {@code delay} after each run ends. */
    public Task scheduleWithFixedDelay(Runnable action, Duration initialDelay, Duration delay) {
        throw new UnsupportedOperationException("scheduleWithFixedDelay: not written yet (Step 7)");
    }

    /** How many tasks are waiting to run. */
    public int pending() {
        throw new UnsupportedOperationException("pending: not written yet (Step 7)");
    }

    /** Refuses new tasks, cancels periodic ones, and lets one-shot tasks already scheduled run. */
    public void shutdown() {
        throw new UnsupportedOperationException("shutdown: not written yet (Step 7)");
    }

    /** Refuses new tasks, cancels every waiting task, interrupts runs in progress; returns how many it canceled. */
    public int shutdownNow() {
        throw new UnsupportedOperationException("shutdownNow: not written yet (Step 7)");
    }

    /** Waits up to {@code timeout} for every worker to end; true if they had. */
    public boolean awaitTermination(Duration timeout) throws InterruptedException {
        throw new UnsupportedOperationException("awaitTermination: not written yet (Step 7)");
    }
    // Step 7: add your own methods and classes as you need them.
}
