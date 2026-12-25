// learner: new file (Step 1)
package parking;

import java.time.Duration;
import java.time.Instant;

/**
 * A decorator on another fee: an electric car in a charging spot also pays 300 cents for each
 * started hour of its stay, uncapped, after the same 15 free minutes.
 */
final class ChargingFee implements FeePolicy {
    private static final long HOUR = Duration.ofHours(1).toNanos();
    private static final long FREE = Duration.ofMinutes(15).toNanos();
    private final FeePolicy parking;

    ChargingFee(FeePolicy parking) {
        this.parking = parking;
    }

    @Override
    public long fee(VehicleType type, Spot spot, Instant from, Instant to) {
        long fee = parking.fee(type, spot, from, to);
        if (type != VehicleType.ELECTRIC_CAR || spot.size() != SpotSize.EV) return fee;
        long stay = to.isAfter(from) ? Duration.between(from, to).toNanos() : 0;
        return stay <= FREE ? fee : fee + 300 * ((stay + HOUR - 1) / HOUR);
    }
}
