package logging;

import java.time.Instant;

/**
 * The program LoggingTest starts in a JVM of its own: it logs 300 lines through an asynchronous
 * appender to a slow appender that prints them, and returns from main without closing anything.
 */
public final class ExitMain {
    public static void main(String[] args) {
        Logging logging = new Logging(() -> Instant.parse("2027-08-02T09:00:00Z"));
        logging.addAppender(Logging.async(new Appender() {
            @Override
            public void append(Level level, String line) {
                long until = System.nanoTime() + 2_000_000;
                while (System.nanoTime() < until) Thread.onSpinWait();
                System.out.println(line.substring(line.indexOf(" - ") + 3));
            }
        }, 1000));
        Logger log = logging.logger("exit");
        for (int i = 0; i < 300; i++) log.info("line {}", i);
        System.out.println("main returned");
    }
}
