package scheduler;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.PriorityQueue;
import java.util.Set;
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
    // learner: begin (Step 7)
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition changed = lock.newCondition();
    private final Condition ended = lock.newCondition();
    private final PriorityQueue<Job> queue = new PriorityQueue<>();
    private final Set<Job> blocked = new HashSet<>();
    private final List<Job> running = new ArrayList<>();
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

    // learner: hidden (Step 8)

    /**
     * Runs {@code action} once, as soon as every one of {@code prerequisites} has run without
     * throwing; at once if they all have. Tasks that one prerequisite's end releases are due at
     * the same moment, so they start in the order they were scheduled. If a prerequisite fails or
     * is canceled, this task is canceled, and so are the tasks that wait for it, down the chain.
     * {@link #pending} counts it while it waits. The prerequisites are one-shot tasks of this scheduler; none, a null, a
     * periodic task or another scheduler's task throws {@link IllegalArgumentException}.
     */
    public Task scheduleAfter(Runnable action, Task... prerequisites) {
        if (action == null) throw new IllegalArgumentException("no action");
        if (prerequisites == null || prerequisites.length == 0) throw new IllegalArgumentException("no prerequisites");
        for (Task t : prerequisites) {
            if (!(t instanceof Job j) || j.scheduler != this || j.period != 0) {
                throw new IllegalArgumentException("not a one-shot task of this scheduler: " + t);
            }
        }
        lock.lock();
        try {
            if (shutdown) throw new RejectedExecutionException("the scheduler is shut down");
            Job job = new Job(this, action, 0, 0, sequence++);
            for (Task t : prerequisites) {
                Job p = (Job) t;
                if (p.state == Job.DONE) continue;
                if (p.state == Job.FAILED || p.state == Job.CANCELLED) {
                    job.state = Job.CANCELLED;
                    return job;
                }
                p.dependents.add(job);
                job.waitingFor++;
            }
            if (job.waitingFor == 0) {
                release(job, System.nanoTime());
            } else {
                job.state = Job.BLOCKED;
                blocked.add(job);
            }
            return job;
        } finally {
            lock.unlock();
        }
    }
    // learner: end

    /** How many tasks are waiting to run. */
    public int pending() {
        // learner: Step 7
        lock.lock();
        try {
            return queue.size() + blocked.size();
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
            cancelPeriodicRuns();
            changed.signalAll();
        } finally {
            lock.unlock();
        }
    }

    /** Refuses new tasks, cancels every waiting task, interrupts runs in progress; returns how many it canceled. */
    public int shutdownNow() {
        // learner: Step 7
        lock.lock();
        try {
            shutdown = true;
            int n = queue.size() + blocked.size();
            for (Job job : queue) job.state = Job.CANCELLED;
            for (Job job : blocked) job.state = Job.CANCELLED;
            queue.clear();
            blocked.clear();
            cancelPeriodicRuns();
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
            if (job.state == Job.DONE || job.state == Job.CANCELLED || job.state == Job.FAILED) return false;
            if (job.state == Job.WAITING) queue.remove(job);
            if (job.state == Job.BLOCKED) blocked.remove(job);
            job.state = Job.CANCELLED;
            cancelDependents(job);
            return true;
        } finally {
            lock.unlock();
        }
    }

    boolean isDone(Job job) {
        lock.lock();
        try {
            return job.state == Job.DONE || job.state == Job.CANCELLED || job.state == Job.FAILED;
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
                running.add(job);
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
        running.remove(job);
        if (job.state == Job.CANCELLED) return;
        if (failed) {
            job.state = Job.FAILED;
            cancelDependents(job);
            return;
        }
        if (job.period == 0) {
            job.state = Job.DONE;
            long now = System.nanoTime();
            for (Job d : job.dependents) {
                if (d.state == Job.BLOCKED && --d.waitingFor == 0) release(d, now);
            }
            return;
        }
        if (shutdown) {
            job.state = Job.CANCELLED;
            return;
        }
        job.due = job.period > 0 ? job.due + job.period : System.nanoTime() - job.period;
        job.state = Job.WAITING;
        enqueue(job);
    }

    /** At shutdown, a periodic task's run in progress is its last: the task is done, and can't be canceled. */
    private void cancelPeriodicRuns() {
        for (Job job : running) {
            if (job.period != 0) job.state = Job.CANCELLED;
        }
    }

    private void release(Job job, long now) {
        blocked.remove(job);
        job.due = now;
        job.state = Job.WAITING;
        enqueue(job);
    }

    private void cancelDependents(Job job) {
        for (Job d : job.dependents) {
            if (d.state == Job.BLOCKED) {
                blocked.remove(d);
                d.state = Job.CANCELLED;
                cancelDependents(d);
            }
        }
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
