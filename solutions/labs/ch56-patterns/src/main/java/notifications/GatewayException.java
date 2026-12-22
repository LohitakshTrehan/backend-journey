package notifications;

/**
 * A provider's error. A checked exception: whoever calls a gateway must handle it or declare it.
 * {@code retryable} says whether trying again may help (a timeout, a 503) or not (a bad number).
 */
public class GatewayException extends Exception {

    private final boolean retryable;

    public GatewayException(String message, boolean retryable) {
        super(message);
        this.retryable = retryable;
    }

    public boolean retryable() {
        return retryable;
    }
}
