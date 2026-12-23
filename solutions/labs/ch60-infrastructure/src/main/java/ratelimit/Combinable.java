// learner: new file (Step 2)
package ratelimit;

import java.util.concurrent.atomic.AtomicLong;

/**
 * A limiter allOf can combine. Its state for each key is an object whose monitor guards it, so
 * allOf can hold the monitors of every limiter's state at once and decide for all of them together.
 */
interface Combinable extends RateLimiter {
    /** Hands out each limiter's place in the one order every allOf locks states in. */
    AtomicLong ORDER = new AtomicLong();

    /** The state this limiter keeps for {@code key}, made if it's new. */
    Object stateFor(String key);

    /** Under state's monitor: brings it up to the clock, and says whether one more request would go. */
    boolean allows(Object state);

    /** Under state's monitor, right after allows said yes: counts the request. */
    void take(Object state);

    /** This limiter's place in the lock order: unique, and fixed for its life. */
    long order();
}
