// learner: new file (Step 1)
package parking;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;

/** The spec's fees: 15 free minutes, then started hours at a rate, capped per day of 24 hours. */
final class HourlyFee implements FeePolicy {
    private static final long HOUR = Duration.ofHours(1).toNanos();
    private static final long DAY = Duration.ofDays(1).toNanos();
    private static final long FREE = Duration.ofMinutes(15).toNanos();
    private static final Map<VehicleType, long[]> RATES = Map.of(
            VehicleType.MOTORCYCLE, new long[] {100, 1_000},
            VehicleType.CAR, new long[] {250, 2_000},
            VehicleType.ELECTRIC_CAR, new long[] {250, 2_000},
            VehicleType.TRUCK, new long[] {500, 4_000});

    @Override
    public long fee(VehicleType type, Spot spot, Instant from, Instant to) {
        long stay = to.isAfter(from) ? Duration.between(from, to).toNanos() : 0;
        if (stay <= FREE) return 0;
        long rate = RATES.get(type)[0], cap = RATES.get(type)[1];
        long days = stay / DAY, rest = stay % DAY;
        long hours = (rest + HOUR - 1) / HOUR;
        return days * cap + Math.min(hours * rate, cap);
    }
}
