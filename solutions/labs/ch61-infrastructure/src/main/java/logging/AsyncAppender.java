// learner: new file (Step 3)
package logging;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A queue and a writer thread. The writer stops at an entry with no line, so close puts that entry
 * behind every line already queued, then waits for the writer to reach it. When dropping, each
 * entry carries the count of lines dropped since the entry before it, so the writer reports them
 * in their place.
 */
final class AsyncAppender implements Appender {
    private record Entry(Level level, String line, long droppedBefore) {
    }

    private final Appender target;
    private final BlockingQueue<Entry> queue;
    private final Thread writer;
    private final boolean dropping;
    private final AtomicLong dropped = new AtomicLong();

    AsyncAppender(Appender target, int capacity, boolean dropping) {
        this.target = target;
        this.dropping = dropping;
        this.queue = new ArrayBlockingQueue<>(capacity);
        this.writer = new Thread(this::drain, "async-appender");
        writer.setDaemon(true);
        writer.start();
    }

    @Override
    public void append(Level level, String line) {
        if (dropping && level.compareTo(Level.WARN) < 0) {
            long before = dropped.getAndSet(0);
            if (!queue.offer(new Entry(level, line, before))) dropped.addAndGet(before + 1);
            return;
        }
        put(new Entry(level, line, dropped.getAndSet(0)));
    }

    private void put(Entry e) {
        boolean interrupted = false;
        while (true) {
            try {
                queue.put(e);
                break;
            } catch (InterruptedException ex) {
                interrupted = true; // a line is never lost to an interrupt; the flag is kept for the caller
            }
        }
        if (interrupted) Thread.currentThread().interrupt();
    }

    private void drain() {
        while (true) {
            Entry e;
            try {
                e = queue.take();
            } catch (InterruptedException ex) {
                continue;
            }
            if (e.droppedBefore() > 0) {
                long n = e.droppedBefore();
                write(Level.WARN, "[async] dropped " + n + (n == 1 ? " line" : " lines"));
            }
            if (e.line() == null) return; // the stop entry: everything before it is written
            write(e.level(), e.line());
        }
    }

    /** One line to the target: a target that throws loses that line, never the writer. */
    private void write(Level level, String line) {
        try {
            target.append(level, line);
        } catch (RuntimeException | Error failure) {
            System.err.println("async appender: the target failed on a line, which is lost: " + failure);
        }
    }

    @Override
    public void close() {
        put(new Entry(null, null, dropped.getAndSet(0)));
        boolean interrupted = false;
        while (writer.isAlive()) {
            try {
                writer.join();
            } catch (InterruptedException ex) {
                interrupted = true;
            }
        }
        target.close();
        if (interrupted) Thread.currentThread().interrupt();
    }
}
