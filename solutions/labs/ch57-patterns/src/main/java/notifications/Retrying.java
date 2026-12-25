// learner: new file (Step 3)
package notifications;

import java.time.Duration;

/**
 * Decorator: sends again after a retryable failure, waiting longer each time. Any other result
 * returns at once.
 */
final class Retrying implements Sender {

    static final Duration CAP = Duration.ofSeconds(2);

    private final Sender inner;
    private final int attempts;
    private final Duration firstDelay;
    private final Sleeper sleeper;

    Retrying(Sender inner, int attempts, Duration firstDelay, Sleeper sleeper) {
        this.inner = inner;
        this.attempts = attempts;
        this.firstDelay = firstDelay;
        this.sleeper = sleeper;
    }

    @Override
    public Result send(Message message) {
        Result result = inner.send(message);
        Duration delay = firstDelay.compareTo(CAP) > 0 ? CAP : firstDelay;
        for (int attempt = 2; attempt <= attempts; attempt++) {
            if (!(result instanceof Result.Failed failed) || !failed.retryable()) {
                return result;
            }
            try {
                sleeper.sleep(delay);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return result;
            }
            delay = delay.multipliedBy(2).compareTo(CAP) > 0 ? CAP : delay.multipliedBy(2);
            result = inner.send(message);
        }
        return result;
    }
}
