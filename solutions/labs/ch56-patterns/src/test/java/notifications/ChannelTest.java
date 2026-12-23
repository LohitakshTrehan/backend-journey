package notifications;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.ZoneId;
import java.util.List;

import org.junit.jupiter.api.Test;

import notifications.Fakes.Envelope;
import notifications.Fakes.FakeGateway;

/** Step 1: each channel is a strategy for reaching a person, made by the Channels factory. */
class ChannelTest {

    private static final Recipient ADA = Fakes.ada();

    @Test
    void emailSendsTheTitleAndBody() {
        FakeGateway gateway = new FakeGateway();
        Channel email = Channels.email(gateway);
        assertEquals("email", email.name());
        assertEquals(new Result.Sent("email", "gw-1"),
            email.send(new Message("m1", ADA, "Your export is ready", "Download it within 7 days.", Urgency.NORMAL)));
        assertEquals(List.of(new Envelope("ada@example.com", "Your export is ready", "Download it within 7 days.")),
            gateway.sent);
    }

    @Test
    void smsJoinsTitleAndBodyAndCutsAt160() {
        FakeGateway gateway = new FakeGateway();
        Channel sms = Channels.sms(gateway);
        assertEquals("sms", sms.name());
        sms.send(new Message("m1", ADA, "Hi", "short", Urgency.NORMAL));
        String fits = "x".repeat(156);
        sms.send(new Message("m2", ADA, "Hi", fits, Urgency.NORMAL));
        sms.send(new Message("m3", ADA, "Hi", fits + "y", Urgency.NORMAL));
        assertEquals(new Envelope("+15550100", "", "Hi: short"), gateway.sent.get(0));
        assertEquals("Hi: " + fits, gateway.sent.get(1).body());
        assertEquals(160, gateway.sent.get(2).body().length());
        assertEquals("Hi: " + "x".repeat(153) + "...", gateway.sent.get(2).body());
    }

    @Test
    void pushCutsTheTitleAt50() {
        FakeGateway gateway = new FakeGateway();
        Channel push = Channels.push(gateway);
        assertEquals("push", push.name());
        push.send(new Message("m1", ADA, "t".repeat(50), "body", Urgency.NORMAL));
        push.send(new Message("m2", ADA, "t".repeat(51), "b".repeat(300), Urgency.NORMAL));
        assertEquals(new Envelope("device-ada", "t".repeat(50), "body"), gateway.sent.get(0));
        assertEquals(new Envelope("device-ada", "t".repeat(47) + "...", "b".repeat(300)), gateway.sent.get(1));
    }

    @Test
    void aMissingAddressIsDroppedWithoutCallingTheGateway() {
        FakeGateway gateway = new FakeGateway();
        Recipient nobody = new Recipient("cy", " ", null, "", ZoneId.of("UTC"));
        Message message = new Message("m1", nobody, "t", "b", Urgency.URGENT);
        assertEquals(new Result.Dropped("no email address"), Channels.email(gateway).send(message));
        assertEquals(new Result.Dropped("no sms address"), Channels.sms(gateway).send(message));
        assertEquals(new Result.Dropped("no push address"), Channels.push(gateway).send(message));
        assertEquals(0, gateway.calls);
    }

    @Test
    void gatewayErrorsBecomeFailures() {
        FakeGateway gateway = new FakeGateway().then("fail", "reject");
        Channel email = Channels.email(gateway);
        Message message = new Message("m1", ADA, "t", "b", Urgency.NORMAL);
        assertEquals(new Result.Failed("503 from provider", true), email.send(message));
        assertEquals(new Result.Failed("invalid address", false), email.send(message));
        assertEquals(new Result.Sent("email", "gw-1"), email.send(message));
    }

    @Test
    void smsCutsALongTitleToo() {
        FakeGateway gateway = new FakeGateway();
        Channels.sms(gateway).send(new Message("m1", ADA, "T".repeat(170), "short", Urgency.NORMAL));
        assertEquals("T".repeat(157) + "...", gateway.sent.get(0).body());
    }

    @Test
    void aCutNeverSplitsAnEmoji() {
        FakeGateway gateway = new FakeGateway();
        // "T: " and 153 x's put the emoji's two chars at indexes 156 and 157, across the cut.
        String body = "x".repeat(153) + "\uD83D\uDE00" + "y".repeat(10);
        Channels.sms(gateway).send(new Message("m1", ADA, "T", body, Urgency.NORMAL));
        assertEquals("T: " + "x".repeat(153) + "...", gateway.sent.get(0).body());

        // With 152 x's the emoji's two chars are at indexes 155 and 156, just inside the cut: it stays whole.
        String fits = "x".repeat(152) + "\uD83D\uDE00" + "y".repeat(10);
        Channels.sms(gateway).send(new Message("m2", ADA, "T", fits, Urgency.NORMAL));
        assertEquals("T: " + "x".repeat(152) + "\uD83D\uDE00" + "...", gateway.sent.get(1).body());
    }
}
