package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.extension.ExtendWith;
import org.pastalab.fray.junit.junit5.FrayTestExtension;
import org.pastalab.fray.junit.junit5.annotations.FrayTest;

/**
 * Fray runs each test many times, choosing a different order for the threads' steps each time,
 * and reports a failing schedule with a way to replay it. Run with {@code mvn test -Pfray}.
 */
@ExtendWith(FrayTestExtension.class)
class QueueFrayTest {

    /** Two consumers wait on a queue of one; a producer puts two items. Both must arrive once. */
    @FrayTest(iterations = 1000)
    void twoConsumersOneProducer() throws Exception {
        BoundedQueue<Integer> queue = new BoundedQueue<>(1);
        AtomicInteger sum = new AtomicInteger();
        Runnable consumer = () -> {
            try {
                sum.addAndGet(queue.take());
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        };
        Thread a = new Thread(consumer);
        Thread b = new Thread(consumer);
        a.start();
        b.start();
        queue.put(1);
        queue.put(2);
        a.join();
        b.join();
        assertEquals(3, sum.get());
    }

    /** Two producers and two consumers on a queue of one: every item arrives, none twice. */
    @FrayTest(iterations = 1000)
    void twoProducersTwoConsumers() throws Exception {
        BoundedQueue<Integer> queue = new BoundedQueue<>(1);
        AtomicInteger sum = new AtomicInteger();
        Thread[] threads = {
            new Thread(() -> put(queue, 1, 2)),
            new Thread(() -> put(queue, 4, 8)),
            new Thread(() -> take(queue, 2, sum)),
            new Thread(() -> take(queue, 2, sum)),
        };
        for (Thread thread : threads) {
            thread.start();
        }
        for (Thread thread : threads) {
            thread.join();
        }
        assertEquals(15, sum.get());
    }

    private static void put(BoundedQueue<Integer> queue, int... items) {
        try {
            for (int item : items) {
                queue.put(item);
            }
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static void take(BoundedQueue<Integer> queue, int count, AtomicInteger sum) {
        try {
            for (int i = 0; i < count; i++) {
                sum.addAndGet(queue.take());
            }
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }
}
