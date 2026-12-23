// learner: new file (Step 1)
package parking;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/** The spec's rule: the smallest kind of spot that fits, then the lowest level and spot. */
final class SmallestFit implements SpotFinder {
    private static final Map<VehicleType, List<SpotSize>> FITS = Map.of(
            VehicleType.MOTORCYCLE, List.of(SpotSize.MOTORCYCLE, SpotSize.COMPACT, SpotSize.LARGE, SpotSize.EV),
            VehicleType.CAR, List.of(SpotSize.COMPACT, SpotSize.LARGE, SpotSize.EV),
            VehicleType.ELECTRIC_CAR, List.of(SpotSize.EV, SpotSize.COMPACT, SpotSize.LARGE),
            VehicleType.TRUCK, List.of(SpotSize.LARGE));

    @Override
    public Optional<Spot> find(VehicleType type, List<Spot> free) {
        for (SpotSize size : FITS.get(type)) {
            for (Spot spot : free) {
                if (spot.size() == size) return Optional.of(spot);
            }
        }
        return Optional.empty();
    }
}
