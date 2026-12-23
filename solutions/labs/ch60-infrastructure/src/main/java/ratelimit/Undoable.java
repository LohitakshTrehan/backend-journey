// learner: new file (Step 2)
package ratelimit;

/** A limiter whose grant can be undone, which allOf needs when a later limiter refuses. */
interface Undoable extends RateLimiter {
    /** Like tryAcquire, but returns what gives the permit back; null if refused. */
    Runnable acquire(String key);
}
