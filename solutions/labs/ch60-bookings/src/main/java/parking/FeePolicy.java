// learner: new file (Step 1)
package parking;

import java.time.Instant;

/** What a stay costs. A new pricing rule is a new FeePolicy. */
interface FeePolicy {
    long fee(VehicleType type, Spot spot, Instant from, Instant to);
}
