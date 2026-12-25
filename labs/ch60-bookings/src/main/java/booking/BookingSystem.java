package booking;

import java.time.Duration;
import java.time.InstantSource;
import java.util.List;
import java.util.Map;

/**
 * Seat booking for shows, safe for many buyers at once: any method may be called from many threads
 * at the same time.
 *
 * <p><b>Shows and seats.</b> A show has rows A, B, C and so on (1 to 26 of them), and in each row
 * seats numbered from 1 (1 to 99 of them), so its seats are "A1", "A2" and so on to the last row's
 * last seat. {@link #seats} lists them row by row.
 *
 * <p><b>Holds.</b> {@link #hold} keeps some seats for one user, all of them or none. If any seat
 * asked for is booked, or held by a hold that hasn't expired (anyone's, the same user's too), it
 * throws {@link SeatsUnavailableException} naming those seats in the order asked, and holds nothing.
 * A hold's id is H1, H2 and so on, in the order the holds are made; a refused hold uses no id. It
 * expires {@code holdFor} after it was made, by the clock: from that moment, its seats are free
 * again. The system keeps the latest time it has read from the clock, for all its shows, and a
 * clock that steps back counts as no time: once any call has seen a time, every later call works
 * from that time or a later one, so a hold that has expired stays expired, everywhere.
 *
 * <p><b>Confirming.</b> {@link #confirm} turns a hold into a booking with the hold's id, and books
 * its seats for good. It's safe to repeat: confirming a confirmed hold returns the same booking.
 * Confirming at or after the hold's expiry throws {@link HoldExpiredException}, and confirming a
 * released hold throws {@link IllegalStateException}, before or after its expiry.
 *
 * <p><b>Releasing.</b> {@link #release} frees a hold's seats at once. Releasing a released or
 * expired hold does nothing; releasing a confirmed hold throws IllegalStateException, before or after
 * its hold's expiry.
 *
 * <p><b>Never two at once.</b> However the calls from different threads interleave, no seat is
 * ever in two holds that haven't expired, booked twice, or both held and booked.
 *
 * <p>An unknown show, seat or hold id, a show added twice, an empty list of seats, the same seat
 * twice, or any other bad argument throws {@link IllegalArgumentException}, checked before whether
 * the seats are free: a list with an unknown seat is refused that way even if another is taken.
 */
public final class BookingSystem {
    // Step 3: add your own fields here.

    /** Holds last {@code holdFor}, by {@code clock}. */
    public BookingSystem(InstantSource clock, Duration holdFor) {
        throw new UnsupportedOperationException("BookingSystem: not written yet (Step 3)");
    }

    /** Adds a show with {@code rows} rows of {@code seatsPerRow} seats, all free. */
    public void addShow(String show, int rows, int seatsPerRow) {
        throw new UnsupportedOperationException("addShow: not written yet (Step 3)");
    }

    /** Holds {@code seats} for {@code user}, all or none. */
    public Hold hold(String show, String user, List<String> seats) {
        throw new UnsupportedOperationException("hold: not written yet (Step 3)");
    }

    /** Books the hold's seats, or throws if it expired or was released. */
    public Booking confirm(String holdId) {
        throw new UnsupportedOperationException("confirm: not written yet (Step 3)");
    }

    /** Frees the hold's seats. */
    public void release(String holdId) {
        throw new UnsupportedOperationException("release: not written yet (Step 3)");
    }

    /** Every seat of the show, row by row, with what it is now; a map already returned never changes. */
    public Map<String, SeatState> seats(String show) {
        throw new UnsupportedOperationException("seats: not written yet (Step 3)");
    }
    // Step 3: add your own methods and classes as you need them.
}
