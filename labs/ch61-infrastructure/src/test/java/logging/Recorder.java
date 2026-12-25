package logging;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * A test appender. It records each line with its level and the thread that appended it, fails the
 * test's later checks if two threads ever append at once, and can hold its first append until the
 * test lets it go.
 */
class Recorder implements Appender {
    final List<String> lines = new ArrayList<>();
    final List<Level> levels = new ArrayList<>();
    final List<String> threads = new ArrayList<>();
    final AtomicInteger inside = new AtomicInteger();
    final AtomicInteger overlaps = new AtomicInteger();
    final AtomicInteger closes = new AtomicInteger();
    volatile int linesAtClose = -1;
    private final CountDownLatch holding;
    final CountDownLatch held = new CountDownLatch(1);
    private final long nanosPerLine;

    Recorder() {
        this(false, 0);
    }

    /** {@code hold}: the first append waits for {@link #release}; {@code nanosPerLine}: each append takes this long. */
    Recorder(boolean hold, long nanosPerLine) {
        this.holding = new CountDownLatch(hold ? 1 : 0);
        this.nanosPerLine = nanosPerLine;
    }

    @Override
    public void append(Level level, String line) {
        if (inside.incrementAndGet() != 1) overlaps.incrementAndGet();
        try {
            held.countDown();
            holding.await(30, TimeUnit.SECONDS);
            if (nanosPerLine > 0) {
                long until = System.nanoTime() + nanosPerLine;
                while (System.nanoTime() < until) Thread.onSpinWait();
            }
            synchronized (this) {
                lines.add(line);
                levels.add(level);
                threads.add(Thread.currentThread().getName());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            inside.decrementAndGet();
        }
    }

    @Override
    public void close() {
        synchronized (this) {
            linesAtClose = lines.size();
        }
        closes.incrementAndGet();
    }

    void release() {
        holding.countDown();
    }

    synchronized List<String> lines() {
        return List.copyOf(lines);
    }

    synchronized List<String> messages() {
        return lines.stream().map(l -> l.substring(l.indexOf(" - ") + 3)).toList();
    }
}
