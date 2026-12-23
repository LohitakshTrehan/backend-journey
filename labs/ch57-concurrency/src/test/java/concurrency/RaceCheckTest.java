package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Predicate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * Data races, found by the memory model's rules rather than by luck. The lab's classes are
 * rewritten so that {@link Race} sees every field access and every synchronization (see
 * {@link RaceInstrument}); a field one thread wrote and another read with nothing ordering
 * them is a race, even when this machine happened to show the new value. That is how a missing
 * {@code volatile} or an unlocked read fails here every run, though HotSpot on x86 rarely shows it.
 * The tests wait for their own threads with plain {@code join}, which tells {@link Race} nothing,
 * so only the classes' own locks, volatiles and thread starts can order what they share.
 */
@Timeout(60)
class RaceCheckTest {

    // Each class with its nested classes, which must load beside it to reach its private members.
    private static final Predicate<String> LAB = name -> name.equals("concurrency.BoundedQueue")
        || name.startsWith("concurrency.BoundedQueue$") || name.startsWith("concurrency.WorkerPool")
        || name.startsWith("concurrency.Bank");

    private final ClassLoader loader = new Rewritten(LAB, next -> RaceInstrument.visitor(next, LAB));

    /** What the threads this test started threw; a test fails on the first. */
    private static final List<Throwable> FAILURES = new java.util.concurrent.CopyOnWriteArrayList<>();

    @BeforeEach
    void forget() {
        Race.reset();
        FAILURES.clear();
    }

    /** Waits for a thread this test started, and fails with what it threw, if it threw. */
    private static void finished(Thread thread) throws InterruptedException {
        thread.join(5_000);
        if (!FAILURES.isEmpty()) {
            throw new AssertionError(thread.getName() + " threw", FAILURES.get(0));
        }
    }

    /** Names the thread a test runs on, so a race report says "the test" rather than JUnit's name for it. */
    private static void named() {
        Thread.currentThread().setName("the test");
    }

    @Test
    void theQueuesSizeIsOrderedAfterAnotherThreadsPut() throws Exception {
        named();
        Class<?> type = loader.loadClass("concurrency.BoundedQueue");
        Object queue = type.getConstructor(int.class).newInstance(4);
        Thread putter = fork("putter", () -> call(type.getMethod("put", Object.class), queue, "a"));
        finished(putter);
        assertEquals(1, call(type.getMethod("size"), queue));
        assertNoRaces("BoundedQueue: read count under the lock, in size() too");
    }

    @Test
    void theBanksBalancesAreOrderedAfterAnotherThreadsTransfer() throws Exception {
        named();
        Class<?> type = loader.loadClass("concurrency.Bank");
        Object bank = type.getConstructor(int.class, long.class).newInstance(2, 100L);
        Thread mover = fork("mover", () -> call(type.getMethod("transfer", int.class, int.class, long.class), bank, 0, 1, 10L));
        finished(mover);
        assertEquals(110L, call(type.getMethod("balance", int.class), bank, 1));
        assertEquals(200L, call(type.getMethod("total"), bank));
        assertNoRaces("Bank: read a balance under its account's lock");
    }

    @Test
    void thePoolsFlagsAreOrderedForItsWorkers() throws Exception {
        named();
        Class<?> type = loader.loadClass("concurrency.WorkerPool");
        Class<?> rejection = loader.loadClass("concurrency.WorkerPool$Rejection");
        Object abort = rejection.getField("ABORT").get(null);
        Method submit = type.getMethod("submit", Callable.class);
        Method shutdown = type.getMethod("shutdown");
        Method shutdownNow = type.getMethod("shutdownNow");
        Method awaitTermination = type.getMethod("awaitTermination", Duration.class);
        Method isShutdown = type.getMethod("isShutdown");
        Method isTerminated = type.getMethod("isTerminated");

        Object pool = type.getConstructor(int.class, int.class, rejection).newInstance(2, 4, abort);
        Future<?> first = (Future<?>) call(submit, pool, (Callable<Object>) () -> 1);
        Future<?> second = (Future<?>) call(submit, pool, (Callable<Object>) () -> 2);
        assertEquals(1, first.get(5, TimeUnit.SECONDS));
        assertEquals(2, second.get(5, TimeUnit.SECONDS));
        // A submit after the workers took those two tasks from the queue: the futures tell Race nothing,
        // so only the queue's own lock can order this thread's look at the queue after the workers'.
        Future<?> third = (Future<?>) call(submit, pool, (Callable<Object>) () -> 3);
        assertEquals(3, third.get(5, TimeUnit.SECONDS));
        // A thread started before the shutdown asks whether the pool is shut down, once the test says it
        // returned. The test's flag tells Race nothing, so only the pool itself can order that question.
        AtomicReference<Object> seen = new AtomicReference<>();
        java.util.concurrent.atomic.AtomicBoolean returned = new java.util.concurrent.atomic.AtomicBoolean();
        Thread asker = fork("asker", () -> {
            while (!returned.get()) {
                Thread.sleep(1);
            }
            seen.set(call(isShutdown, pool));
        });
        call(shutdown, pool); // the idle workers must see this to exit
        returned.set(true);
        finished(asker);
        assertEquals(true, seen.get(), "isShutdown() said false after shutdown() returned");
        // Spinning on isTerminated, not awaitTermination, so only the pool's own state orders the workers' exits.
        long until = System.nanoTime() + 10_000_000_000L;
        while (!(Boolean) call(isTerminated, pool) && System.nanoTime() < until) {
            Thread.sleep(1);
        }
        assertEquals(true, call(isTerminated, pool), "the pool never terminated after shutdown");

        Object busy = type.getConstructor(int.class, int.class, rejection).newInstance(1, 4, abort);
        CountDownLatch running = new CountDownLatch(1);
        call(submit, busy, (Callable<Object>) () -> {
            running.countDown();
            Thread.sleep(20_000); // ends when shutdownNow interrupts it
            return null;
        });
        assertTrue(running.await(5, TimeUnit.SECONDS));
        call(shutdownNow, busy); // the busy worker must see this when its task ends
        assertEquals(true, call(awaitTermination, busy, Duration.ofSeconds(10)));
        assertNoRaces("WorkerPool and the BoundedQueue it uses: a field one thread writes and another reads needs the same "
            + "lock around both, or a volatile, or another happens-before edge (a latch, a thread start)");
    }

    private static void assertNoRaces(String advice) {
        List<String> found = Race.races();
        assertTrue(found.isEmpty(), advice + ". Races found:\n  " + String.join("\n  ", found));
    }

    /**
     * Starts a thread the way {@code Thread.start} orders it, so it sees what this thread did. What
     * it throws is kept, and {@link #finished} fails with it.
     */
    private static Thread fork(String name, ThrowingRunnable body) {
        Thread thread = new Thread(() -> {
            try {
                body.run();
            } catch (Throwable e) {
                FAILURES.add(e);
            }
        }, name);
        thread.setDaemon(true);
        Race.starting(thread);
        thread.start();
        return thread;
    }

    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    private static Object call(Method m, Object target, Object... args) throws Exception {
        try {
            return m.invoke(target, args);
        } catch (InvocationTargetException e) {
            if (e.getCause() instanceof Error error) {
                throw error;
            }
            throw (Exception) e.getCause();
        }
    }
}
