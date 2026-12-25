// learner: new file (Step 3)
package notifications;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.zone.ZoneOffsetTransition;

/**
 * Decorator: holds normal messages during the recipient's quiet hours, in their own time zone,
 * until the hours end. The hours may cross midnight (22:00 to 07:00). Urgent messages go through.
 */
final class QuietHours implements Sender {

    private final Sender inner;
    private final LocalTime start;
    private final LocalTime end;
    private final Clock clock;

    QuietHours(Sender inner, LocalTime start, LocalTime end, Clock clock) {
        this.inner = inner;
        this.start = start;
        this.end = end;
        this.clock = clock;
    }

    @Override
    public Result send(Message message) {
        if (message.urgency() == Urgency.URGENT) {
            return inner.send(message);
        }
        ZonedDateTime now = ZonedDateTime.now(clock.withZone(message.to().zone()));
        LocalTime time = now.toLocalTime();
        boolean quiet = start.isBefore(end)
            ? !time.isBefore(start) && time.isBefore(end)
            : !time.isBefore(start) || time.isBefore(end);
        if (!quiet) {
            return inner.send(message);
        }
        ZonedDateTime until = endOn(now.toLocalDate(), message.to().zone());
        if (!until.isAfter(now)) {
            // On the night the clocks repeat the end, its second time round may still be ahead.
            until = until.withLaterOffsetAtOverlap();
        }
        if (!until.isAfter(now)) {
            until = endOn(now.toLocalDate().plusDays(1), message.to().zone());
        }
        return new Result.Held(until.toInstant());
    }

    /** When quiet hours end on a day: at {@code end}, or, if the clocks skip that time, at the jump. */
    private ZonedDateTime endOn(LocalDate day, ZoneId zone) {
        LocalDateTime local = day.atTime(end);
        ZoneOffsetTransition transition = zone.getRules().getTransition(local);
        if (transition != null && transition.isGap()) {
            return transition.getInstant().atZone(zone);
        }
        return local.atZone(zone);
    }
}
