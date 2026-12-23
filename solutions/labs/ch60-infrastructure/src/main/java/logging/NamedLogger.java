// learner: new file (Step 3)
package logging;

/** A logger: finds its level through Logging on every call, so a new level reaches it at once. */
final class NamedLogger implements Logger {
    private final String name;
    private final Logging logging;

    NamedLogger(String name, Logging logging) {
        this.name = name;
        this.logging = logging;
    }

    @Override
    public String name() {
        return name;
    }

    @Override
    public boolean isEnabled(Level level) {
        if (level == null) throw new IllegalArgumentException("no level");
        return level.compareTo(logging.levelOf(name)) >= 0;
    }

    @Override
    public void log(Level level, String message, Object... args) {
        if (message == null) throw new IllegalArgumentException("no message");
        if (!isEnabled(level)) return;
        String line = logging.clock().instant() + " " + String.format("%-5s", level) + " ["
                + Thread.currentThread().getName() + "] " + name + " - " + fill(message, args);
        logging.write(level, line);
    }

    static String fill(String message, Object[] args) {
        StringBuilder out = new StringBuilder();
        int from = 0;
        int next = 0;
        while (true) {
            int at = message.indexOf("{}", from);
            if (at < 0 || args == null || next >= args.length) break;
            out.append(message, from, at).append(String.valueOf(args[next++]));
            from = at + 2;
        }
        return out.append(message, from, message.length()).toString();
    }
}
