// learner: new file (Step 2)
package ratelimit;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Holds the state of every limiter for the key at once, then asks each: a request goes only if all
 * allow it, and then counts in all. The states are locked in one order shared by every allOf, so
 * two that share limiters can't deadlock. Nothing is ever given back, so nothing can be given back
 * wrong.
 */
final class AllOf implements RateLimiter {
    private final Combinable[] parts;

    AllOf(RateLimiter[] limiters) {
        Set<Combinable> flat = new LinkedHashSet<>(); // an allOf inside an allOf adds its own parts
        for (RateLimiter l : limiters) {
            if (l instanceof AllOf inner) {
                for (Combinable c : inner.parts) flat.add(c);
            } else {
                flat.add((Combinable) l);
            }
        }
        List<Combinable> sorted = new ArrayList<>(flat);
        sorted.sort(Comparator.comparingLong(Combinable::order));
        this.parts = sorted.toArray(new Combinable[0]);
    }

    @Override
    public boolean tryAcquire(String key) {
        if (key == null) throw new IllegalArgumentException("no key");
        Object[] states = new Object[parts.length];
        for (int i = 0; i < parts.length; i++) states[i] = parts[i].stateFor(key);
        return decide(0, states);
    }

    /** Takes the monitors from i on, in order, then decides with all of them held. */
    private boolean decide(int i, Object[] states) {
        if (i < parts.length) {
            synchronized (states[i]) {
                return decide(i + 1, states);
            }
        }
        for (int k = 0; k < parts.length; k++) {
            if (!parts[k].allows(states[k])) return false;
        }
        for (int k = 0; k < parts.length; k++) parts[k].take(states[k]);
        return true;
    }
}
