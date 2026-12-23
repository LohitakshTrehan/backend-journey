package concurrency;

import java.lang.invoke.VarHandle;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * What BarrierTraceTest's rewritten SpscRing calls instead of the VarHandle and ByteBuffer
 * methods: each records the access (its mode and byte offset), then does it for real.
 */
public final class Trace {

    /** One memory access or fence, in the order the ring made them. */
    public record Event(char kind, String mode, int offset, int length) {
        @Override
        public String toString() {
            return kind == 'F' ? mode : kind + " " + mode + " @" + offset + (length > 8 ? "+" + length : "");
        }
    }

    public static final List<Event> EVENTS = new ArrayList<>();

    private Trace() {
    }

    /** Far more accesses than one offer or poll makes: a call that passes it is waiting in a loop. */
    static final int LIMIT = 10_000;

    private static void add(char kind, String mode, int offset, int length) {
        if (EVENTS.size() >= LIMIT) {
            throw new AssertionError("one call made more than " + LIMIT + " accesses, so it is waiting in a loop: offer "
                + "and poll never wait, they return false or null at once. The last accesses: "
                + EVENTS.subList(EVENTS.size() - 8, EVENTS.size()));
        }
        EVENTS.add(new Event(kind, mode, offset, length));
    }

    // VarHandle accesses on a long at a byte offset
    public static long read(VarHandle vh, ByteBuffer b, int i, String mode) {
        add('R', mode, i, 8);
        return switch (mode) {
            case "get" -> (long) vh.get(b, i);
            case "getOpaque" -> (long) vh.getOpaque(b, i);
            case "getAcquire" -> (long) vh.getAcquire(b, i);
            case "getVolatile" -> (long) vh.getVolatile(b, i);
            default -> throw new AssertionError(mode);
        };
    }

    public static void write(VarHandle vh, ByteBuffer b, int i, long v, String mode) {
        add('W', mode, i, 8);
        switch (mode) {
            case "set" -> vh.set(b, i, v);
            case "setOpaque" -> vh.setOpaque(b, i, v);
            case "setRelease" -> vh.setRelease(b, i, v);
            case "setVolatile" -> vh.setVolatile(b, i, v);
            default -> throw new AssertionError(mode);
        }
    }

    public static boolean cas(VarHandle vh, ByteBuffer b, int i, long expected, long v, String mode) {
        add('U', mode, i, 8);
        return switch (mode) {
            case "compareAndSet" -> vh.compareAndSet(b, i, expected, v);
            case "weakCompareAndSet" -> vh.weakCompareAndSet(b, i, expected, v);
            case "weakCompareAndSetPlain" -> vh.weakCompareAndSetPlain(b, i, expected, v);
            case "weakCompareAndSetAcquire" -> vh.weakCompareAndSetAcquire(b, i, expected, v);
            case "weakCompareAndSetRelease" -> vh.weakCompareAndSetRelease(b, i, expected, v);
            default -> throw new AssertionError(mode);
        };
    }

    public static long rmw(VarHandle vh, ByteBuffer b, int i, long v, String mode) {
        add('U', mode, i, 8);
        return switch (mode) {
            case "getAndAdd" -> (long) vh.getAndAdd(b, i, v);
            case "getAndAddAcquire" -> (long) vh.getAndAddAcquire(b, i, v);
            case "getAndAddRelease" -> (long) vh.getAndAddRelease(b, i, v);
            case "getAndSet" -> (long) vh.getAndSet(b, i, v);
            case "getAndSetAcquire" -> (long) vh.getAndSetAcquire(b, i, v);
            case "getAndSetRelease" -> (long) vh.getAndSetRelease(b, i, v);
            default -> throw new AssertionError(mode);
        };
    }

    public static long cax(VarHandle vh, ByteBuffer b, int i, long expected, long v, String mode) {
        add('U', mode, i, 8);
        return switch (mode) {
            case "compareAndExchange" -> (long) vh.compareAndExchange(b, i, expected, v);
            case "compareAndExchangeAcquire" -> (long) vh.compareAndExchangeAcquire(b, i, expected, v);
            case "compareAndExchangeRelease" -> (long) vh.compareAndExchangeRelease(b, i, expected, v);
            default -> throw new AssertionError(mode);
        };
    }

    public static void fence(String mode) {
        add('F', mode, -1, 0);
        switch (mode) {
            case "fullFence" -> VarHandle.fullFence();
            case "acquireFence" -> VarHandle.acquireFence();
            case "releaseFence" -> VarHandle.releaseFence();
            case "loadLoadFence" -> VarHandle.loadLoadFence();
            case "storeStoreFence" -> VarHandle.storeStoreFence();
            default -> throw new AssertionError(mode);
        }
    }

    // ByteBuffer's absolute and relative data accesses: plain
    public static int bb_getInt(ByteBuffer b, int i) { add('R', "data", i, 4); return b.getInt(i); }
    public static ByteBuffer bb_putInt(ByteBuffer b, int i, int v) { add('W', "data", i, 4); return b.putInt(i, v); }
    public static long bb_getLong(ByteBuffer b, int i) { add('R', "data", i, 8); return b.getLong(i); }
    public static ByteBuffer bb_putLong(ByteBuffer b, int i, long v) { add('W', "data", i, 8); return b.putLong(i, v); }
    public static byte bb_get(ByteBuffer b, int i) { add('R', "data", i, 1); return b.get(i); }
    public static ByteBuffer bb_put(ByteBuffer b, int i, byte v) { add('W', "data", i, 1); return b.put(i, v); }
    public static ByteBuffer bb_get(ByteBuffer b, int i, byte[] dst) { add('R', "data", i, dst.length); return b.get(i, dst); }
    public static ByteBuffer bb_put(ByteBuffer b, int i, byte[] src) { add('W', "data", i, src.length); return b.put(i, src); }
    public static ByteBuffer bb_get(ByteBuffer b, int i, byte[] dst, int off, int len) { add('R', "data", i, len); return b.get(i, dst, off, len); }
    public static ByteBuffer bb_put(ByteBuffer b, int i, byte[] src, int off, int len) { add('W', "data", i, len); return b.put(i, src, off, len); }
    public static ByteBuffer bb_get(ByteBuffer b, byte[] dst) { add('R', "data", b.position(), dst.length); return b.get(dst); }
    public static ByteBuffer bb_put(ByteBuffer b, byte[] src) { add('W', "data", b.position(), src.length); return b.put(src); }
    public static int bb_getInt(ByteBuffer b) { add('R', "data", b.position(), 4); return b.getInt(); }
    public static ByteBuffer bb_putInt(ByteBuffer b, int v) { add('W', "data", b.position(), 4); return b.putInt(v); }
}
