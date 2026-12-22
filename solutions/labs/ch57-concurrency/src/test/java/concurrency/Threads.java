package concurrency;

import java.lang.management.ManagementFactory;
import java.lang.management.ThreadInfo;
import java.lang.management.ThreadMXBean;
import java.util.ArrayList;
import java.util.List;

/** Helpers the concurrency tests share. */
final class Threads {

    private Threads() {
    }

    /** Starts a daemon thread, so a thread stuck by a bug can't keep the test run alive. */
    static Thread start(String name, Runnable body) {
        Thread thread = new Thread(body, name);
        thread.setDaemon(true);
        thread.start();
        return thread;
    }

    /** Waits up to 5 seconds for the thread to block in a wait; fails if it doesn't. */
    static void awaitWaiting(Thread thread) throws InterruptedException {
        long deadline = System.nanoTime() + 5_000_000_000L;
        while (System.nanoTime() < deadline) {
            Thread.State state = thread.getState();
            if (state == Thread.State.WAITING || state == Thread.State.TIMED_WAITING) {
                return;
            }
            Thread.sleep(1);
        }
        throw new AssertionError(thread.getName() + " never waited; it is " + thread.getState());
    }

    /** The threads deadlocked right now, each with what it waits for and who holds it; empty if none. */
    static List<String> deadlocks() {
        ThreadMXBean threads = ManagementFactory.getThreadMXBean();
        long[] ids = threads.findDeadlockedThreads();
        List<String> found = new ArrayList<>();
        if (ids == null) {
            return found;
        }
        for (ThreadInfo info : threads.getThreadInfo(ids)) {
            found.add(info.getThreadName() + " waits for " + info.getLockName() + " held by " + info.getLockOwnerName());
        }
        return found;
    }
}
