package concurrency;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** Step 5: the ring buffer in one process: order, wrap-around, a full ring, two threads, a file. */
@Timeout(60)
class RingTest {

    @TempDir
    Path dir;

    @Test
    void messagesComeOutInOrderAndTheRingWrapsAround() {
        SpscRing ring = SpscRing.inMemory(4, 32);
        assertEquals(28, ring.maxMessage());
        assertNull(ring.poll());
        for (int i = 0; i < 4; i++) {
            assertTrue(ring.offer(bytes("m" + i)));
        }
        assertFalse(ring.offer(bytes("m4")), "a ring of 4 is full after 4");
        assertEquals(4, ring.size());
        assertArrayEquals(bytes("m0"), ring.poll());
        assertTrue(ring.offer(bytes("m4")));
        for (int i = 1; i <= 4; i++) {
            assertArrayEquals(bytes("m" + i), ring.poll());
        }
        assertNull(ring.poll());
        for (int i = 0; i < 1_000; i++) {
            byte[] message = RingMain.message(i).length <= 28 ? RingMain.message(i) : bytes("x" + i);
            assertTrue(ring.offer(message));
            assertArrayEquals(message, ring.poll());
        }
        assertTrue(ring.offer(new byte[0]));
        assertArrayEquals(new byte[0], ring.poll());
        assertTrue(ring.offer(new byte[28]));
        assertThrows(IllegalArgumentException.class, () -> ring.offer(new byte[29]));
        assertThrows(IllegalArgumentException.class, () -> SpscRing.inMemory(3, 32));
        assertThrows(IllegalArgumentException.class, () -> SpscRing.inMemory(Integer.MIN_VALUE, 32), "one bit set, but not a capacity");
        assertThrows(IllegalArgumentException.class, () -> SpscRing.inMemory(4, 20));
    }

    @Test
    void aProducerThreadAndAConsumerThreadShareOneRing() throws InterruptedException {
        SpscRing ring = SpscRing.inMemory(64, 64);
        int count = 1_000_000;
        AtomicReference<String> problem = new AtomicReference<>();
        java.util.concurrent.atomic.AtomicLong through = new java.util.concurrent.atomic.AtomicLong();
        Thread producer = Threads.start("producer", () -> {
            try {
                for (long n = 0; n < count && problem.get() == null; n++) {
                    byte[] message = RingMain.message(n);
                    for (int spins = 1; !ring.offer(message) && problem.get() == null; spins++) {
                        pause(spins);
                    }
                }
            } catch (Throwable e) {
                problem.compareAndSet(null, "the producer threw " + e);
            }
        });
        Thread consumer = Threads.start("consumer", () -> {
            try {
                for (long n = 0; n < count && problem.get() == null; n++) {
                    byte[] got;
                    for (int spins = 1; (got = ring.poll()) == null && problem.get() == null; spins++) {
                        pause(spins);
                    }
                    String wrong = got == null ? null : RingMain.check(got, n);
                    if (wrong != null) {
                        problem.set(wrong);
                    }
                    through.lazySet(n + 1);
                }
            } catch (Throwable e) {
                problem.compareAndSet(null, "the consumer threw " + e);
            }
        });
        long deadline = System.nanoTime() + 40_000_000_000L; // one deadline for both, inside the class's 60 s
        producer.join(Math.max(1, (deadline - System.nanoTime()) / 1_000_000));
        consumer.join(Math.max(1, (deadline - System.nanoTime()) / 1_000_000));
        assertNull(problem.get(), problem.get());
        if (producer.isAlive() || consumer.isAlive()) {
            problem.set("stop");
            fail("still running after 40 s, with " + through.get() + " of " + count + " messages through (a stuck ring stops moving;"
                    + " a machine too busy to run both threads only slows down): producer " + producer.getState()
                    + ", consumer " + consumer.getState());
        }
        assertEquals(0, ring.size());
    }

    @Test
    void theRingLivesInItsFile() throws IOException {
        Path file = dir.resolve("ring");
        try (SpscRing ring = SpscRing.create(file, 8, 32)) {
            assertTrue(ring.offer(bytes("one")));
            assertTrue(ring.offer(bytes("two")));
            assertArrayEquals(bytes("one"), ring.poll());
            assertTrue(ring.offer(bytes("three")));
        }
        assertEquals(384 + 8 * 32, Files.size(file));
        try (SpscRing again = SpscRing.open(file)) {
            assertEquals(8, again.capacity());
            assertArrayEquals(bytes("two"), again.poll());
            assertArrayEquals(bytes("three"), again.poll());
            assertNull(again.poll());
        }
        Path other = dir.resolve("other");
        Files.write(other, new byte[1024]);
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> SpscRing.open(other));
        assertEquals("not a ring buffer: no magic number", e.getMessage());
        assertThrows(IllegalArgumentException.class, () -> SpscRing.create(other, Integer.MIN_VALUE, 32));
        assertThrows(IllegalArgumentException.class, () -> SpscRing.create(other, 4, 20));
        assertEquals(1024, Files.size(other), "create must check the shape before it touches the file");
        // A file with the magic number but a header that doesn't fit, or cut short: refused, not read past its end.
        Path cut = dir.resolve("cut");
        SpscRing.create(cut, 8, 32).close();
        try (FileChannel channel = FileChannel.open(cut, StandardOpenOption.WRITE)) {
            channel.truncate(384 + 7 * 32);
        }
        assertThrows(IllegalArgumentException.class, () -> SpscRing.open(cut));
        Path odd = dir.resolve("odd");
        SpscRing.create(odd, 8, 32).close();
        try (FileChannel channel = FileChannel.open(odd, StandardOpenOption.WRITE)) {
            channel.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(0, 6), 8);
        }
        assertThrows(IllegalArgumentException.class, () -> SpscRing.open(odd));
    }

    /**
     * What a waiting side does each time round: spin, and every 100th time let another thread run,
     * so the test also works with one CPU, where the other side runs only when this one stops.
     */
    private static void pause(int spins) {
        if (spins % 100 == 0) {
            Thread.yield();
        } else {
            Thread.onSpinWait();
        }
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    @Test
    void theCountersCanPassTwoToThe31And32() throws IOException {
        for (long start : new long[] {(1L << 31) - 5, (1L << 32) - 5}) {
            try (SpscRing ring = ringAt(start)) {
                long n = 0;
                for (int round = 0; round < 3; round++) {
                    for (int i = 0; i < 4; i++) {
                        assertTrue(ring.offer(new byte[] {(byte) (n + i)}));
                    }
                    assertFalse(ring.offer(new byte[1]), "full after 4, from " + start);
                    for (int i = 0; i < 4; i++) {
                        assertArrayEquals(new byte[] {(byte) (n + i)}, ring.poll(), "message " + (n + i) + " from " + start);
                    }
                    assertNull(ring.poll());
                    n += 4;
                }
            }
        }
    }

    @Test
    void longMessagesAndAReopenedProducer() throws IOException {
        Path file = dir.resolve("big");
        byte[] big = new byte[300];
        for (int i = 0; i < big.length; i++) {
            big[i] = (byte) (i * 7);
        }
        try (SpscRing ring = SpscRing.create(file, 2, 512)) {
            assertTrue(ring.offer(big));
            assertArrayEquals(big, ring.poll());
            assertTrue(ring.offer(new byte[] {1}));
        }
        try (SpscRing again = SpscRing.open(file)) {
            assertTrue(again.offer(new byte[] {2}), "a reopened producer continues from the file's tail");
            assertArrayEquals(new byte[] {1}, again.poll());
            assertArrayEquals(new byte[] {2}, again.poll());
            assertNull(again.poll());
        }
    }

    /** A ring of 4 slots whose counters start at {@code start}, as if that many messages had passed. */
    private SpscRing ringAt(long start) throws IOException {
        Path file = dir.resolve("ring-" + start);
        SpscRing.create(file, 4, 32).close();
        try (FileChannel channel = FileChannel.open(file, StandardOpenOption.WRITE)) {
            ByteBuffer counter = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
            counter.putLong(0, start);
            channel.write(counter, SpscRing.HEAD);
            counter.rewind();
            channel.write(counter, SpscRing.TAIL);
        }
        return SpscRing.open(file);
    }
}
