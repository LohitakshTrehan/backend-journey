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

    private static final Predicate<String> LAB = name -> name.equals("concurrency.BoundedQueue")
        || name.startsWith("concurrency.WorkerPool") || name.startsWith("concurrency.Bank");

    private final ClassLoader loader = new Rewritten(LAB, next -> RaceInstrument.visitor(next, LAB));

    @BeforeEach
    void forget() {
        Race.reset();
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
        putter.join(5_000);
        assertEquals(1, call(type.getMethod("size"), queue));
        assertNoRaces("BoundedQueue: read count under the lock, in size() too");
    }

    @Test
    void theBanksBalancesAreOrderedAfterAnotherThreadsTransfer() throws Exception {
        named();
        Class<?> type = loader.loadClass("concurrency.Bank");
        Object bank = type.getConstructor(int.class, long.class).newInstance(2, 100L);
        Thread mover = fork("mover", () -> call(type.getMethod("transfer", int.class, int.class, long.class), bank, 0, 1, 10L));
        mover.join(5_000);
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

        Object pool = type.getConstructor(int.class, int.class, rejection).newInstance(2, 4, abort);
        Future<?> first = (Future<?>) call(submit, pool, (Callable<Object>) () -> 1);
        Future<?> second = (Future<?>) call(submit, pool, (Callable<Object>) () -> 2);
        assertEquals(1, first.get(5, TimeUnit.SECONDS));
        assertEquals(2, second.get(5, TimeUnit.SECONDS));
        call(shutdown, pool); // the idle workers must see this to exit
        assertEquals(true, call(awaitTermination, pool, Duration.ofSeconds(10)));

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
        assertNoRaces("WorkerPool: a flag the workers read without the pool's lock must be volatile");
    }

    private static void assertNoRaces(String advice) {
        List<String> found = Race.races();
        assertTrue(found.isEmpty(), advice + ". Races found:\n  " + String.join("\n  ", found));
    }

    /** Starts a thread the way {@code Thread.start} orders it, so it sees what this thread did. */
    private static Thread fork(String name, ThrowingRunnable body) {
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread thread = new Thread(() -> {
            try {
                body.run();
            } catch (Throwable e) {
                failure.set(e);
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
