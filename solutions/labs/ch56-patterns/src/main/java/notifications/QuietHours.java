// learner: new file (Step 3)
package notifications;

import java.time.Clock;
import java.time.LocalTime;
import java.time.ZonedDateTime;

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
        ZonedDateTime until = now.with(end);
        if (!until.isAfter(now)) {
            until = now.toLocalDate().plusDays(1).atTime(end).atZone(message.to().zone());
        }
        return new Result.Held(until.toInstant());
    }
}
