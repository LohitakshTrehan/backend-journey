package concurrency;

import java.nio.ByteBuffer;

/** What the stress tests need from the ring's package: an in-memory ring and two messages. */
public final class Rings {

    /** 0x0102030405060708 as 8 big-endian bytes. */
    public static final byte[] MESSAGE = {1, 2, 3, 4, 5, 6, 7, 8};
    /** A different 8-byte message. */
    public static final byte[] OTHER = {9, 9, 9, 9, 9, 9, 9, 9};

    private Rings() {
    }

    public static SpscRing inMemory(int capacity, int slotSize) {
        return SpscRing.inMemory(capacity, slotSize);
    }

    /** -1 for no message; the message's 8 bytes as a long; or -2 minus the length of a message of another size. */
    public static long decode(byte[] message) {
        if (message == null) {
            return -1;
        }
        if (message.length != 8) {
            return -2 - message.length;
        }
        return ByteBuffer.wrap(message).getLong();
    }
}
