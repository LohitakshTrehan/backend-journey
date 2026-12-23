package parking;

import java.time.InstantSource;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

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
    // learner: begin (Step 1)
    private final InstantSource clock;
    private final List<Spot> spots = new ArrayList<>();
    private final Map<Spot, Ticket> taken = new HashMap<>();
    private final Map<String, Ticket> byId = new HashMap<>();
    private final Map<String, Ticket> byPlate = new HashMap<>();
    private final SpotFinder finder = new SmallestFit();
    private final FeePolicy fees = new ChargingFee(new HourlyFee());
    private int issued;
    // learner: end

    /** A lot with one level per string, read with {@code clock}. */
    public ParkingLot(InstantSource clock, String... levels) {
        // learner: Step 1
        if (clock == null) throw new IllegalArgumentException("no clock");
        if (levels == null || levels.length == 0) throw new IllegalArgumentException("a lot needs a level");
        this.clock = clock;
        for (int level = 0; level < levels.length; level++) {
            String letters = levels[level];
            if (letters == null || letters.isEmpty()) throw new IllegalArgumentException("level " + level + " is empty");
            for (int spot = 0; spot < letters.length(); spot++) {
                spots.add(new Spot(level, spot, Spot.sizeOf(letters.charAt(spot))));
            }
        }
    }

    /** Parks a vehicle, or refuses it with IllegalStateException. */
    public Ticket park(String plate, VehicleType type) {
        // learner: Step 1
        if (plate == null || plate.isBlank()) throw new IllegalArgumentException("no plate");
        if (type == null) throw new IllegalArgumentException("no vehicle type");
        if (byPlate.containsKey(plate)) throw new IllegalStateException(plate + " is already parked");
        Spot spot = finder.find(type, spots.stream().filter(s -> !taken.containsKey(s)).toList())
                .orElseThrow(() -> new IllegalStateException("no free spot fits a " + type));
        Ticket ticket = new Ticket("T" + (++issued), plate, type, spot.level(), spot.number(), clock.instant());
        taken.put(spot, ticket);
        byId.put(ticket.id(), ticket);
        byPlate.put(plate, ticket);
        return ticket;
    }

    /** Frees the ticket's spot and returns the fee in cents. */
    public long exit(String ticketId) {
        // learner: Step 1
        Ticket ticket = ticketId == null ? null : byId.get(ticketId);
        if (ticket == null) throw new IllegalArgumentException("no parked vehicle has ticket " + ticketId);
        long fee = fees.fee(ticket.type(), spotOf(ticket), ticket.entered(), clock.instant()); // first: a fee that throws frees nothing
        byId.remove(ticketId);
        byPlate.remove(ticket.plate());
        taken.values().remove(ticket);
        return fee;
    }

    /** How many spots of this size are free. */
    public int freeSpots(SpotSize size) {
        // learner: Step 1
        if (size == null) throw new IllegalArgumentException("no size");
        return (int) spots.stream().filter(s -> s.size() == size && !taken.containsKey(s)).count();
    }
    // learner: begin (Step 1) add your own methods and classes as you need them.

    private Spot spotOf(Ticket ticket) {
        return spots.stream().filter(s -> s.level() == ticket.level() && s.number() == ticket.spot()).findFirst().orElseThrow();
    }
    // learner: end
}
