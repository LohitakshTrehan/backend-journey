package notifications;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.function.UnaryOperator;

/**
 * Sends a message through the channel the recipient prefers, wrapped in the behaviors the
 * builder turned on. Build one with {@link #builder()}.
 */
public final class Notifier {

    private final Sender chain;

    private Notifier(Sender chain) {
        this.chain = chain;
    }

    public Result notify(Message message) {
        return chain.send(message);
    }

    public static Builder builder() {
        return new Builder();
    }

    /**
     * Builder: collects the parts, checks them, and wraps the decorators in the one order that
     * is right, so no caller can get it wrong. From the outside in: each {@link #wrap} (the last
     * one added outermost), quiet hours, the rate limit, retries, then the channel the
     * recipient's preference names. So a held message takes no token, and a retry takes no
     * second token. Every option is optional except at least one channel.
     */
    public static final class Builder {

        private final Map<String, Channel> channels = new LinkedHashMap<>();
        private final List<UnaryOperator<Sender>> wrappers = new ArrayList<>();
        private Function<Recipient, String> preference;
        private Clock clock = Clock.systemUTC();
        private Sleeper sleeper = Sleeper.REAL;
        // Step 3: add your own fields for the options here.

        private Builder() {
        }

        /** Adds a channel under its own name. A second channel with the same name is refused. */
        public Builder channel(Channel channel) {
            if (channels.putIfAbsent(channel.name(), channel) != null) {
                throw new IllegalArgumentException("two channels named " + channel.name());
            }
            return this;
        }

        /** Which channel to use for a recipient. Without one, every message uses the first channel added. */
        public Builder preference(Function<Recipient, String> preference) {
            this.preference = preference;
            return this;
        }

        public Builder clock(Clock clock) {
            this.clock = clock;
            return this;
        }

        public Builder sleeper(Sleeper sleeper) {
            this.sleeper = sleeper;
            return this;
        }

        /** Up to {@code attempts} sends in all; the waits start at {@code firstDelay} and double, up to 2 seconds. */
        public Builder retry(int attempts, Duration firstDelay) {
            throw new UnsupportedOperationException("retry: not written yet (Step 3)");
        }

        /** At most {@code limit} normal messages per user per {@code window}, refilled evenly. */
        public Builder rateLimit(int limit, Duration window) {
            throw new UnsupportedOperationException("rateLimit: not written yet (Step 3)");
        }

        /** Holds normal messages from {@code start} to {@code end}, in each recipient's time zone. */
        public Builder quietHours(LocalTime start, LocalTime end) {
            throw new UnsupportedOperationException("quietHours: not written yet (Step 3)");
        }

        /** Wraps one more decorator around everything else, outermost. */
        public Builder wrap(UnaryOperator<Sender> decorator) {
            wrappers.add(decorator);
            return this;
        }

        /** Builds the notifier. Throws {@link IllegalStateException} when no channel was added. */
        public Notifier build() {
            throw new UnsupportedOperationException("build: not written yet (Step 3)");
        }
    }
}
