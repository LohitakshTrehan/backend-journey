package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.lang.ref.WeakReference;
import java.time.Duration;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** Step 1: the bounded blocking queue, alone and under many threads. */
@Timeout(30)
class QueueTest {

    @Test
    void itIsFirstInFirstOutWithAFixedCapacity() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(3);
        queue.put("a");
        queue.put("b");
        assertTrue(queue.offer("c", Duration.ZERO));
        assertEquals(3, queue.size());
        long start = System.nanoTime();
        assertFalse(queue.offer("d", Duration.ofMillis(100)));
        long waited = (System.nanoTime() - start) / 1_000_000;
        assertTrue(waited >= 90 && waited < 2_000, "offer waited " + waited + " ms for a 100 ms timeout");
        assertEquals("a", queue.take());
        assertTrue(queue.offer("d", Duration.ZERO));
        assertEquals(List.of("b", "c", "d"), List.of(queue.take(), queue.poll(Duration.ZERO), queue.take()));
        start = System.nanoTime();
        assertNull(queue.poll(Duration.ofMillis(100)));
        waited = (System.nanoTime() - start) / 1_000_000;
        assertTrue(waited >= 90 && waited < 2_000, "poll waited " + waited + " ms for a 100 ms timeout");
        assertThrows(IllegalArgumentException.class, () -> new BoundedQueue<String>(0));
        assertThrows(NullPointerException.class, () -> queue.put(null));
        assertThrows(NullPointerException.class, () -> queue.offer(null, Duration.ZERO));
        assertThrows(NullPointerException.class, () -> queue.offer(null, Duration.ofMillis(10)));
        assertEquals(0, queue.size());
    }

    @Test
    void putWaitsForRoomAndTakeWaitsForAnItem() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(1);
        queue.put("x");
        Thread putter = Threads.start("putter", () -> {
            try {
                queue.put("y");
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        });
        Threads.awaitWaiting(putter);
        assertEquals(1, queue.size());
        assertEquals("x", queue.take());
        putter.join(5_000);
        assertEquals("y", queue.take());

        AtomicReference<String> got = new AtomicReference<>();
        Thread taker = Threads.start("taker", () -> {
            try {
                got.set(queue.take());
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        });
        Threads.awaitWaiting(taker);
        assertNull(got.get());
        queue.put("z");
        taker.join(5_000);
        assertEquals("z", got.get());
    }

    @Test
    void anInterruptedWaiterThrowsAndLeavesTheQueueAsItWas() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(1);
        AtomicReference<Throwable> thrown = new AtomicReference<>();
        Thread taker = Threads.start("taker", () -> {
            try {
                queue.take();
            } catch (Throwable e) {
                thrown.set(e);
            }
        });
        Threads.awaitWaiting(taker);
        taker.interrupt();
        taker.join(5_000);
        assertTrue(thrown.get() instanceof InterruptedException, "take threw " + thrown.get());

        queue.put("full");
        Thread putter = Threads.start("putter", () -> {
            try {
                queue.put("more");
            } catch (Throwable e) {
                thrown.set(e);
            }
        });
        Threads.awaitWaiting(putter);
        putter.interrupt();
        putter.join(5_000);
        assertTrue(thrown.get() instanceof InterruptedException, "put threw " + thrown.get());
        assertEquals(1, queue.size());
        assertEquals("full", queue.take());
        assertNull(queue.poll(Duration.ZERO));
    }

    @Test
    void manyProducersAndConsumersLoseAndRepeatNothing() throws InterruptedException {
        int producers = 6;
        int perProducer = 20_000;
        BoundedQueue<Long> queue = new BoundedQueue<>(4);
        ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
        List<List<Long>> received = new ArrayList<>();
        List<Thread> threads = new ArrayList<>();
        for (int p = 0; p < producers; p++) {
            long base = p * 1_000_000L;
            threads.add(Threads.start("producer-" + p, () -> {
                try {
                    for (int i = 0; i < perProducer; i++) {
                        queue.put(base + i);
                    }
                } catch (Throwable e) {
                    errors.add(e);
                }
            }));
        }
        for (int c = 0; c < producers; c++) {
            List<Long> mine = new ArrayList<>();
            received.add(mine);
            threads.add(Threads.start("consumer-" + c, () -> {
                try {
                    for (int i = 0; i < perProducer; i++) {
                        mine.add(queue.take());
                    }
                } catch (Throwable e) {
                    errors.add(e);
                }
            }));
        }
        for (Thread thread : threads) {
            thread.join(20_000);
            if (thread.isAlive()) {
                fail(thread.getName() + " is still " + thread.getState() + " after 20 s: a lost wakeup leaves threads waiting with work to do");
            }
        }
        assertTrue(errors.isEmpty(), "errors: " + errors);
        boolean[] seen = new boolean[producers * perProducer];
        for (List<Long> mine : received) {
            long[] last = new long[producers];
            java.util.Arrays.fill(last, -1);
            for (long item : mine) {
                int p = (int) (item / 1_000_000L);
                int i = (int) (item % 1_000_000L);
                assertFalse(seen[p * perProducer + i], "item " + item + " was taken twice");
                seen[p * perProducer + i] = true;
                assertTrue(i > last[p], "a consumer got producer " + p + "'s items out of order: " + i + " after " + last[p]);
                last[p] = i;
            }
        }
        assertEquals(0, queue.size());
    }

    @Test
    void timedWaitsThrowWhenInterrupted() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(1);
        AtomicReference<Object> got = new AtomicReference<>();
        Thread poller = Threads.start("poller", () -> {
            try {
                got.set(queue.poll(Duration.ofSeconds(20)));
            } catch (Throwable e) {
                got.set(e);
            }
        });
        Threads.awaitWaiting(poller);
        poller.interrupt();
        poller.join(5_000);
        assertTrue(got.get() instanceof InterruptedException, "poll returned " + got.get());
        queue.put("full");
        Thread offerer = Threads.start("offerer", () -> {
            try {
                got.set(queue.offer("more", Duration.ofSeconds(20)));
            } catch (Throwable e) {
                got.set(e);
            }
        });
        Threads.awaitWaiting(offerer);
        offerer.interrupt();
        offerer.join(5_000);
        assertTrue(got.get() instanceof InterruptedException, "offer returned " + got.get());
        assertEquals(1, queue.size());
    }

    @Test
    void offerWakesATakerAndPollWakesAPutter() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(1);
        AtomicReference<String> got = new AtomicReference<>();
        Thread taker = Threads.start("taker", () -> {
            try {
                got.set(queue.take());
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        });
        Threads.awaitWaiting(taker);
        assertTrue(queue.offer("a", Duration.ZERO));
        taker.join(5_000);
        assertEquals("a", got.get(), "take didn't wake for an item added by offer");
        queue.put("x");
        Thread putter = Threads.start("putter", () -> {
            try {
                queue.put("y");
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        });
        Threads.awaitWaiting(putter);
        assertEquals("x", queue.poll(Duration.ZERO));
        putter.join(5_000);
        assertFalse(putter.isAlive(), "put didn't wake when poll made room");
    }

    @Test
    void aTimeoutOfAnyLengthWorks() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(1);
        Duration forever = ChronoUnit.FOREVER.getDuration();
        assertTrue(queue.offer("a", forever), "a timeout too long for a long of nanoseconds must still work");
        assertEquals("a", queue.poll(forever));
    }

    @Test
    void aTakenItemIsNotKeptAlive() throws InterruptedException {
        BoundedQueue<Object> queue = new BoundedQueue<>(2);
        WeakReference<Object> taken = handOut(queue, true);
        WeakReference<Object> polled = handOut(queue, false);
        for (int i = 0; i < 50 && (taken.get() != null || polled.get() != null); i++) {
            System.gc();
            Thread.sleep(20);
        }
        assertNull(taken.get(), "the queue still holds an item take() handed out: clear its slot");
        assertNull(polled.get(), "the queue still holds an item poll() handed out: clear its slot");
    }

    /** Puts an object only the queue refers to, takes or polls it back, and keeps a weak reference to it. */
    private static WeakReference<Object> handOut(BoundedQueue<Object> queue, boolean take) throws InterruptedException {
        Object item = new byte[1 << 20];
        queue.put(item);
        assertSame(item, take ? queue.take() : queue.poll(Duration.ZERO));
        return new WeakReference<>(item);
    }

    @Test
    void sizeSeesAnotherThreadsPut() throws InterruptedException {
        BoundedQueue<String> queue = new BoundedQueue<>(1);
        AtomicReference<String> outcome = new AtomicReference<>();
        Thread watcher = Threads.start("watcher", () -> {
            long deadline = System.nanoTime() + 3_000_000_000L;
            while (queue.size() == 0 && System.nanoTime() < deadline) {
                // Spin. The JIT compiles this loop, and may keep a copy of a count read without the lock.
            }
            outcome.set(System.nanoTime() < deadline ? "saw it" : "never saw it");
        });
        Thread.sleep(300);
        queue.put("x");
        watcher.join(5_000);
        assertEquals("saw it", outcome.get(),
            "size() never saw an item another thread put: read the count under the lock, which makes the JIT read it again");
    }
}
