// learner: new file (Step 3)
package booking;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/**
 * One show's seats. One lock per show: buyers of different shows never wait for each other, and
 * a hold of several seats checks and takes them all under the lock, so it's all or nothing.
 */
final class Show {
    private final String id;
    private final int rows, perRow;
    private final ReentrantLock lock = new ReentrantLock();
    private final Map<String, Claim> claims = new HashMap<>(); // seat -> its latest claim
    private Instant latest = Instant.MIN; // the latest time this show has seen, under the lock

    Show(String id, int rows, int perRow) {
        this.id = id;
        this.rows = rows;
        this.perRow = perRow;
    }

    void check(String seat) {
        if (seat == null || !seat.matches("[A-Z][1-9][0-9]?")
                || seat.charAt(0) - 'A' >= rows || Integer.parseInt(seat.substring(1)) > perRow) {
            throw new IllegalArgumentException(id + " has no seat " + seat);
        }
    }

    /** The clock's time, or the latest time already seen if the clock stepped back. Call under the lock. */
    private Instant now(InstantSource clock) {
        Instant t = clock.instant();
        if (t.isAfter(latest)) latest = t;
        return latest;
    }

    Claim hold(String user, List<String> seats, InstantSource clock, Duration holdFor, Supplier<String> nextId) {
        lock.lock();
        try {
            Instant now = now(clock);
            List<String> taken = new ArrayList<>();
            for (String seat : seats) {
                if (!available(seat, now)) taken.add(seat);
            }
            if (!taken.isEmpty()) throw new SeatsUnavailableException(taken);
            Claim claim = new Claim(this, new Hold(nextId.get(), id, user, seats, now.plus(holdFor)));
            for (String seat : seats) claims.put(seat, claim);
            return claim;
        } finally {
            lock.unlock();
        }
    }

    Claim holdTogether(String user, int count, InstantSource clock, Duration holdFor, Supplier<String> nextId) {
        if (count < 1 || count > perRow) throw new IllegalArgumentException("a group is 1 to " + perRow + " seats: " + count);
        lock.lock();
        try {
            Instant now = now(clock);
            for (int r = 0; r < rows; r++) {
                int run = 0;
                for (int n = 1; n <= perRow; n++) {
                    run = available((char) ('A' + r) + String.valueOf(n), now) ? run + 1 : 0;
                    if (run == count) {
                        List<String> seats = new ArrayList<>();
                        for (int k = n - count + 1; k <= n; k++) seats.add((char) ('A' + r) + String.valueOf(k));
                        return hold(user, seats, clock, holdFor, nextId); // reentrant: the same lock again
                    }
                }
            }
            throw new SeatsUnavailableException(List.of());
        } finally {
            lock.unlock();
        }
    }

    Booking confirm(Claim claim, InstantSource clock) {
        lock.lock();
        try {
            switch (claim.status()) {
                case CONFIRMED -> {
                    return claim.booking();
                }
                case RELEASED -> throw new IllegalStateException(claim.hold().id() + " was released");
                case HELD -> {
                    if (!now(clock).isBefore(claim.hold().expiresAt())) {
                        throw new HoldExpiredException(claim.hold().id());
                    }
                    claim.become(Claim.Status.CONFIRMED);
                    return claim.booking();
                }
                default -> throw new AssertionError(claim.status());
            }
        } finally {
            lock.unlock();
        }
    }

    void release(Claim claim, InstantSource clock) {
        lock.lock();
        try {
            if (claim.status() == Claim.Status.CONFIRMED) {
                throw new IllegalStateException(claim.hold().id() + " is booked");
            }
            if (claim.status() == Claim.Status.RELEASED || !now(clock).isBefore(claim.hold().expiresAt())) {
                return; // released or expired already: nothing to do
            }
            claim.become(Claim.Status.RELEASED);
            for (String seat : claim.hold().seats()) claims.remove(seat, claim);
        } finally {
            lock.unlock();
        }
    }

    Map<String, SeatState> seatMap(InstantSource clock) {
        lock.lock();
        try {
            Instant now = now(clock);
            Map<String, SeatState> map = new LinkedHashMap<>();
            for (String seat : allSeats()) map.put(seat, stateOf(seat, now));
            return Collections.unmodifiableMap(map);
        } finally {
            lock.unlock();
        }
    }

    List<String> allSeats() {
        List<String> seats = new ArrayList<>();
        for (int r = 0; r < rows; r++) {
            for (int n = 1; n <= perRow; n++) seats.add((char) ('A' + r) + String.valueOf(n));
        }
        return seats;
    }

    private SeatState stateOf(String seat, Instant now) {
        Claim claim = claims.get(seat);
        if (claim == null) return SeatState.FREE;
        if (claim.status() == Claim.Status.CONFIRMED) return SeatState.BOOKED;
        if (claim.status() == Claim.Status.HELD && now.isBefore(claim.hold().expiresAt())) return SeatState.HELD;
        return SeatState.FREE;
    }

    private boolean available(String seat, Instant now) {
        return stateOf(seat, now) == SeatState.FREE;
    }
}
