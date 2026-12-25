package notifications;

import java.time.Instant;

/**
 * What happened to a message. A sealed interface: these four are the only results, so a
 * {@code switch} over a result is checked for completeness by the compiler.
 */
public sealed interface Result {

    /** Handed to the provider, which answered with its own id for the message. */
    record Sent(String channel, String providerId) implements Result {
    }

    /** Not sent yet, on purpose: send it again at {@code until}. */
    record Held(Instant until) implements Result {
    }

    /** Not sent, on purpose, and never will be, such as a user with no phone for an SMS. */
    record Dropped(String reason) implements Result {
    }

    /** The provider failed. A retryable failure may succeed if sent again. */
    record Failed(String reason, boolean retryable) implements Result {
    }
}
