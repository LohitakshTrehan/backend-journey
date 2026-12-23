package logging;

import java.time.InstantSource;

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
    // Step 3: add your own fields here.

    /** Logging whose lines take their time from {@code clock}. */
    public Logging(InstantSource clock) {
        throw new UnsupportedOperationException("Logging: not written yet (Step 3)");
    }

    /** The logger named {@code name}, the same object every time. */
    public Logger logger(String name) {
        throw new UnsupportedOperationException("logger: not written yet (Step 3)");
    }

    /** Sets the level for {@code name} and every name below it that has none of its own. */
    public void setLevel(String name, Level level) {
        throw new UnsupportedOperationException("setLevel: not written yet (Step 3)");
    }

    /** Adds an appender: every line written from now on goes to it. */
    public void addAppender(Appender appender) {
        throw new UnsupportedOperationException("addAppender: not written yet (Step 3)");
    }

    /** An appender that queues up to {@code capacity} lines and writes them to {@code target} on a thread of its own. */
    public static Appender async(Appender target, int capacity) {
        throw new UnsupportedOperationException("async: not written yet (Step 3)");
    }

    /** Writes everything logged so far, closes every appender, and drops whatever is logged later. */
    @Override
    public void close() {
        throw new UnsupportedOperationException("close: not written yet (Step 3)");
    }
    // Step 3: add your own methods and classes as you need them.
}
