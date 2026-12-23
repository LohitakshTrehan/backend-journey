package concurrency;

import java.io.IOException;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.VarHandle;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.MappedByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

/**
 * A ring buffer for one producer and one consumer, which may be two different processes: its
 * memory is a file both map. Messages are byte arrays of at most {@code slotSize - 4} bytes.
 *
 * <p>The layout, in little-endian bytes:
 * <pre>
 *   0    magic, a long: "SPSCRNG1"
 *   8    capacity, an int: how many slots (a power of two)
 *   12   slotSize, an int: bytes per slot (a multiple of 8, at least 16)
 *   128  head, a long: how many messages the consumer has taken (only the consumer writes it)
 *   256  tail, a long: how many messages the producer has added (only the producer writes it)
 *   384  the slots: slot i holds a message's length (an int), then its bytes
 * </pre>
 * Head and tail sit 128 bytes apart, so each has a cache line of its own, even on an M1, whose
 * lines are 128 bytes: two cores writing the same line would slow each other (false sharing).
 *
 * <p>The protocol: the producer writes a message into slot {@code tail % capacity}, then
 * publishes {@code tail + 1} with a release store; the consumer reads tail with an acquire load,
 * then reads the message. The consumer publishes {@code head + 1} with a release store after it
 * has read the slot; the producer reads head with an acquire load before it reuses a slot.
 * Release and acquire make each side's writes before the store visible to the other side after
 * its load: without them, an ARM processor may let the consumer see the new tail before the
 * message, or let the producer overwrite a slot the consumer is still reading.
 */
public final class SpscRing implements AutoCloseable {

    static final long MAGIC = 0x31474E5243535053L;
    static final int HEAD = 128;
    static final int TAIL = 256;
    static final int SLOTS = 384;

    /** Reads and writes a long at a byte offset in the buffer, with any access mode, little-endian. */
    static final VarHandle LONGS = MethodHandles.byteBufferViewVarHandle(long[].class, ByteOrder.LITTLE_ENDIAN);

    private final ByteBuffer buffer;
    private final FileChannel channel;
    private final int capacity;
    private final int slotSize;

    private SpscRing(ByteBuffer buffer, FileChannel channel) {
        this.buffer = buffer.order(ByteOrder.LITTLE_ENDIAN);
        this.channel = channel;
        if (buffer.getLong(0) != MAGIC) {
            throw new IllegalArgumentException("not a ring buffer: no magic number");
        }
        this.capacity = buffer.getInt(8);
        this.slotSize = buffer.getInt(12);
        if (capacity < 1 || Integer.bitCount(capacity) != 1 || slotSize < 16 || slotSize % 8 != 0
                || buffer.capacity() < SLOTS + (long) capacity * slotSize) {
            throw new IllegalArgumentException("not a ring buffer: " + capacity + " slots of " + slotSize + " bytes in "
                + buffer.capacity() + " bytes");
        }
    }

    /** Creates a new, empty ring in a file, replacing what was there. */
    public static SpscRing create(Path file, int capacity, int slotSize) throws IOException {
        checkShape(capacity, slotSize);
        FileChannel channel = FileChannel.open(file, StandardOpenOption.CREATE, StandardOpenOption.READ,
            StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING);
        MappedByteBuffer map = channel.map(FileChannel.MapMode.READ_WRITE, 0, SLOTS + (long) capacity * slotSize);
        format(map, capacity, slotSize);
        map.force();
        return new SpscRing(map, channel);
    }

    /**
     * Opens a ring another process created. Throws {@link IllegalArgumentException} for a file that
     * doesn't hold one: no magic number, a header that breaks the layout's rules, or too few bytes.
     */
    public static SpscRing open(Path file) throws IOException {
        FileChannel channel = FileChannel.open(file, StandardOpenOption.READ, StandardOpenOption.WRITE);
        try {
            return new SpscRing(channel.map(FileChannel.MapMode.READ_WRITE, 0, channel.size()), channel);
        } catch (RuntimeException | IOException e) {
            channel.close();
            throw e;
        }
    }

    /** A ring over memory this process allocated, for tests that need no file. */
    static SpscRing inMemory(int capacity, int slotSize) {
        checkShape(capacity, slotSize);
        ByteBuffer buffer = ByteBuffer.allocateDirect(SLOTS + capacity * slotSize);
        format(buffer, capacity, slotSize);
        return new SpscRing(buffer, null);
    }

    private static void checkShape(int capacity, int slotSize) {
        if (capacity < 1 || Integer.bitCount(capacity) != 1) {
            throw new IllegalArgumentException("capacity must be a power of two: " + capacity);
        }
        if (slotSize < 16 || slotSize % 8 != 0) {
            throw new IllegalArgumentException("slotSize must be a multiple of 8, at least 16: " + slotSize);
        }
    }

    private static void format(ByteBuffer buffer, int capacity, int slotSize) {
        buffer.order(ByteOrder.LITTLE_ENDIAN);
        buffer.putLong(0, MAGIC);
        buffer.putInt(8, capacity);
        buffer.putInt(12, slotSize);
        buffer.putLong(HEAD, 0);
        buffer.putLong(TAIL, 0);
    }

    public int capacity() {
        return capacity;
    }

    /** The largest message a slot holds. */
    public int maxMessage() {
        return slotSize - 4;
    }

    /**
     * Adds a message if there's room; returns false when the ring is full. Call it from one
     * producer only. Throws {@link IllegalArgumentException} for a message longer than
     * {@link #maxMessage()}.
     */
    public boolean offer(byte[] message) {
        // learner: Step 5
        if (message.length > maxMessage()) {
            throw new IllegalArgumentException("message of " + message.length + " bytes; a slot holds " + maxMessage());
        }
        long tail = (long) LONGS.get(buffer, TAIL);
        long head = (long) LONGS.getAcquire(buffer, HEAD);
        if (tail - head == capacity) {
            return false;
        }
        int slot = SLOTS + (int) (tail & (capacity - 1)) * slotSize;
        buffer.putInt(slot, message.length);
        buffer.put(slot + 4, message);
        LONGS.setRelease(buffer, TAIL, tail + 1);
        return true;
    }

    /** Takes the oldest message, or returns null when the ring is empty. Call it from one consumer only. */
    public byte[] poll() {
        // learner: Step 5
        long head = (long) LONGS.get(buffer, HEAD);
        long tail = (long) LONGS.getAcquire(buffer, TAIL);
        if (head == tail) {
            return null;
        }
        int slot = SLOTS + (int) (head & (capacity - 1)) * slotSize;
        byte[] message = new byte[buffer.getInt(slot)];
        buffer.get(slot + 4, message);
        LONGS.setRelease(buffer, HEAD, head + 1);
        return message;
    }

    /** How many messages are waiting, as this side sees it right now. */
    public int size() {
        return (int) ((long) LONGS.getAcquire(buffer, TAIL) - (long) LONGS.getAcquire(buffer, HEAD));
    }

    /** Writes the mapped pages to the file on disk; only a crash of the whole machine needs it. */
    public void force() {
        if (buffer instanceof MappedByteBuffer map) {
            map.force();
        }
    }

    @Override
    public void close() throws IOException {
        if (channel != null) {
            channel.close();
        }
    }
}
