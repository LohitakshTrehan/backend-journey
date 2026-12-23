package booking;

import java.time.Duration;
import java.time.InstantSource;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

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
 * again. A clock that steps back counts as no time: a hold that has expired stays expired.
 *
 * <p><b>Confirming.</b> {@link #confirm} turns a hold into a booking with the hold's id, and books
 * its seats for good. It's safe to repeat: confirming a confirmed hold returns the same booking.
 * Confirming at or after the hold's expiry throws {@link HoldExpiredException}, and confirming a
 * released hold throws {@link IllegalStateException}.
 *
 * <p><b>Releasing.</b> {@link #release} frees a hold's seats at once. Releasing a released or
 * expired hold does nothing; releasing a confirmed hold throws IllegalStateException.
 *
 * <p><b>Never two at once.</b> However the calls from different threads interleave, no seat is
 * ever in two holds that haven't expired, booked twice, or both held and booked.
 *
 * <p>An unknown show, seat or hold id, a show added twice, an empty list of seats, the same seat
 * twice, or any other bad argument throws {@link IllegalArgumentException}.
 */
public final class BookingSystem {
    // learner: begin (Step 3)
    private final InstantSource clock;
    private final Duration holdFor;
    private final Map<String, Show> shows = new ConcurrentHashMap<>();
    private final Map<String, Claim> holds = new ConcurrentHashMap<>();
    private final AtomicLong ids = new AtomicLong();
    // learner: end

    /** Holds last {@code holdFor}, by {@code clock}. */
    public BookingSystem(InstantSource clock, Duration holdFor) {
        // learner: Step 3
        if (clock == null) throw new IllegalArgumentException("no clock");
        if (holdFor == null || holdFor.isNegative() || holdFor.isZero()) {
            throw new IllegalArgumentException("a hold lasts some time: " + holdFor);
        }
        this.clock = clock;
        this.holdFor = holdFor;
    }

    /** Adds a show with {@code rows} rows of {@code seatsPerRow} seats, all free. */
    public void addShow(String show, int rows, int seatsPerRow) {
        // learner: Step 3
        if (show == null || show.isBlank()) throw new IllegalArgumentException("no show");
        if (rows < 1 || rows > 26) throw new IllegalArgumentException("rows go from 1 to 26: " + rows);
        if (seatsPerRow < 1 || seatsPerRow > 99) throw new IllegalArgumentException("seats per row go from 1 to 99: " + seatsPerRow);
        if (shows.putIfAbsent(show, new Show(show, rows, seatsPerRow)) != null) {
            throw new IllegalArgumentException(show + " already exists");
        }
    }

    /** Holds {@code seats} for {@code user}, all or none. */
    public Hold hold(String show, String user, List<String> seats) {
        // learner: Step 3
        Show s = show(show);
        if (user == null || user.isBlank()) throw new IllegalArgumentException("no user");
        if (seats == null || seats.isEmpty()) throw new IllegalArgumentException("no seats");
        if (new HashSet<>(seats).size() != seats.size()) throw new IllegalArgumentException("a seat asked for twice: " + seats);
        for (String seat : seats) s.check(seat);
        Claim claim = s.hold(user, seats, clock, holdFor, () -> "H" + ids.incrementAndGet());
        holds.put(claim.hold().id(), claim);
        return claim.hold();
    }

    /** Books the hold's seats, or throws if it expired or was released. */
    public Booking confirm(String holdId) {
        // learner: Step 3
        Claim claim = claim(holdId);
        return claim.show().confirm(claim, clock);
    }

    /** Frees the hold's seats. */
    public void release(String holdId) {
        // learner: Step 3
        Claim claim = claim(holdId);
        claim.show().release(claim, clock);
    }

    // learner: hidden (Step 4)

    /**
     * Holds {@code count} seats side by side in one row: the first row, from A, that has that many
     * free seats next to each other, and in it the leftmost such seats. Like {@link #hold}, it's all
     * or nothing, expires the same way, and is safe from many threads at once. When no row has
     * room, it throws {@link SeatsUnavailableException} with an empty list. {@code count} goes from
     * 1 to the show's seats per row; anything else throws IllegalArgumentException.
     */
    public Hold holdTogether(String show, String user, int count) {
        Show s = show(show);
        if (user == null || user.isBlank()) throw new IllegalArgumentException("no user");
        Claim claim = s.holdTogether(user, count, clock, holdFor, () -> "H" + ids.incrementAndGet());
        holds.put(claim.hold().id(), claim);
        return claim.hold();
    }
    // learner: end

    /** Every seat of the show, row by row, with what it is now. */
    public Map<String, SeatState> seats(String show) {
        // learner: Step 3
        return show(show).seatMap(clock);
    }
    // learner: begin (Step 3) add your own methods and classes as you need them.

    private Show show(String show) {
        Show s = show == null ? null : shows.get(show);
        if (s == null) throw new IllegalArgumentException("no show " + show);
        return s;
    }

    private Claim claim(String holdId) {
        Claim claim = holdId == null ? null : holds.get(holdId);
        // A hold is in the map only after hold() returned it, so a caller can't confirm one too early.
        if (claim == null) throw new IllegalArgumentException("no hold " + holdId);
        return claim;
    }
    // learner: end
}
