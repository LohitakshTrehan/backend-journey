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
 * builder turned on. Build one with {@link #builder()}. Not thread-safe: the rate limit and your
 * own decorators keep per-user state in plain maps, so use one notifier per thread, or guard it.
 */
public final class Notifier {

    private final Sender chain;

    private Notifier(Sender chain) {
        this.chain = chain;
    }

    public Result send(Message message) {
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
     * second token. Every option is optional except at least one channel. A notifier keeps its
     * parts as they were when it was built: using the builder again changes no notifier it built.
     */
    public static final class Builder {

        private final Map<String, Channel> channels = new LinkedHashMap<>();
        private final List<UnaryOperator<Sender>> wrappers = new ArrayList<>();
        private Function<Recipient, String> preference;
        private Clock clock = Clock.systemUTC();
        private Sleeper sleeper = Sleeper.REAL;
        // learner: begin (Step 3) add your own fields for the options here.
        private int attempts;
        private Duration firstDelay;
        private int limit;
        private Duration window;
        private LocalTime quietStart;
        private LocalTime quietEnd;
        // learner: end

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

        /**
         * Up to {@code attempts} sends in all; the waits start at {@code firstDelay} and double, and
         * no wait is longer than 2 seconds. Throws {@link IllegalArgumentException} for fewer than 1
         * attempt or a negative delay.
         */
        public Builder retry(int attempts, Duration firstDelay) {
            // learner: Step 3
            if (attempts < 1) {
                throw new IllegalArgumentException("attempts must be 1 or more");
            }
            if (firstDelay.isNegative()) {
                throw new IllegalArgumentException("the first delay can't be negative");
            }
            this.attempts = attempts;
            this.firstDelay = firstDelay;
            return this;
        }

        /**
         * A token bucket per user: it holds up to {@code limit} tokens and refills at {@code limit}
         * per {@code window}, evenly; a normal message takes one. Throws
         * {@link IllegalArgumentException} for a limit below 1, a window under a millisecond, or a
         * limit too large to count exactly over its window.
         */
        public Builder rateLimit(int limit, Duration window) {
            // learner: Step 3
            if (limit < 1) {
                throw new IllegalArgumentException("limit must be 1 or more");
            }
            if (window.toMillis() < 1) {
                throw new IllegalArgumentException("the window must be at least a millisecond");
            }
            try {
                Math.multiplyExact(window.toMillis(), limit);
            } catch (ArithmeticException e) {
                throw new IllegalArgumentException(limit + " per " + window + " is too many to count exactly");
            }
            this.limit = limit;
            this.window = window;
            return this;
        }

        /**
         * Holds normal messages from {@code start} to {@code end}, in each recipient's time zone.
         * On the night the clocks skip {@code end}, quiet hours end at the jump; on the night they
         * repeat it, the repeated time is quiet both times. Held messages say when to try again.
         */
        public Builder quietHours(LocalTime start, LocalTime end) {
            // learner: Step 3
            if (start.equals(Objects.requireNonNull(end))) {
                throw new IllegalArgumentException("quiet hours must start and end at different times");
            }
            this.quietStart = start;
            this.quietEnd = end;
            return this;
        }

        /** Wraps one more decorator around everything else, outermost. */
        public Builder wrap(UnaryOperator<Sender> decorator) {
            wrappers.add(decorator);
            return this;
        }

        /** Builds the notifier. Throws {@link IllegalStateException} when no channel was added. */
        public Notifier build() {
            // learner: Step 3
            if (channels.isEmpty()) {
                throw new IllegalStateException("no channels");
            }
            Map<String, Channel> byName = Map.copyOf(channels);
            String first = channels.keySet().iterator().next();
            Function<Recipient, String> choose = preference == null ? r -> first : preference;
            Sender sender = message -> {
                String name = choose.apply(message.to());
                Channel channel = byName.get(Objects.requireNonNullElse(name, ""));
                return channel == null ? new Result.Dropped("no channel named " + name) : channel.send(message);
            };
            if (attempts > 1) {
                sender = new Retrying(sender, attempts, firstDelay, sleeper);
            }
            if (limit > 0) {
                sender = new RateLimited(sender, limit, window, clock);
            }
            if (quietStart != null) {
                sender = new QuietHours(sender, quietStart, quietEnd, clock);
            }
            for (UnaryOperator<Sender> wrapper : wrappers) {
                sender = wrapper.apply(sender);
            }
            return new Notifier(sender);
        }
    }
}
