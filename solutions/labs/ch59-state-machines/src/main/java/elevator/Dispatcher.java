// learner: new file (Step 1)
package elevator;

import java.util.List;

/** Chooses which car answers a hall call. Swapping the policy means writing a new Dispatcher. */
interface Dispatcher {
    /** One of {@code cars}, which is never empty. */
    Car choose(List<Car> cars, HallCall call);
}
