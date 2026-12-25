package notifications;

/**
 * Anything that takes a message and says what happened to it: a channel, or a decorator that
 * wraps another sender and adds one behavior, such as retries.
 */
@FunctionalInterface
public interface Sender {

    Result send(Message message);
}
