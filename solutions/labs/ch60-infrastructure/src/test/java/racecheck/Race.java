package racecheck;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A data-race detector: the happens-before relation of the Java memory model (JLS 17.4.5), kept
 * with vector clocks, as race detectors such as FastTrack and VMLens do. {@link RaceInstrument}
 * rewrites the lab's classes to call these hooks at every field access, lock, unlock, wait,
 * thread start and join. Two accesses to one field, at least one a write, from different threads,
 * with nothing ordering them, are a data race: the reader may see a stale value, whatever the
 * machine happened to do this run. Each thread's clock counts its synchronization steps, and its
 * vector says how far it has seen into every other thread's history.
 */
public final class Race {

    private static final Object GUARD = new Object();
    private static final Map<Thread, Integer> ids = new IdentityHashMap<>();
    private static final List<String> names = new ArrayList<>();
    private static final List<long[]> clocks = new ArrayList<>();
    private static final Map<Thread, long[]> forks = new IdentityHashMap<>();
    private static final Map<Object, long[]> syncs = new IdentityHashMap<>();
    private static final Map<Object, Map<String, long[]>> volatiles = new IdentityHashMap<>();
    private static final Map<Object, Map<String, Location>> locations = new IdentityHashMap<>();
    private static final Map<Integer, Deque<Object>> held = new HashMap<>();
    private static final Set<String> races = new LinkedHashSet<>();

    /** The last write to one field of one object, and the reads since it. */
    private static final class Location {
        int writer = -1;
        long writeClock;
        String writeSite;
        final Map<Integer, Long> readClocks = new HashMap<>();
        final Map<Integer, String> readSites = new HashMap<>();
    }

    private Race() {
    }

    /**
     * Noise, for widening a window between two steps of your code: set by a test, threads it
     * accepts pause at random, up to a millisecond, at one in four of the accesses Race sees.
     */
    public static volatile java.util.function.Predicate<Thread> noisy;

    private static void noise() {
        java.util.function.Predicate<Thread> p = noisy;
        if (p != null && !Thread.holdsLock(GUARD) && p.test(Thread.currentThread())
                && java.util.concurrent.ThreadLocalRandom.current().nextInt(4) == 0) {
            java.util.concurrent.locks.LockSupport.parkNanos(java.util.concurrent.ThreadLocalRandom.current().nextLong(1_000_000));
        }
    }

    /** Forgets everything, before a scenario. */
    public static void reset() {
        synchronized (GUARD) {
            ids.clear();
            names.clear();
            clocks.clear();
            forks.clear();
            syncs.clear();
            volatiles.clear();
            locations.clear();
            held.clear();
            races.clear();
            noisy = null;
        }
    }

    /** The races found since the last reset, one line each. */
    public static List<String> races() {
        synchronized (GUARD) {
            return List.copyOf(races);
        }
    }

    // ---- field accesses

    public static void read(Object owner, String field, String site) {
        noise();
        synchronized (GUARD) {
            int t = me();
            long[] vc = clocks.get(t);
            Location loc = location(owner, field);
            if (loc.writer >= 0 && loc.writer != t && loc.writeClock > at(vc, loc.writer)) {
                report(field, "written in " + loc.writeSite + " by " + names.get(loc.writer), "read in " + site + " by " + names.get(t));
            }
            loc.readClocks.put(t, vc[t]);
            loc.readSites.put(t, site);
        }
    }

    public static void write(Object owner, String field, String site) {
        noise();
        synchronized (GUARD) {
            int t = me();
            long[] vc = clocks.get(t);
            Location loc = location(owner, field);
            if (loc.writer >= 0 && loc.writer != t && loc.writeClock > at(vc, loc.writer)) {
                report(field, "written in " + loc.writeSite + " by " + names.get(loc.writer), "written in " + site + " by " + names.get(t));
            }
            for (Map.Entry<Integer, Long> r : loc.readClocks.entrySet()) {
                int reader = r.getKey();
                if (reader != t && r.getValue() > at(vc, reader)) {
                    report(field, "read in " + loc.readSites.get(reader) + " by " + names.get(reader), "written in " + site + " by " + names.get(t));
                }
            }
            loc.writer = t;
            loc.writeClock = vc[t];
            loc.writeSite = site;
            loc.readClocks.clear();
            loc.readSites.clear();
        }
    }

    /**
     * A call that reads or writes a collection's contents. A thread-safe collection (from
     * java.util.concurrent, a synchronized wrapper) or one that can't change (List.of, an
     * unmodifiable view) orders itself, so it's left out.
     */
    public static void contents(Object collection, boolean write, String site) {
        noise();
        if (collection == null) {
            return;
        }
        String type = collection.getClass().getName();
        if (type.startsWith("java.util.concurrent.") || type.contains("$Synchronized")
                || type.contains("ImmutableCollections") || type.contains("$Unmodifiable")) {
            return;
        }
        String field = collection.getClass().getSimpleName() + " contents";
        if (write) {
            write(collection, field, site);
        } else {
            read(collection, field, site);
        }
    }

    /** A volatile read acquires what the last volatile write to the same field released. */
    public static void volatileRead(Object owner, String field) {
        noise();
        synchronized (GUARD) {
            int t = me();
            long[] from = volatiles.computeIfAbsent(owner, o -> new HashMap<>()).get(field);
            if (from != null) {
                clocks.set(t, join(clocks.get(t), from));
            }
        }
    }

    public static void volatileWrite(Object owner, String field) {
        noise();
        synchronized (GUARD) {
            int t = me();
            Map<String, long[]> fields = volatiles.computeIfAbsent(owner, o -> new HashMap<>());
            fields.put(field, join(fields.get(field), clocks.get(t)));
            tick(t);
        }
    }

    // ---- synchronization

    /** Entering a monitor, or anything else that acquires: see what its last release saw. */
    public static void acquire(Object sync) {
        noise();
        synchronized (GUARD) {
            int t = me();
            long[] from = syncs.get(sync);
            if (from != null) {
                clocks.set(t, join(clocks.get(t), from));
            }
        }
    }

    /** Leaving a monitor, or anything else that releases: publish what this thread has seen. */
    public static void release(Object sync) {
        noise();
        synchronized (GUARD) {
            int t = me();
            syncs.put(sync, join(syncs.get(sync), clocks.get(t)));
            tick(t);
        }
    }

    public static void locked(Object lock) {
        synchronized (GUARD) {
            acquire(lock);
            held.computeIfAbsent(me(), k -> new ArrayDeque<>()).push(lock);
        }
    }

    public static void triedLock(Object lock, boolean got) {
        if (got) {
            locked(lock);
        }
    }

    public static void unlocking(Object lock) {
        synchronized (GUARD) {
            release(lock);
            Deque<Object> mine = held.get(me());
            if (mine != null) {
                mine.removeFirstOccurrence(lock);
            }
        }
    }

    /** {@code Condition.await} lets go of the locks this thread holds, and takes them back on return. */
    public static void awaitBefore() {
        synchronized (GUARD) {
            for (Object lock : held.getOrDefault(me(), new ArrayDeque<>())) {
                release(lock);
            }
        }
    }

    public static void awaitAfter() {
        synchronized (GUARD) {
            for (Object lock : held.getOrDefault(me(), new ArrayDeque<>())) {
                acquire(lock);
            }
        }
    }

    /** Everything a thread did before {@code start} happens before everything the new thread does. */
    public static void starting(Thread child) {
        synchronized (GUARD) {
            int t = me();
            forks.put(child, clocks.get(t).clone());
            tick(t);
        }
    }

    /** Everything a thread did happens before {@code join} on it returns. */
    public static void joined(Thread child) {
        synchronized (GUARD) {
            int t = me();
            Integer id = ids.get(child);
            if (id != null) {
                clocks.set(t, join(clocks.get(t), clocks.get(id)));
            }
        }
    }

    // ---- vector clocks

    private static int me() {
        Thread thread = Thread.currentThread();
        Integer id = ids.get(thread);
        if (id == null) {
            id = names.size();
            ids.put(thread, id);
            names.add(thread.getName());
            long[] vc = new long[id + 1];
            long[] fork = forks.remove(thread);
            if (fork != null) {
                vc = join(vc, fork);
            }
            vc[id] = 1;
            clocks.add(vc);
        }
        return id;
    }

    private static void tick(int t) {
        long[] vc = clocks.get(t);
        if (vc.length <= t) {
            vc = java.util.Arrays.copyOf(vc, t + 1);
        }
        vc[t]++;
        clocks.set(t, vc);
    }

    private static long at(long[] vc, int thread) {
        return thread < vc.length ? vc[thread] : 0;
    }

    private static long[] join(long[] a, long[] b) {
        if (a == null) {
            return b == null ? new long[0] : b.clone();
        }
        if (b == null) {
            return a.clone();
        }
        long[] out = new long[Math.max(a.length, b.length)];
        for (int i = 0; i < out.length; i++) {
            out[i] = Math.max(at(a, i), at(b, i));
        }
        return out;
    }

    private static Location location(Object owner, String field) {
        return locations.computeIfAbsent(owner, o -> new HashMap<>()).computeIfAbsent(field, f -> new Location());
    }

    private static void report(String field, String first, String second) {
        races.add(field + ": " + first + ", and " + second + ", with nothing ordering them");
    }
}
