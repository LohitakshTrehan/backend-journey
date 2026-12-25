package parking;

import java.time.InstantSource;

/**
 * A parking lot with levels of spots, tickets and fees, for one gate at a time.
 *
 * <p><b>Spots.</b> Each level is a string of spot letters, in spot order: M for a motorcycle spot,
 * C for a compact spot, L for a large spot. Levels are numbered from 0 in the order given, and
 * spots from 0 along each level.
 *
 * <p><b>Who parks where.</b> A motorcycle fits any spot, a car a compact or a large spot, and a
 * truck only a large spot. A vehicle gets the smallest kind of spot it fits that has one free, and
 * among those, the lowest level, then the lowest spot number.
 *
 * <p><b>Tickets.</b> {@link #park} returns a ticket numbered T1, T2 and so on, in the order issued,
 * with the level, the spot and the time from the clock. Plates are compared exactly, letter case
 * included. A plate already parked, or a vehicle with no free spot it fits, is refused with
 * {@link IllegalStateException}, and nothing changes: a refusal uses no ticket number.
 * {@link #exit} takes a ticket's number, frees its spot and returns the fee; a number that isn't a
 * parked vehicle's ticket throws {@link IllegalArgumentException}.
 *
 * <p><b>Fees</b>, in cents, for the time from the ticket's time to the exit. A stay of 15 minutes or
 * less is free. Otherwise each full day of 24 hours costs the vehicle's daily cap, and the rest
 * costs the hourly rate for each started hour, but no more than the daily cap. Hourly rates:
 * motorcycle 100, car 250, truck 500; daily caps: motorcycle 1,000, car 2,000, truck 4,000. A clock
 * that steps back counts as no time.
 *
 * <p>Any other bad argument (null, blank, an empty level, a letter other than M, C or L) throws
 * IllegalArgumentException.
 */
public final class ParkingLot {
    // Step 1: add your own fields here.

    /** A lot with one level per string, read with {@code clock}. */
    public ParkingLot(InstantSource clock, String... levels) {
        throw new UnsupportedOperationException("ParkingLot: not written yet (Step 1)");
    }

    /** Parks a vehicle, or refuses it with IllegalStateException. */
    public Ticket park(String plate, VehicleType type) {
        throw new UnsupportedOperationException("park: not written yet (Step 1)");
    }

    /** Frees the ticket's spot and returns the fee in cents. */
    public long exit(String ticketId) {
        throw new UnsupportedOperationException("exit: not written yet (Step 1)");
    }

    /** How many spots of this size are free. */
    public int freeSpots(SpotSize size) {
        throw new UnsupportedOperationException("freeSpots: not written yet (Step 1)");
    }
    // Step 1: add your own methods and classes as you need them.
}
