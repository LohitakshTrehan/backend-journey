// learner: new file (Step 2)
package ratelimit;

import java.util.ArrayList;
import java.util.List;

/**
 * Asks each limiter in turn; if one refuses, gives back what the earlier ones granted. While a
 * permit is out, waiting to be given back, a request on another thread can be refused that would
 * otherwise have gone: the price of not locking every limiter at once. It never lets through more
 * than any one limiter allows.
 */
final class AllOf implements Undoable {
    private final Undoable[] limiters;

    AllOf(RateLimiter[] limiters) {
        this.limiters = new Undoable[limiters.length];
        for (int i = 0; i < limiters.length; i++) this.limiters[i] = (Undoable) limiters[i];
    }

    @Override
    public boolean tryAcquire(String key) {
        return acquire(key) != null;
    }

    @Override
    public Runnable acquire(String key) {
        if (key == null) throw new IllegalArgumentException("no key");
        List<Runnable> granted = new ArrayList<>(limiters.length);
        for (Undoable l : limiters) {
            Runnable undo = l.acquire(key);
            if (undo == null) {
                granted.forEach(Runnable::run);
                return null;
            }
            granted.add(undo);
        }
        return () -> granted.forEach(Runnable::run);
    }
}
