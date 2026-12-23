package logging;

/** Where finished lines go: a file, the console, a test's list. */
public interface Appender {
    /** Writes one finished line, logged at {@code level}. */
    void append(Level level, String line);

    /** Called once, when logging closes: write anything buffered and let go of resources. */
    default void close() {
    }
}
