package logging;

/** What code logs through, one per name: {@code logging.logger("app.db").info("user {} signed in", id)}. */
public interface Logger {
    /** The name this logger was asked for, such as "app.db". */
    String name();

    /** Whether a line at {@code level} would be written now. */
    boolean isEnabled(Level level);

    /** Writes {@code message} at {@code level}, with each "{}" replaced by the next argument. */
    void log(Level level, String message, Object... args);

    default void debug(String message, Object... args) {
        log(Level.DEBUG, message, args);
    }

    default void info(String message, Object... args) {
        log(Level.INFO, message, args);
    }

    default void warn(String message, Object... args) {
        log(Level.WARN, message, args);
    }

    default void error(String message, Object... args) {
        log(Level.ERROR, message, args);
    }
}
