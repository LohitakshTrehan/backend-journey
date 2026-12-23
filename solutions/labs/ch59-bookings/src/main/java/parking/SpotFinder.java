// learner: new file (Step 1)
package parking;

import java.util.List;
import java.util.Optional;

/** Chooses a free spot for a vehicle: the lot's allocation rule, kept in one place. */
interface SpotFinder {
    /** One of {@code free}, which lists free spots in level and spot order, or empty. */
    Optional<Spot> find(VehicleType type, List<Spot> free);
}
