// learner: new file (Step 7)
package scheduler;

/**
 * A task in the queue, ordered by when it's due, then by when it was scheduled. Its fields change
 * only under the scheduler's lock. {@code period}: 0 for one-shot, above 0 for a fixed rate, below 0
 * for a fixed delay.
 */
final class Job implements Task, Comparable<Job> {
    static final int WAITING = 0, RUNNING = 1, DONE = 2, CANCELLED = 3;
    private final Scheduler scheduler;
    final Runnable action;
    final long period;
    final long seq;
    long due;
    int state = WAITING;

    Job(Scheduler scheduler, Runnable action, long due, long period, long seq) {
        this.scheduler = scheduler;
        this.action = action;
        this.due = due;
        this.period = period;
        this.seq = seq;
    }

    @Override
    public int compareTo(Job o) {
        long d = due - o.due; // nanoTime values compare by difference, which survives overflow
        if (d != 0) return d < 0 ? -1 : 1;
        return Long.compare(seq, o.seq);
    }

    @Override
    public boolean cancel() {
        return scheduler.cancel(this);
    }

    @Override
    public boolean isDone() {
        return scheduler.isDone(this);
    }
}
