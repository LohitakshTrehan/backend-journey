package scheduler;

import java.time.Duration;
import java.util.PriorityQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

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
 * <p><b>Failures.</b> A run that throws never stops a worker. A periodic task whose run throws is
 * done, and never runs again.
 *
 * <p><b>Cancelling.</b> {@link Task#cancel} stops a task. One that hasn't started leaves the queue at
 * once: {@link #pending} counts the tasks waiting to run, not runs in progress.
 *
 * <p><b>Shutting down.</b> After {@link #shutdown}, scheduling throws
 * {@link RejectedExecutionException}; one-shot tasks already scheduled still run when due, and
 * periodic tasks are cancelled. Once no task is left, the workers end. {@link #shutdownNow} also
 * cancels every task waiting, interrupts runs in progress, and returns how many tasks it cancelled.
 * {@link #awaitTermination} waits until every worker has ended, and returns whether they had.
 *
 * <p>A thread count below 1, a null action or duration, a negative delay, or a period or delay of
 * zero or less for a periodic task throws {@link IllegalArgumentException}.
 */
public final class Scheduler {
    // learner: begin (Step 7)
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition changed = lock.newCondition();
    private final Condition ended = lock.newCondition();
    private final PriorityQueue<Job> queue = new PriorityQueue<>();
    private final Thread[] workers;
    private long sequence;
    private int alive;
    private boolean shutdown;
    // learner: end

    /** A scheduler with {@code threads} worker threads, started at once. */
    public Scheduler(int threads) {
        // learner: Step 7
        if (threads < 1) throw new IllegalArgumentException("threads: " + threads);
        workers = new Thread[threads];
        alive = threads;
        for (int i = 0; i < threads; i++) {
            workers[i] = new Thread(this::work, "scheduler-" + (i + 1));
            workers[i].setDaemon(true);
            workers[i].start();
        }
    }

    /** Runs {@code action} once, {@code delay} from now. */
    public Task schedule(Runnable action, Duration delay) {
        // learner: Step 7
        return add(action, nanos(delay, true), 0);
    }

    /** Runs {@code action} at {@code initialDelay}, then every {@code period} after that. */
    public Task scheduleAtFixedRate(Runnable action, Duration initialDelay, Duration period) {
        // learner: Step 7
        return add(action, nanos(initialDelay, true), nanos(period, false));
    }

    /** Runs {@code action} at {@code initialDelay}, then {@code delay} after each run ends. */
    public Task scheduleWithFixedDelay(Runnable action, Duration initialDelay, Duration delay) {
        // learner: Step 7
        return add(action, nanos(initialDelay, true), -nanos(delay, false));
    }

    /** How many tasks are waiting to run. */
    public int pending() {
        // learner: Step 7
        lock.lock();
        try {
            return queue.size();
        } finally {
            lock.unlock();
        }
    }

    /** Refuses new tasks, cancels periodic ones, and lets one-shot tasks already scheduled run. */
    public void shutdown() {
        // learner: Step 7
        lock.lock();
        try {
            shutdown = true;
            queue.removeIf(job -> {
                if (job.period == 0) return false;
                job.state = Job.CANCELLED;
                return true;
            });
            changed.signalAll();
        } finally {
            lock.unlock();
        }
    }

    /** Refuses new tasks, cancels every waiting task, interrupts runs in progress; returns how many it cancelled. */
    public int shutdownNow() {
        // learner: Step 7
        lock.lock();
        try {
            shutdown = true;
            int n = queue.size();
            for (Job job : queue) job.state = Job.CANCELLED;
            queue.clear();
            for (Thread w : workers) w.interrupt();
            changed.signalAll();
            return n;
        } finally {
            lock.unlock();
        }
    }

    /** Waits up to {@code timeout} for every worker to end; true if they had. */
    public boolean awaitTermination(Duration timeout) throws InterruptedException {
        // learner: Step 7
        long left = nanos(timeout, true);
        lock.lock();
        try {
            while (alive > 0) {
                if (left <= 0) return false;
                left = ended.awaitNanos(left);
            }
            return true;
        } finally {
            lock.unlock();
        }
    }
    // learner: begin (Step 7) add your own methods and classes as you need them.

    private static long nanos(Duration d, boolean zeroOk) {
        if (d == null) throw new IllegalArgumentException("no duration");
        if (d.isNegative() || (!zeroOk && d.isZero())) throw new IllegalArgumentException("duration: " + d);
        return d.toNanos();
    }

    private Task add(Runnable action, long delay, long period) {
        if (action == null) throw new IllegalArgumentException("no action");
        lock.lock();
        try {
            if (shutdown) throw new RejectedExecutionException("the scheduler is shut down");
            Job job = new Job(this, action, System.nanoTime() + delay, period, sequence++);
            enqueue(job);
            return job;
        } finally {
            lock.unlock();
        }
    }

    private void enqueue(Job job) {
        queue.add(job);
        if (queue.peek() == job) changed.signalAll(); // a new earliest task: wake a worker waiting for a later one
    }

    boolean cancel(Job job) {
        lock.lock();
        try {
            if (job.state == Job.DONE || job.state == Job.CANCELLED) return false;
            if (job.state == Job.WAITING) queue.remove(job);
            job.state = Job.CANCELLED;
            return true;
        } finally {
            lock.unlock();
        }
    }

    boolean isDone(Job job) {
        lock.lock();
        try {
            return job.state == Job.DONE || job.state == Job.CANCELLED;
        } finally {
            lock.unlock();
        }
    }

    private void work() {
        lock.lock();
        try {
            while (true) {
                Job job = queue.peek();
                if (job == null) {
                    if (shutdown) break;
                    awaitQuietly(0);
                    continue;
                }
                long wait = job.due - System.nanoTime();
                if (wait > 0) {
                    awaitQuietly(wait);
                    continue;
                }
                queue.poll();
                job.state = Job.RUNNING;
                boolean failed = false;
                lock.unlock();
                try {
                    job.action.run();
                } catch (RuntimeException | Error e) {
                    failed = true;
                } finally {
                    Thread.interrupted(); // a run's interrupt is the run's; the worker carries on
                    lock.lock();
                }
                finished(job, failed);
            }
        } finally {
            alive--;
            ended.signalAll();
            lock.unlock();
        }
    }

    private void finished(Job job, boolean failed) {
        if (job.state == Job.CANCELLED) return;
        if (failed || job.period == 0 || shutdown) {
            job.state = failed || job.period == 0 ? Job.DONE : Job.CANCELLED;
            return;
        }
        job.due = job.period > 0 ? job.due + job.period : System.nanoTime() - job.period;
        job.state = Job.WAITING;
        enqueue(job);
    }

    private void awaitQuietly(long nanos) {
        try {
            if (nanos == 0) changed.await();
            else changed.awaitNanos(nanos);
        } catch (InterruptedException e) {
            // shutdownNow interrupts to wake us; the loop sees shutdown. A stray interrupt is ignored.
        }
    }
    // learner: end
}
