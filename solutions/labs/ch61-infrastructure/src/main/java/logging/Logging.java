package logging;

import java.time.InstantSource;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Loggers, levels and appenders, safe for many threads at once.
 *
 * <p><b>Loggers.</b> {@link #logger} returns the logger with that name, the same object every time.
 * A name is a path of parts joined by dots, such as "app.db.pool"; "" is the root.
 *
 * <p><b>Levels.</b> A logger's level is the one set for its own name or, failing that, for the
 * nearest name above it: for "app.db.pool", "app.db", then "app", then the root "". The root's level
 * is INFO until set. A line is written if its level is at or above its logger's. {@link #setLevel}
 * takes effect at once, for every logger, those already made included, on every thread.
 *
 * <p><b>Lines.</b> A line is {@code <time> <LEVEL> [<thread>] <logger> - <message>}: the clock's
 * time as {@link java.time.Instant#toString}, the level followed by spaces to make 5 characters, the name
 * of the thread that logged, the logger's name, and the message with each "{}" replaced by the next
 * argument, as {@link String#valueOf}, the argument's text taken as it is (a "{}" or a "$" in an
 * argument is just text). Arguments left over are ignored, and a "{}" with no argument left stays as
 * it is. The time and the thread are those of the call to log.
 *
 * <p><b>Appenders.</b> Every line written goes to every appender added, in the order added. Lines
 * reach every appender in the same order, and one thread's lines in the order it logged them.
 * Logging never calls one appender from two threads at once, so an appender needn't be safe for
 * threads.
 *
 * <p><b>Asynchronous appenders.</b> {@link #async} wraps an appender: its {@code append} puts the
 * line in a queue that holds {@code capacity} lines and returns, and a thread of its own takes lines
 * from the queue and appends them to the target, in order. When the queue is full, {@code append}
 * waits for room; a caller interrupted while it waits still has its line queued, and returns with
 * its interrupt flag set. If the target throws, the line is lost, the failure is printed to
 * {@link System#err}, and the next lines go on. Its thread never keeps the JVM from exiting.
 *
 * <p><b>Closing.</b> {@link #close} writes every line logged before it to every appender, waiting
 * for asynchronous appenders to empty their queues, then closes every appender once (an
 * asynchronous one closes its target), and returns. Lines logged after close are dropped. Closing
 * twice does nothing. If the JVM shuts down first, logging closes itself (a shutdown hook), so a
 * program that ends without calling close loses no line; close removes that hook, so nothing keeps
 * a closed Logging alive.
 *
 * <p>A null clock, name, level, appender or message, or a capacity below 1, throws
 * {@link IllegalArgumentException}.
 */
public final class Logging implements AutoCloseable {
    // learner: begin (Step 3)
    private final InstantSource clock;
    private final Map<String, NamedLogger> loggers = new ConcurrentHashMap<>();
    private final Map<String, Level> levels = new ConcurrentHashMap<>();
    private final ReentrantLock writing = new ReentrantLock();
    private final List<Appender> appenders = new ArrayList<>();
    private boolean closed;
    private final Thread hook;
    // learner: end

    /** Logging whose lines take their time from {@code clock}. */
    public Logging(InstantSource clock) {
        // learner: Step 3
        if (clock == null) throw new IllegalArgumentException("no clock");
        this.clock = clock;
        levels.put("", Level.INFO);
        hook = new Thread(this::close, "logging-shutdown");
        Runtime.getRuntime().addShutdownHook(hook);
    }

    /** The logger named {@code name}, the same object every time. */
    public Logger logger(String name) {
        // learner: Step 3
        if (name == null) throw new IllegalArgumentException("no name");
        return loggers.computeIfAbsent(name, n -> new NamedLogger(n, this));
    }

    /** Sets the level for {@code name} and every name below it that has none of its own. */
    public void setLevel(String name, Level level) {
        // learner: Step 3
        if (name == null || level == null) throw new IllegalArgumentException("no name or level");
        levels.put(name, level);
    }

    /** Adds an appender: every line written from now on goes to it. */
    public void addAppender(Appender appender) {
        // learner: Step 3
        if (appender == null) throw new IllegalArgumentException("no appender");
        writing.lock();
        try {
            appenders.add(appender);
        } finally {
            writing.unlock();
        }
    }

    /** An appender that queues up to {@code capacity} lines and writes them to {@code target} on a thread of its own. */
    public static Appender async(Appender target, int capacity) {
        // learner: Step 3
        if (target == null) throw new IllegalArgumentException("no target");
        if (capacity < 1) throw new IllegalArgumentException("capacity is at least 1: " + capacity);
        return new AsyncAppender(target, capacity, false);
    }
    // learner: hidden (Step 4)

    /**
     * Like {@link #async}, but a full queue never makes DEBUG or INFO lines wait: they are dropped
     * at once, and counted. WARN and ERROR lines still wait for room. The first line queued after
     * some were dropped is preceded in the target by a WARN line "[async] dropped N lines" ("line"
     * for 1); lines dropped with none queued after them are reported the same way at close, before
     * the target closes.
     */
    public static Appender asyncDropping(Appender target, int capacity) {
        if (target == null) throw new IllegalArgumentException("no target");
        if (capacity < 1) throw new IllegalArgumentException("capacity is at least 1: " + capacity);
        return new AsyncAppender(target, capacity, true);
    }
    // learner: end

    /** Writes everything logged so far, closes every appender, and drops whatever is logged later. */
    @Override
    public void close() {
        // learner: Step 3
        writing.lock();
        try {
            if (closed) return;
            closed = true;
            for (Appender a : appenders) a.close();
        } finally {
            writing.unlock();
        }
        if (Thread.currentThread() != hook) {
            try {
                Runtime.getRuntime().removeShutdownHook(hook);
            } catch (IllegalStateException alreadyShuttingDown) {
                // The hook runs anyway, and finds logging closed.
            }
        }
    }
    // learner: begin (Step 3) add your own methods and classes as you need them.
    Level levelOf(String name) {
        String n = name;
        while (true) {
            Level l = levels.get(n);
            if (l != null) return l;
            int dot = n.lastIndexOf('.');
            n = dot < 0 ? "" : n.substring(0, dot);
        }
    }

    void write(Level level, String line) {
        writing.lock();
        try {
            if (closed) return;
            for (Appender a : appenders) a.append(level, line);
        } finally {
            writing.unlock();
        }
    }

    InstantSource clock() {
        return clock;
    }
    // learner: end
}
