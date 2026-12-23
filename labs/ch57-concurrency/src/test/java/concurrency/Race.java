package concurrency;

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
    /** A view (keySet, values, an iterator, a sublist) to the collection it reads and writes. */
    private static final Map<Object, Object> views = new IdentityHashMap<>();
    /**
     * Per thread, the thread-safe objects whose call is in progress. Code such a call runs inside
     * itself (a compute function, a getDelay, a compareTo) runs under the object's own lock, so it
     * sees what was published to the object, and publishes what it does.
     */
    private static final Map<Integer, Deque<Object>> inside = new HashMap<>();
    /** A read or write lock of a ReentrantReadWriteLock to its pair of clocks and which half it is. */
    private static final Map<Object, Object[]> rwViews = new IdentityHashMap<>();
    private static final Map<Object, Object[]> rwPairs = new IdentityHashMap<>();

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

    /** Before a lock is taken: a pause, so the gap between two critical sections gets wider too. */
    public static void pause() {
        noise();
    }

    /**
     * A task handed to an executor: what the caller did happens before the task runs, and each run of
     * it happens before the next, as an executor promises.
     */
    public static Runnable handoff(Runnable task) {
        Object token = new Object();
        release(token);
        return () -> {
            acquire(token);
            try {
                task.run();
            } finally {
                release(token);
            }
        };
    }

    /** As {@link #handoff(Runnable)}, for a task that returns a value. */
    public static <V> java.util.concurrent.Callable<V> handoff(java.util.concurrent.Callable<V> task) {
        Object token = new Object();
        release(token);
        return () -> {
            acquire(token);
            try {
                return task.call();
            } finally {
                release(token);
            }
        };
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
            views.clear();
            inside.clear();
            rwViews.clear();
            rwPairs.clear();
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
            catchUp(t);
            vc = clocks.get(t);
            Location loc = location(owner, field);
            if (loc.writer >= 0 && loc.writer != t && loc.writeClock > at(vc, loc.writer)) {
                report(field, "written in " + loc.writeSite + " by " + names.get(loc.writer), "read in " + site + " by " + names.get(t));
            }
            loc.readClocks.put(t, vc[t]);
            loc.readSites.put(t, site);
            publishInside(t);
        }
    }

    public static void write(Object owner, String field, String site) {
        noise();
        synchronized (GUARD) {
            int t = me();
            long[] vc = clocks.get(t);
            catchUp(t);
            vc = clocks.get(t);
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
            publishInside(t);
        }
    }

    /**
     * A call that reads or writes a collection's contents, or a view of it (its keySet, an iterator).
     * A thread-safe collection (from java.util.concurrent, or a synchronized wrapper) orders itself:
     * the call releases before and acquires after ({@link #contentsDone}), as a lock would. One that
     * can't change (List.of, Map.copyOf) needs no ordering. Which it is depends on the object, not on
     * the type the code declared it with.
     */
    public static void contents(Object collection, boolean write, String site) {
        noise();
        if (collection == null) {
            return;
        }
        synchronized (GUARD) {
            Object c = canonical(collection);
            if (selfOrdering(c)) {
                enterFence(c);
                return;
            }
            if (immutable(c)) {
                return;
            }
            String field = c.getClass().getSimpleName() + " contents";
            if (write) {
                write(c, field, site);
            } else {
                read(c, field, site);
            }
        }
    }

    /** After a call on a collection: a thread-safe one's call acquires what earlier calls released. */
    public static void contentsDone(Object collection) {
        if (collection == null) {
            return;
        }
        synchronized (GUARD) {
            Object c = canonical(collection);
            if (selfOrdering(c)) {
                exitFence(c);
            }
        }
    }

    /** A call into a thread-safe object begins: it is ordered after the object's earlier calls. */
    public static void enterFence(Object sync) {
        noise();
        synchronized (GUARD) {
            release(sync);
            inside.computeIfAbsent(me(), k -> new ArrayDeque<>()).push(sync);
            acquire(sync);
        }
    }

    /** ... and ends: what its callbacks did is published to the object, and what others published is seen. */
    public static void exitFence(Object sync) {
        synchronized (GUARD) {
            Deque<Object> mine = inside.get(me());
            if (mine != null) {
                mine.removeFirstOccurrence(sync);
            }
            release(sync);
            acquire(sync);
        }
        noise(); // and a pause after it, too: between an atomic's get and its set, say
    }

    /** An access made inside such calls: as under each object's lock, it catches up first ... */
    private static void catchUp(int t) {
        Deque<Object> mine = inside.get(t);
        if (mine == null) {
            return;
        }
        for (Object sync : mine) {
            long[] from = syncs.get(sync);
            if (from != null) {
                clocks.set(t, join(clocks.get(t), from));
            }
        }
    }

    /** ... and publishes itself, as the object's lock would when the call releases it. */
    private static void publishInside(int t) {
        Deque<Object> mine = inside.get(t);
        if (mine == null || mine.isEmpty()) {
            return;
        }
        for (Object sync : mine) {
            syncs.put(sync, join(syncs.get(sync), clocks.get(t)));
        }
        tick(t);
    }

    /** A collection read whole by code Race can't see, such as a copy constructor or Map.copyOf. */
    public static void copied(Object collection, String site) {
        contents(collection, false, site);
        contentsDone(collection);
    }

    /** {@code view} reads and writes {@code backing}'s contents: a keySet, values, an iterator, a sublist. */
    public static void view(Object view, Object backing) {
        if (view == null || backing == null || view == backing) {
            return;
        }
        synchronized (GUARD) {
            views.put(view, canonical(backing));
        }
    }

    private static Object canonical(Object o) {
        Object c = o;
        for (Object next = views.get(c); next != null; next = views.get(c)) {
            c = next;
        }
        return c;
    }

    private static boolean selfOrdering(Object c) {
        String type = c.getClass().getName();
        return type.startsWith("java.util.concurrent.") || type.contains("$Synchronized");
    }

    private static boolean immutable(Object c) {
        String type = c.getClass().getName();
        return type.contains("ImmutableCollections") || type.equals("java.util.Collections$EmptyList")
                || type.equals("java.util.Collections$EmptyMap") || type.equals("java.util.Collections$EmptySet")
                || type.startsWith("java.util.Collections$Singleton");
    }

    // ---- array elements, one location each, as the memory model has them

    public static void elementRead(Object array, int index, String site) {
        read(array, element(array, index), site);
    }

    private static void elementWrite(Object array, int index, String site) {
        write(array, element(array, index), site);
    }

    private static String element(Object array, int index) {
        String type = array.getClass().getSimpleName();
        return type.substring(0, type.length() - 2) + "[" + index + "]";
    }

    public static void iastore(int[] a, int i, int v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
    }

    public static void lastore(long[] a, int i, long v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
    }

    public static void fastore(float[] a, int i, float v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
    }

    public static void dastore(double[] a, int i, double v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
    }

    public static void aastore(Object[] a, int i, Object v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
    }

    public static void bastore(Object a, int i, int v, String site) {
        if (a instanceof byte[] b) {
            b[i] = (byte) v;
        } else {
            ((boolean[]) a)[i] = (v & 1) != 0;
        }
        elementWrite(a, i, site);
    }

    public static void castore(char[] a, int i, char v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
    }

    public static void sastore(short[] a, int i, short v, String site) {
        a[i] = v;
        elementWrite(a, i, site);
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
            lockAcquire(lock);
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
            lockRelease(lock);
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
                lockRelease(lock);
            }
        }
    }

    public static void awaitAfter() {
        synchronized (GUARD) {
            for (Object lock : held.getOrDefault(me(), new ArrayDeque<>())) {
                lockAcquire(lock);
            }
        }
    }

    /**
     * {@code rw.readLock()} or {@code rw.writeLock()} returned {@code view}. A read lock sees what
     * the last write lock released, and a write lock sees that and what every read lock released;
     * two readers don't order each other, as in the memory model.
     */
    public static void rwView(Object view, Object rw, boolean write) {
        if (view == null || rw == null) {
            return;
        }
        synchronized (GUARD) {
            Object[] pair = rwPairs.computeIfAbsent(rw, k -> new Object[] {new Object(), new Object()});
            rwViews.put(view, new Object[] {pair, write});
        }
    }

    private static void lockAcquire(Object lock) {
        Object[] rw = rwViews.get(lock);
        if (rw == null) {
            acquire(lock);
            return;
        }
        Object[] pair = (Object[]) rw[0];
        acquire(pair[0]);
        if ((Boolean) rw[1]) {
            acquire(pair[1]);
        }
    }

    private static void lockRelease(Object lock) {
        Object[] rw = rwViews.get(lock);
        if (rw == null) {
            release(lock);
            return;
        }
        Object[] pair = (Object[]) rw[0];
        release((Boolean) rw[1] ? pair[0] : pair[1]);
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
