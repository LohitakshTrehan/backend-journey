package scheduler;

/** A task the scheduler holds. */
public interface Task {
    /**
     * Stops the task: if it hasn't started, it never runs; if it's periodic, it never runs again; a
     * run in progress finishes. Returns false if the task was already done, true otherwise.
     */
    boolean cancel();

    /** True once the task will never run again: it ran (if one-shot), failed, or was cancelled. */
    boolean isDone();
}
