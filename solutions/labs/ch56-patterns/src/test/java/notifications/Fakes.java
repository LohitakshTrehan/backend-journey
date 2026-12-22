package notifications;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/** Fakes the tests share: a scripted gateway, a clock you move, a sleeper that only records. */
public final class Fakes {

    private Fakes() {
    }

    /** One message as the provider received it. */
    public record Envelope(String to, String subject, String body) {
    }

    /** A provider whose next answers you script: "ok", "fail" (retryable) or "reject" (not). */
    public static final class FakeGateway implements Gateway {
        public final List<Envelope> sent = new ArrayList<>();
        public int calls;
        private final Deque<String> script = new ArrayDeque<>();
        private int ids;

        public FakeGateway then(String... outcomes) {
            script.addAll(List.of(outcomes));
            return this;
        }

        @Override
        public String deliver(String to, String subject, String body) throws GatewayException {
            calls++;
            String next = script.isEmpty() ? "ok" : script.poll();
            switch (next) {
                case "fail" -> throw new GatewayException("503 from provider", true);
                case "reject" -> throw new GatewayException("invalid address", false);
                default -> {
                    sent.add(new Envelope(to, subject, body));
                    return "gw-" + ++ids;
                }
            }
        }
    }

    /** A clock that stays where it's put. */
    public static final class MutableClock extends Clock {
        private Instant now;

        public MutableClock(Instant now) {
            this.now = now;
        }

        public void set(Instant now) {
            this.now = now;
        }

        public void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    /** Records each wait instead of waiting. */
    public static final class Waits implements Sleeper {
        public final List<Duration> waits = new ArrayList<>();

        @Override
        public void sleep(Duration duration) {
            waits.add(duration);
        }
    }

    public static final ZoneId NEW_YORK = ZoneId.of("America/New_York");

    public static Recipient ada() {
        return new Recipient("ada", "ada@example.com", "+15550100", "device-ada", NEW_YORK);
    }

    public static Recipient bob() {
        return new Recipient("bob", "bob@example.com", null, "device-bob", ZoneId.of("Asia/Kolkata"));
    }

    public static Message message(String id, Recipient to, Urgency urgency) {
        return new Message(id, to, "Title " + id, "Body " + id, urgency);
    }
}
