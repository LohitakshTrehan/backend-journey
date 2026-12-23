// learner: new file (Step 3)
package logging;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;

/**
 * A queue and a writer thread. The writer stops at a sentinel, so close puts the sentinel behind
 * every line already queued, then waits for the writer to reach it.
 */
final class AsyncAppender implements Appender {
    private record Entry(Level level, String line) {
    }

    private static final Entry STOP = new Entry(null, null);
    private final Appender target;
    private final BlockingQueue<Entry> queue;
    private final Thread writer;

    AsyncAppender(Appender target, int capacity) {
        this.target = target;
        this.queue = new ArrayBlockingQueue<>(capacity);
        this.writer = new Thread(this::drain, "async-appender");
        writer.setDaemon(true);
        writer.start();
    }

    @Override
    public void append(Level level, String line) {
        put(new Entry(level, line));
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
            if (e == STOP) return;
            target.append(e.level(), e.line());
        }
    }

    @Override
    public void close() {
        put(STOP);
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
