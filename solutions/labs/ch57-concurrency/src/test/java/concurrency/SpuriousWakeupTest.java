package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * Step 1: the queue, with every wait waking early. Java allows a spurious wakeup, a return from
 * {@code await} with no signal; here every wait gets one at least every 10 ms (see
 * {@link Spurious}), so a wait that doesn't check its condition again, or a timed wait that
 * forgets the time it already spent, fails every run instead of once in a while.
 */
@Timeout(30)
class SpuriousWakeupTest {

    private final Class<?> queueClass;
    private final Constructor<?> create;
    private final Method put;
    private final Method take;
    private final Method offer;
    private final Method poll;
    private final Method size;

    SpuriousWakeupTest() throws Exception {
        // The queue with its nested classes, which must load beside it to reach its private members.
        ClassLoader loader = new Rewritten(name -> name.equals("concurrency.BoundedQueue")
            || name.startsWith("concurrency.BoundedQueue$"), Spurious::visitor);
        queueClass = loader.loadClass("concurrency.BoundedQueue");
        create = queueClass.getConstructor(int.class);
        put = queueClass.getMethod("put", Object.class);
        take = queueClass.getMethod("take");
        offer = queueClass.getMethod("offer", Object.class, Duration.class);
        poll = queueClass.getMethod("poll", Duration.class);
        size = queueClass.getMethod("size");
    }

    @Test
    void timedWaitsKeepTheirDeadlineThroughEarlyWakeups() throws Exception {
        Object full = create.newInstance(1);
        call(put, full, "x");
        long offerMs = timed("offer", () -> assertEquals(false, call(offer, full, "y", Duration.ofMillis(300))));
        assertTrue(offerMs >= 290, "offer gave up after " + offerMs + " ms of a 300 ms timeout");
        Object empty = create.newInstance(1);
        long pollMs = timed("poll", () -> assertEquals(null, call(poll, empty, Duration.ofMillis(300))));
        assertTrue(pollMs >= 290, "poll gave up after " + pollMs + " ms of a 300 ms timeout");

        // A waiter signaled before its deadline may run again only after it, as a thread the scheduler
        // leaves waiting may: the room or the item is there, so offer and poll must still succeed.
        ClassLoader lateLoader = new Rewritten(name -> name.equals("concurrency.BoundedQueue")
            || name.startsWith("concurrency.BoundedQueue$"), Spurious::lateVisitor);
        Class<?> late = lateLoader.loadClass("concurrency.BoundedQueue");
        Method lateOffer = late.getMethod("offer", Object.class, Duration.class);
        Method latePoll = late.getMethod("poll", Duration.class);
        Object fullLate = late.getConstructor(int.class).newInstance(1);
        late.getMethod("put", Object.class).invoke(fullLate, "x");
        AtomicReference<Object> offered = new AtomicReference<>();
        Thread offerer = Threads.start("late offerer", () -> offered.set(callQuietly(lateOffer, fullLate, "y", Duration.ofSeconds(1))));
        Threads.awaitWaiting(offerer);
        assertEquals("x", call(latePoll, fullLate, Duration.ZERO)); // well before the deadline
        offerer.join(5_000);
        assertEquals(true, offered.get(), "offer was woken with room in the queue but no time left, and gave up: when a wait "
            + "returns, check the queue again first, and give up only if it's still full");
        Object emptyLate = late.getConstructor(int.class).newInstance(1);
        AtomicReference<Object> polled = new AtomicReference<>("nothing yet");
        Thread poller = Threads.start("late poller", () -> polled.set(callQuietly(latePoll, emptyLate, Duration.ofSeconds(1))));
        Threads.awaitWaiting(poller);
        assertEquals(true, call(lateOffer, emptyLate, "z", Duration.ZERO));
        poller.join(5_000);
        assertEquals("z", polled.get(), "poll was woken with an item in the queue but no time left, and gave up: when a "
            + "wait returns, check the queue again first, and give up only if it's still empty");
    }

    @Test
    void untimedWaitsWaitThroughEarlyWakeups() throws Exception {
        Object queue = create.newInstance(1);
        AtomicReference<Object> taken = new AtomicReference<>("nothing yet");
        Thread taker = Threads.start("taker", () -> taken.set(callQuietly(take, queue)));
        Thread.sleep(200); // about 20 early wakeups
        assertTrue(taker.isAlive(), "take returned " + taken.get() + " from an empty queue after an early wakeup: "
            + "wait in a while loop, and check the queue again each time you wake");
        call(put, queue, "a");
        taker.join(5_000);
        assertEquals("a", taken.get());

        call(put, queue, "b");
        Thread putter = Threads.start("putter", () -> callQuietly(put, queue, "c"));
        Thread.sleep(200);
        assertTrue(putter.isAlive(), "put added to a full queue after an early wakeup (size " + call(size, queue)
            + " of 1): wait in a while loop, and check the queue again each time you wake");
        assertEquals("b", call(poll, queue, Duration.ZERO));
        putter.join(5_000);
        assertEquals(1, call(size, queue));
        assertEquals("c", call(poll, queue, Duration.ZERO));
    }

    /** Runs a call in a thread of its own, so a wait that never ends fails here instead of hanging. */
    private static long timed(String what, ThrowingRunnable body) throws Exception {
        AtomicReference<Throwable> failure = new AtomicReference<>();
        long start = System.nanoTime();
        Thread thread = Threads.start(what, () -> {
            try {
                body.run();
            } catch (Throwable e) {
                failure.set(e);
            }
        });
        thread.join(3_000);
        long ms = (System.nanoTime() - start) / 1_000_000;
        if (thread.isAlive()) {
            thread.interrupt();
            fail(what + " with a 300 ms timeout was still waiting after " + ms + " ms: each early wakeup started "
                + "the timeout over. Keep what awaitNanos returns, the time left, and wait only for that");
        }
        if (failure.get() instanceof Error error) {
            throw error;
        }
        if (failure.get() != null) {
            throw new AssertionError(what + " threw", failure.get());
        }
        assertTrue(ms < 1_500, what + " with a 300 ms timeout took " + ms + " ms: wait only for the time left");
        return ms;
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

    private static Object callQuietly(Method m, Object target, Object... args) {
        try {
            return call(m, target, args);
        } catch (InterruptedException e) {
            return "interrupted";
        } catch (Throwable e) {
            return "threw " + e;
        }
    }
}
