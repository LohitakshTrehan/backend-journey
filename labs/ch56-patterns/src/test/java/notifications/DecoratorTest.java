package notifications;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.util.List;

import org.junit.jupiter.api.Test;

import notifications.Fakes.FakeGateway;
import notifications.Fakes.MutableClock;
import notifications.Fakes.Waits;

/** Step 3: each decorator on its own, turned on through the builder. */
class DecoratorTest {

    private final FakeGateway gateway = new FakeGateway();
    private final Waits waits = new Waits();
    private final MutableClock clock = new MutableClock(Instant.parse("2027-01-11T15:00:00Z"));

    @Test
    void retriesWaitLongerEachTime() {
        gateway.then("fail", "fail");
        Notifier notifier = base().retry(5, Duration.ofMillis(100)).build();
        assertEquals(new Result.Sent("email", "gw-1"), notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(3, gateway.calls);
        assertEquals(List.of(Duration.ofMillis(100), Duration.ofMillis(200)), waits.waits);
    }

    @Test
    void retryWaitsStopGrowingAtTwoSeconds() {
        gateway.then("fail", "fail", "fail", "fail", "fail", "fail");
        Notifier notifier = base().retry(8, Duration.ofMillis(300)).build();
        assertEquals(new Result.Sent("email", "gw-1"), notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(List.of(300L, 600L, 1200L, 2000L, 2000L, 2000L),
            waits.waits.stream().map(Duration::toMillis).toList());
    }

    @Test
    void onlyRetryableFailuresAreRetriedAndAttemptsRunOut() {
        Notifier notifier = base().retry(3, Duration.ofMillis(100)).build();
        gateway.then("reject");
        assertEquals(new Result.Failed("invalid address", false), notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(1, gateway.calls);
        Recipient noEmail = new Recipient("cy", null, null, null, Fakes.NEW_YORK);
        assertEquals(new Result.Dropped("no email address"), notifier.send(Fakes.message("m2", noEmail, Urgency.NORMAL)));
        assertEquals(List.of(), waits.waits);
        gateway.then("fail", "fail", "fail", "fail");
        assertEquals(new Result.Failed("503 from provider", true), notifier.send(Fakes.message("m3", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(4, gateway.calls);
        assertEquals(List.of(Duration.ofMillis(100), Duration.ofMillis(200)), waits.waits);

        // An interrupted wait gives up at once, with the last result, and keeps the interrupt.
        Notifier interrupted = Notifier.builder().channel(Channels.email(gateway)).retry(3, Duration.ofMillis(100))
            .sleeper(d -> {
                throw new InterruptedException();
            }).build();
        gateway.then("fail", "fail");
        assertEquals(new Result.Failed("503 from provider", true),
            interrupted.send(Fakes.message("m4", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(5, gateway.calls);
        assertEquals(true, Thread.interrupted(), "the interrupt flag is set again");
    }

    @Test
    void theRateLimitIsPerUserAndRefillsEvenly() {
        Notifier notifier = base().rateLimit(3, Duration.ofHours(1)).build();
        // A bucket holds at most 3 tokens, however long it sits: one used, then an hour idle, is 3, not 4.
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("c1", Fakes.bob(), Urgency.NORMAL)).getClass());
        clock.advance(Duration.ofHours(1));
        for (int i = 2; i <= 4; i++) {
            assertEquals(Result.Sent.class, notifier.send(Fakes.message("c" + i, Fakes.bob(), Urgency.NORMAL)).getClass());
        }
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("c5", Fakes.bob(), Urgency.NORMAL)));
        clock.advance(Duration.ofHours(1));
        for (int i = 1; i <= 3; i++) {
            assertEquals(Result.Sent.class, notifier.send(Fakes.message("a" + i, Fakes.ada(), Urgency.NORMAL)).getClass());
        }
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("a4", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("b1", Fakes.bob(), Urgency.NORMAL)).getClass());
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("a5", Fakes.ada(), Urgency.URGENT)).getClass());
        clock.advance(Duration.ofMinutes(19));
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("a6", Fakes.ada(), Urgency.NORMAL)));
        clock.advance(Duration.ofMinutes(1));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("a7", Fakes.ada(), Urgency.NORMAL)).getClass());
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("a8", Fakes.ada(), Urgency.NORMAL)));
        clock.advance(Duration.ofHours(5));
        for (int i = 9; i <= 11; i++) {
            assertEquals(Result.Sent.class, notifier.send(Fakes.message("a" + i, Fakes.ada(), Urgency.NORMAL)).getClass());
        }
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("a12", Fakes.ada(), Urgency.NORMAL)));

        // One an hour, tried every 10 minutes: the hour's refill arrives in six parts, and must add up to a whole token.
        Notifier hourly = base().rateLimit(1, Duration.ofHours(1)).build();
        Recipient cy = new Recipient("cy", "cy@example.com", null, null, Fakes.NEW_YORK);
        assertEquals(Result.Sent.class, hourly.send(Fakes.message("h0", cy, Urgency.NORMAL)).getClass());
        for (int i = 1; i <= 5; i++) {
            clock.advance(Duration.ofMinutes(10));
            assertEquals(new Result.Dropped("rate limited"), hourly.send(Fakes.message("h" + i, cy, Urgency.NORMAL)));
        }
        clock.advance(Duration.ofMinutes(10));
        assertEquals(Result.Sent.class, hourly.send(Fakes.message("h6", cy, Urgency.NORMAL)).getClass());

        // A real clock reads microseconds. Tries 0.9 ms apart must still add up to a refill.
        Notifier fast = base().rateLimit(1, Duration.ofMillis(10)).build();
        assertEquals(Result.Sent.class, fast.send(Fakes.message("f0", cy, Urgency.NORMAL)).getClass());
        for (int i = 1; i <= 11; i++) {
            clock.advance(Duration.ofNanos(900_000));
            assertEquals(new Result.Dropped("rate limited"), fast.send(Fakes.message("f" + i, cy, Urgency.NORMAL)), "try " + i + ", 0.9 ms after the last");
        }
        clock.advance(Duration.ofNanos(900_000));
        assertEquals(Result.Sent.class, fast.send(Fakes.message("f12", cy, Urgency.NORMAL)).getClass(),
            "10.8 ms after the first send, a token has refilled: no fraction of a millisecond may be lost");

        // The bucket belongs to the user, whatever address a message goes to.
        Recipient cyMoved = new Recipient("cy", "cy@new.example.com", null, null, Fakes.NEW_YORK);
        assertEquals(new Result.Dropped("rate limited"), hourly.send(Fakes.message("h7", cyMoved, Urgency.NORMAL)),
            "cy's bucket is empty, at any address");
    }

    @Test
    void quietHoursHoldUntilTheyEndInTheRecipientsZone() {
        Notifier notifier = base().quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)).build();
        clock.set(Instant.parse("2027-01-12T04:30:00Z"));
        assertEquals(new Result.Held(Instant.parse("2027-01-12T12:00:00Z")),
            notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.URGENT)).getClass());
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m3", Fakes.bob(), Urgency.NORMAL)).getClass());
        clock.set(Instant.parse("2027-01-12T03:00:00Z"));
        assertEquals(new Result.Held(Instant.parse("2027-01-12T12:00:00Z")),
            notifier.send(Fakes.message("m4", Fakes.ada(), Urgency.NORMAL)));
        clock.set(Instant.parse("2027-01-12T11:59:59Z"));
        assertEquals(new Result.Held(Instant.parse("2027-01-12T12:00:00Z")),
            notifier.send(Fakes.message("m5", Fakes.ada(), Urgency.NORMAL)));
        clock.set(Instant.parse("2027-01-12T12:00:00Z"));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m6", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(Instant.parse("2027-01-13T02:59:59Z"));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m7", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void quietHoursInsideOneDay() {
        Notifier notifier = base().quietHours(LocalTime.of(13, 0), LocalTime.of(14, 0)).build();
        clock.set(Instant.parse("2027-01-12T17:59:59Z"));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(Instant.parse("2027-01-12T18:00:00Z"));
        assertEquals(new Result.Held(Instant.parse("2027-01-12T19:00:00Z")),
            notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
        clock.set(Instant.parse("2027-01-12T19:00:00Z"));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m3", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(Instant.parse("2027-01-13T04:00:00Z"));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m4", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void quietHoursEndAtSevenLocalTimeAcrossTheClockChange() {
        Notifier notifier = base().quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)).build();
        // 23:00 in New York on 2027-03-13; the clocks go forward at 02:00, so 07:00 is only 7 hours away.
        clock.set(Instant.parse("2027-03-14T04:00:00Z"));
        assertEquals(new Result.Held(Instant.parse("2027-03-14T11:00:00Z")),
            notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        // 23:00 on 2027-11-06; the clocks go back, so 07:00 is 9 hours away.
        clock.set(Instant.parse("2027-11-07T03:00:00Z"));
        assertEquals(new Result.Held(Instant.parse("2027-11-07T12:00:00Z")),
            notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
    }

    private Notifier.Builder base() {
        return Notifier.builder().channel(Channels.email(gateway)).clock(clock).sleeper(waits);
    }

    @Test
    void twoAttemptsMeansOneRetry() {
        gateway.then("fail");
        assertEquals(new Result.Sent("email", "gw-1"),
            base().retry(2, Duration.ofMillis(100)).build().send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(List.of(Duration.ofMillis(100)), waits.waits);
    }

    @Test
    void aFirstDelayOverTwoSecondsIsCappedToo() {
        gateway.then("fail", "fail", "fail");
        base().retry(4, Duration.ofSeconds(5)).build().send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL));
        assertEquals(List.of(Duration.ofSeconds(2), Duration.ofSeconds(2), Duration.ofSeconds(2)), waits.waits);
    }

    @Test
    void aDayLongWindowRefillsOverADay() {
        Notifier notifier = base().rateLimit(1, Duration.ofDays(1)).build();
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.advance(Duration.ofHours(23));
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
        clock.advance(Duration.ofHours(1));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m3", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void aTakeKeepsTheFractionOfAToken() {
        Notifier notifier = base().rateLimit(3, Duration.ofHours(1)).build();
        for (int i = 1; i <= 3; i++) {
            notifier.send(Fakes.message("a" + i, Fakes.ada(), Urgency.NORMAL));
        }
        // 25 minutes refill 1.25 tokens; the quarter left over and 15 more minutes make another.
        clock.advance(Duration.ofMinutes(25));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("b1", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.advance(Duration.ofMinutes(15));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("b2", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void anUrgentMessageTakesNoTokenEvenWhenSomeAreLeft() {
        Notifier notifier = base().rateLimit(2, Duration.ofHours(1)).build();
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("u1", Fakes.ada(), Urgency.URGENT)).getClass());
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("n1", Fakes.ada(), Urgency.NORMAL)).getClass());
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("n2", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void aClockThatStepsBackRefillsNothing() {
        Notifier notifier = base().rateLimit(1, Duration.ofHours(1)).build();
        Instant start = Instant.parse("2027-01-11T15:00:00Z");
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(start.minus(Duration.ofMinutes(30)));
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
        clock.set(start.plus(Duration.ofMinutes(30)));
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("m3", Fakes.ada(), Urgency.NORMAL)),
            "half an hour after the first send, only half a token is back");
        clock.set(start.plus(Duration.ofMinutes(60)));
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m4", Fakes.ada(), Urgency.NORMAL)).getClass());
    }

    @Test
    void aLargeLimitOverALongWindowWorks() {
        Notifier notifier = base().rateLimit(5000, Duration.ofDays(30)).build();
        for (int i = 1; i <= 3; i++) {
            assertEquals(Result.Sent.class, notifier.send(Fakes.message("m" + i, Fakes.ada(), Urgency.NORMAL)).getClass());
        }
        Notifier most = base().rateLimit(Integer.MAX_VALUE, Duration.ofDays(30)).build();
        assertEquals(Result.Sent.class, most.send(Fakes.message("n1", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(clock.instant().plus(Duration.ofDays(60)));
        assertEquals(Result.Sent.class, most.send(Fakes.message("n2", Fakes.ada(), Urgency.NORMAL)).getClass(),
            "two windows later the bucket is full: count at most one window's refill, or the sum overflows");
    }

    @Test
    void quietHoursAfterMidnightOnTheClockChangeNights() {
        Notifier notifier = base().quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)).build();
        clock.set(Instant.parse("2027-03-14T06:30:00Z")); // 01:30 EST; the clocks go forward at 02:00
        assertEquals(new Result.Held(Instant.parse("2027-03-14T11:00:00Z")),
            notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        clock.set(Instant.parse("2027-11-07T05:30:00Z")); // 01:30 EDT; the clocks go back at 02:00
        assertEquals(new Result.Held(Instant.parse("2027-11-07T12:00:00Z")),
            notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
    }

    @Test
    void quietHoursEastOfUtcAfterLocalMidnight() {
        Notifier notifier = base().quietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)).build();
        clock.set(Instant.parse("2027-01-11T20:30:00Z")); // 02:00 on January 12 in Kolkata
        assertEquals(new Result.Held(Instant.parse("2027-01-12T01:30:00Z")),
            notifier.send(Fakes.message("m1", Fakes.bob(), Urgency.NORMAL)));
    }

    @Test
    void quietHoursEndOnTimeOnTheNightsTheClocksChange() {
        Notifier notifier = base().quietHours(LocalTime.of(22, 0), LocalTime.of(2, 30)).build();
        clock.set(Instant.parse("2027-03-14T06:45:00Z")); // 01:45 EST; 02:30 never happens that night
        assertEquals(new Result.Held(Instant.parse("2027-03-14T07:00:00Z")),
            notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)), "the clocks jump from 02:00 EST to 03:00 EDT");
        clock.set(Instant.parse("2027-03-14T07:00:00Z")); // 03:00 EDT
        assertEquals(Result.Sent.class, notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)).getClass());
        clock.set(Instant.parse("2027-03-14T04:00:00Z")); // 23:00 EST the evening before
        assertEquals(new Result.Held(Instant.parse("2027-03-14T07:00:00Z")),
            notifier.send(Fakes.message("m3", Fakes.ada(), Urgency.NORMAL)), "tomorrow's end is the jump too, not 03:30");
        clock.set(Instant.parse("2027-03-15T03:00:00Z")); // 23:00 EDT the evening after
        assertEquals(new Result.Held(Instant.parse("2027-03-15T06:30:00Z")),
            notifier.send(Fakes.message("m4", Fakes.ada(), Urgency.NORMAL)), "the next night ends at 02:30 again");

        // In November the clocks repeat 01:00 to 02:00, so an end of 01:30 comes twice that night.
        Notifier fallBack = base().quietHours(LocalTime.of(22, 0), LocalTime.of(1, 30)).build();
        clock.set(Instant.parse("2027-11-07T05:10:00Z")); // 01:10 EDT, the first time round
        assertEquals(new Result.Held(Instant.parse("2027-11-07T05:30:00Z")),
            fallBack.send(Fakes.message("m5", Fakes.ada(), Urgency.NORMAL)), "the first 01:30");
        clock.set(Instant.parse("2027-11-07T06:10:00Z")); // 01:10 EST, the second time round
        assertEquals(new Result.Held(Instant.parse("2027-11-07T06:30:00Z")),
            fallBack.send(Fakes.message("m6", Fakes.ada(), Urgency.NORMAL)), "the repeated time is quiet again, and ends at the second 01:30, not the next night");
    }
}
