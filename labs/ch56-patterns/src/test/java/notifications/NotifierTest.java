package notifications;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import notifications.Fakes.FakeGateway;
import notifications.Fakes.MutableClock;
import notifications.Fakes.Waits;

/** Step 4: the builder puts the parts together in the right order, and the rules send on events. */
class NotifierTest {

    private final FakeGateway email = new FakeGateway();
    private final FakeGateway sms = new FakeGateway();
    private final Waits waits = new Waits();
    private final MutableClock clock = new MutableClock(Instant.parse("2027-01-12T04:00:00Z"));

    @Test
    void theBuilderRefusesWhatCantWork() {
        IllegalStateException none = assertThrows(IllegalStateException.class, () -> Notifier.builder().build());
        assertEquals("no channels", none.getMessage());
        assertThrows(IllegalArgumentException.class, () -> Notifier.builder().retry(0, Duration.ofMillis(100)));
        assertThrows(IllegalArgumentException.class, () -> Notifier.builder().rateLimit(0, Duration.ofHours(1)));
        assertThrows(IllegalArgumentException.class,
            () -> Notifier.builder().quietHours(LocalTime.of(22, 0), LocalTime.of(22, 0)));
        assertThrows(IllegalArgumentException.class,
            () -> Notifier.builder().channel(Channels.email(email)).channel(Channels.email(sms)));
    }

    @Test
    void eachMessageGoesThroughItsRecipientsChannel() {
        Notifier notifier = Notifier.builder().channel(Channels.email(email)).channel(Channels.sms(sms))
            .preference(r -> r.phone() != null ? "sms" : r.userId().equals("dan") ? "pigeon" : "email").build();
        assertEquals("sms", ((Result.Sent) notifier.notify(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL))).channel());
        assertEquals("email", ((Result.Sent) notifier.notify(Fakes.message("m2", Fakes.bob(), Urgency.NORMAL))).channel());
        Recipient dan = new Recipient("dan", "dan@example.com", null, null, Fakes.NEW_YORK);
        assertEquals(new Result.Dropped("no channel named pigeon"), notifier.notify(Fakes.message("m3", dan, Urgency.NORMAL)));
        Notifier firstOnly = Notifier.builder().channel(Channels.sms(sms)).channel(Channels.email(email)).build();
        assertEquals("sms", ((Result.Sent) firstOnly.notify(Fakes.message("m4", Fakes.ada(), Urgency.NORMAL))).channel());
    }

    @Test
    void aHeldMessageTakesNoRateLimitToken() {
        Notifier notifier = Notifier.builder().channel(Channels.email(email)).clock(clock)
            .rateLimit(1, Duration.ofDays(1)).quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)).build();
        assertEquals(Result.Held.class, notifier.notify(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)).getClass());
        assertEquals(Result.Held.class, notifier.notify(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(Instant.parse("2027-01-12T13:00:00Z"));
        assertEquals(Result.Sent.class, notifier.notify(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)).getClass());
        assertEquals(new Result.Dropped("rate limited"), notifier.notify(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
    }

    @Test
    void aRetryTakesNoSecondToken() {
        email.then("fail");
        Notifier notifier = Notifier.builder().channel(Channels.email(email)).clock(clock).sleeper(waits)
            .rateLimit(1, Duration.ofDays(1)).retry(3, Duration.ofMillis(100)).build();
        assertEquals(new Result.Sent("email", "gw-1"), notifier.notify(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(2, email.calls);
        assertEquals(new Result.Dropped("rate limited"), notifier.notify(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
    }

    @Test
    void wrapsGoOutsideEverythingElseTheLastOutermost() {
        List<String> seen = new ArrayList<>();
        Notifier notifier = Notifier.builder().channel(Channels.email(email)).clock(clock)
            .quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0))
            .wrap(inner -> message -> {
                seen.add("first in");
                Result result = inner.send(message);
                seen.add("first saw " + result.getClass().getSimpleName());
                return result;
            })
            .wrap(inner -> message -> {
                seen.add("second in");
                return inner.send(message);
            }).build();
        assertEquals(Result.Held.class, notifier.notify(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)).getClass());
        assertEquals(List.of("second in", "first in", "first saw Held"), seen);
    }

    @Test
    void eventsBecomeMessages() {
        Recipient cy = new Recipient("cy", "cy@example.com", null, null, Fakes.NEW_YORK);
        Map<String, Recipient> users = Map.of("ada", Fakes.ada(), "bob", Fakes.bob(), "cy", cy);
        Notifier notifier = Notifier.builder().channel(Channels.email(email)).clock(clock)
            .quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)).build();
        List<RuntimeException> errors = new ArrayList<>();
        EventBus bus = new EventBus(errors::add);
        NotificationRules.attach(bus, notifier, id -> Optional.ofNullable(users.get(id)));

        bus.publish(new Event.CommentAdded("e1", "Trip plan", "ada", List.of("ada", "bob", "bob", "zed")));
        assertEquals(List.of(new Fakes.Envelope("bob@example.com", "New comment on Trip plan", "ada left a comment.")),
            email.sent);
        bus.publish(new Event.PasswordChanged("e2", "cy"));
        assertEquals(new Fakes.Envelope("cy@example.com", "Your password was changed",
            "If this wasn't you, reset your password now."), email.sent.get(1));
        bus.publish(new Event.PaymentFailed("e3", "cy", 1205));
        assertEquals(2, email.sent.size(), "a normal message to New York at 23:00 is held");
        assertEquals(List.of(new Message("e3:cy", cy, "A payment failed", "Your payment of $12.05 didn't go through.",
            Urgency.NORMAL)), NotificationRules.messagesFor(new Event.PaymentFailed("e3", "cy", 1205),
            id -> Optional.ofNullable(users.get(id))));
        assertEquals(List.of(new Message("e1:bob", Fakes.bob(), "New comment on Trip plan", "ada left a comment.",
            Urgency.NORMAL)), NotificationRules.messagesFor(new Event.CommentAdded("e1", "Trip plan", "ada",
            List.of("ada", "bob", "bob", "zed")), id -> Optional.ofNullable(users.get(id))));
        assertEquals(List.of(), errors);
    }
}
