package notifications;

import java.time.Duration;

/** How a retry waits. Production sleeps; tests record the waits and return at once. */
@FunctionalInterface
public interface Sleeper {

    void sleep(Duration duration) throws InterruptedException;

    Sleeper REAL = duration -> Thread.sleep(duration.toMillis());
}
