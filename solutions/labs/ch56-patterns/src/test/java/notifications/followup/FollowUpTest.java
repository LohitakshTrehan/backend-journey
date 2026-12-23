// learner: follow-up (Step 5)
package notifications.followup;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;

import org.junit.jupiter.api.Test;

import notifications.Channels;
import notifications.Fakes;
import notifications.Fakes.FakeGateway;
import notifications.Fakes.MutableClock;
import notifications.Message;
import notifications.Notifier;
import notifications.Result;
import notifications.Urgency;

/**
 * Step 5, the interviewer's follow-up: "Users get the same alert twice when a job reruns. And
 * one customer wants every alert posted to their webhook." Add both as new classes in this
 * package, without editing any class you wrote before: the builder's wrap() and channel() are
 * the only ways in.
 */
class FollowUpTest {

    private final FakeGateway gateway = new FakeGateway();
    private final MutableClock clock = new MutableClock(Instant.parse("2027-01-11T15:00:00Z"));

    @Test
    void theSameMessageIdIsSentOnceADay() {
        Notifier notifier = Notifier.builder().channel(Channels.email(gateway))
            .wrap(sender -> new Deduplicating(sender, Duration.ofHours(24), clock)).build();
        Message message = Fakes.message("job-42:ada", Fakes.ada(), Urgency.NORMAL);
        assertEquals(new Result.Sent("email", "gw-1"), notifier.send(message));
        assertEquals(new Result.Dropped("duplicate"), notifier.send(message));
        clock.advance(Duration.ofHours(23).plusMinutes(59));
        assertEquals(new Result.Dropped("duplicate"), notifier.send(message));
        clock.advance(Duration.ofMinutes(1));
        assertEquals(new Result.Sent("email", "gw-2"), notifier.send(message));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("job-43:ada", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void aMessageThatWasNotSentMayComeAgain() {
        gateway.then("fail");
        Notifier notifier = Notifier.builder().channel(Channels.email(gateway))
            .wrap(sender -> new Deduplicating(sender, Duration.ofHours(24), clock)).build();
        Message message = Fakes.message("job-44:ada", Fakes.ada(), Urgency.NORMAL);
        assertEquals(new Result.Failed("503 from provider", true), notifier.send(message));
        assertEquals(new Result.Sent("email", "gw-1"), notifier.send(message));
        assertEquals(new Result.Dropped("duplicate"), notifier.send(message));
    }

    @Test
    void theWebhookPostsEscapedJson() {
        Notifier notifier = Notifier.builder()
            .channel(new WebhookChannel("https://hooks.example.com/a1", gateway))
            .channel(Channels.email(new FakeGateway()))
            .preference(r -> "webhook").build();
        Message message = new Message("m1", Fakes.ada(), "Say \"hi\"", "a\\b\nc\u0001", Urgency.NORMAL);
        assertEquals(new Result.Sent("webhook", "gw-1"), notifier.send(message));
        assertEquals(new Fakes.Envelope("https://hooks.example.com/a1", "",
            "{\"user\":\"ada\",\"title\":\"Say \\\"hi\\\"\",\"body\":\"a\\\\b\\nc\\u0001\"}"), gateway.sent.get(0));
    }

    @Test
    void aHeldMessageIsNotADuplicate() {
        clock.set(Instant.parse("2027-01-12T04:00:00Z")); // 23:00 in New York
        Notifier notifier = Notifier.builder().channel(Channels.email(gateway)).clock(clock)
            .quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0))
            .wrap(sender -> new Deduplicating(sender, Duration.ofHours(24), clock)).build();
        Message message = Fakes.message("job-45:ada", Fakes.ada(), Urgency.NORMAL);
        assertEquals(Result.Held.class, notifier.send(message).getClass());
        clock.set(Instant.parse("2027-01-12T12:00:00Z"));
        assertEquals(Result.Sent.class, notifier.send(message).getClass());
    }

    @Test
    void theWindowStartsAgainAtTheSecondSend() {
        Notifier notifier = Notifier.builder().channel(Channels.email(gateway))
            .wrap(sender -> new Deduplicating(sender, Duration.ofHours(24), clock)).build();
        Message message = Fakes.message("job-46:ada", Fakes.ada(), Urgency.NORMAL);
        notifier.send(message);
        clock.advance(Duration.ofHours(24));
        assertEquals(Result.Sent.class, notifier.send(message).getClass());
        clock.advance(Duration.ofHours(1));
        assertEquals(new Result.Dropped("duplicate"), notifier.send(message));
    }

    @Test
    void aWebhookFailureKeepsItsRetryableFlag() {
        gateway.then("fail", "reject");
        WebhookChannel webhook = new WebhookChannel("https://hooks.example.com/a1", gateway);
        Message message = Fakes.message("m1", Fakes.ada(), Urgency.NORMAL);
        assertEquals(new Result.Failed("503 from provider", true), webhook.send(message));
        assertEquals(new Result.Failed("invalid address", false), webhook.send(message));
    }

    @Test
    void everyControlCharacterIsEscaped() {
        WebhookChannel webhook = new WebhookChannel("https://hooks.example.com/a1", gateway);
        webhook.send(new Message("m1", Fakes.ada(), "t", "\u001f", Urgency.NORMAL));
        assertEquals("{\"user\":\"ada\",\"title\":\"t\",\"body\":\"\\u001f\"}", gateway.sent.get(0).body());
    }
}
