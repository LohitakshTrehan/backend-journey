package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

/**
 * Step 6: checks, on any machine, that offer and poll put an acquire and a release on the right
 * index, in the right place. A stress test can't check this on x86, whose processor never
 * reorders two stores or two loads: code missing either one passes there and may fail on an ARM
 * Mac. So this test rewrites SpscRing's compiled bytecode, with ASM, so that every VarHandle
 * access, fence and ByteBuffer access is recorded with its byte offset, runs a few offers and
 * polls, and checks the protocol on the recorded order: which index each acquire and release is
 * on, and where each sits relative to the slot's bytes.
 */
@Timeout(30)
class BarrierCheckTest {

    private static final Set<String> STRONG_READ = Set.of("getAcquire", "getVolatile", "compareAndSet",
        "weakCompareAndSet", "weakCompareAndSetAcquire", "compareAndExchange", "compareAndExchangeAcquire",
        "getAndAdd", "getAndAddAcquire", "getAndSet", "getAndSetAcquire");
    private static final Set<String> STRONG_WRITE = Set.of("setRelease", "setVolatile", "compareAndSet",
        "weakCompareAndSet", "weakCompareAndSetRelease", "compareAndExchange", "compareAndExchangeRelease",
        "getAndAdd", "getAndAddRelease", "getAndSet", "getAndSetRelease");

    @Test
    void offerAndPollPutAcquireAndReleaseOnTheRightIndexInTheRightPlace() throws Exception {
        Class<?> ring = new Loader(rewrite()).loadClass("concurrency.SpscRing");
        Method inMemory = ring.getDeclaredMethod("inMemory", int.class, int.class);
        inMemory.setAccessible(true);
        Object r = inMemory.invoke(null, 4, 32);
        Method offer = ring.getMethod("offer", byte[].class);
        Method poll = ring.getMethod("poll");
        List<String> problems = new ArrayList<>();
        // A few rounds, so the indexes wrap around. A ring that caches the other side's index may
        // skip reading it while the cache says there's room, so here a missing read is allowed.
        for (int round = 0; round < 6; round++) {
            offerAndCheck(offer, r, false, problems);
            pollAndCheck(poll, r, false, problems);
        }
        // Then fill the ring and empty it: now each side must read the other's index to see that
        // it moved, and that read must be an acquire.
        for (int i = 0; i < 4; i++) {
            offerAndCheck(offer, r, false, problems);
        }
        assertEquals(false, call(offer, r, new byte[] {9}), "a ring of 4 holds 4 messages");
        for (int i = 0; i < 4; i++) {
            pollAndCheck(poll, r, false, problems);
        }
        assertNull(call(poll, r), "the ring is empty again");
        offerAndCheck(offer, r, true, problems);
        pollAndCheck(poll, r, true, problems);
        assertTrue(problems.isEmpty(), String.join("\n", new LinkedHashSet<>(problems)));
    }

    private static void offerAndCheck(Method offer, Object ring, boolean mustRead, List<String> problems) throws Exception {
        Trace.EVENTS.clear();
        assertEquals(true, call(offer, ring, new byte[] {1, 2, 3, 4, 5, 6, 7, 8}), "offer refused a message with room for it");
        checkOffer(List.copyOf(Trace.EVENTS), mustRead, problems);
    }

    private static void pollAndCheck(Method poll, Object ring, boolean mustRead, List<String> problems) throws Exception {
        Trace.EVENTS.clear();
        assertNotNull(call(poll, ring), "poll found nothing in a ring with a message");
        checkPoll(List.copyOf(Trace.EVENTS), mustRead, problems);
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

    private static boolean isSlot(Trace.Event e) {
        return e.offset() >= SpscRing.SLOTS;
    }

    private static boolean reads(Trace.Event e, int offset) {
        return (e.kind() == 'R' || e.kind() == 'U') && e.offset() == offset;
    }

    private static boolean writes(Trace.Event e, int offset) {
        return (e.kind() == 'W' || e.kind() == 'U') && e.offset() == offset;
    }

    /** Index of the last event before `end` matching, or -1. */
    private static int last(List<Trace.Event> events, int end, Predicate<Trace.Event> p) {
        for (int i = end - 1; i >= 0; i--) {
            if (p.test(events.get(i))) {
                return i;
            }
        }
        return -1;
    }

    private static boolean fenceBetween(List<Trace.Event> events, int from, int to, Set<String> fences) {
        for (int i = from + 1; i < to; i++) {
            Trace.Event e = events.get(i);
            if (e.kind() == 'F' && fences.contains(e.mode())) {
                return true;
            }
        }
        return false;
    }

    static void checkOffer(List<Trace.Event> ev, boolean mustRead, List<String> problems) {
        String seen = " offer's accesses: " + ev;
        int firstSlotWrite = -1;
        int lastSlotWrite = -1;
        for (int i = 0; i < ev.size(); i++) {
            if (ev.get(i).kind() == 'W' && isSlot(ev.get(i))) {
                firstSlotWrite = firstSlotWrite < 0 ? i : firstSlotWrite;
                lastSlotWrite = i;
            }
        }
        if (firstSlotWrite < 0) {
            problems.add("offer wrote no slot that this check can see: write it with ByteBuffer's absolute put methods." + seen);
            return;
        }
        int head = last(ev, firstSlotWrite, e -> reads(e, SpscRing.HEAD));
        if (head < 0) {
            if (mustRead) {
                problems.add("offer reused a slot without reading the consumer's head to see that it moved." + seen);
            }
        } else if (!STRONG_READ.contains(ev.get(head).mode())
                && !fenceBetween(ev, head, firstSlotWrite, Set.of("acquireFence", "fullFence"))) {
            problems.add("offer's last read of head before it writes the slot is " + ev.get(head).mode()
                + ", not an acquire: the slot it overwrites may still be being read." + seen);
        }
        int early = last(ev, lastSlotWrite, e -> writes(e, SpscRing.TAIL));
        if (early >= 0) {
            problems.add("offer writes tail before it has written the whole slot: the consumer may read the slot "
                + "between that write and the last one, and get bytes not yet written." + seen);
        }
        int tail = last(ev, ev.size(), e -> writes(e, SpscRing.TAIL));
        if (tail < 0 || tail < lastSlotWrite) {
            problems.add("offer must publish tail after it writes the slot." + seen);
        } else if (!STRONG_WRITE.contains(ev.get(tail).mode())
                && !fenceBetween(ev, lastSlotWrite, tail, Set.of("releaseFence", "fullFence", "storeStoreFence"))) {
            problems.add("offer publishes tail with " + ev.get(tail).mode() + ", not a release after the slot's bytes." + seen);
        }
        if (ev.stream().anyMatch(e -> writes(e, SpscRing.HEAD))) {
            problems.add("offer writes head, which only the consumer may write." + seen);
        }
    }

    static void checkPoll(List<Trace.Event> ev, boolean mustRead, List<String> problems) {
        String seen = " poll's accesses: " + ev;
        int firstSlotRead = -1;
        int lastSlotRead = -1;
        for (int i = 0; i < ev.size(); i++) {
            if (ev.get(i).kind() == 'R' && isSlot(ev.get(i))) {
                firstSlotRead = firstSlotRead < 0 ? i : firstSlotRead;
                lastSlotRead = i;
            }
        }
        if (firstSlotRead < 0) {
            problems.add("poll read no slot that this check can see: read it with ByteBuffer's absolute get methods." + seen);
            return;
        }
        int tail = last(ev, firstSlotRead, e -> reads(e, SpscRing.TAIL));
        if (tail < 0) {
            if (mustRead) {
                problems.add("poll read a slot without reading the producer's tail to see that it moved." + seen);
            }
        } else if (!STRONG_READ.contains(ev.get(tail).mode())
                && !fenceBetween(ev, tail, firstSlotRead, Set.of("acquireFence", "fullFence", "loadLoadFence"))) {
            problems.add("poll's last read of tail before it reads the slot is " + ev.get(tail).mode()
                + ", not an acquire: it may read the slot's old bytes." + seen);
        }
        int early = last(ev, lastSlotRead, e -> writes(e, SpscRing.HEAD));
        if (early >= 0) {
            problems.add("poll writes head before it has read the whole slot: the producer may overwrite the slot "
                + "between that write and the last read." + seen);
        }
        int head = last(ev, ev.size(), e -> writes(e, SpscRing.HEAD));
        if (head < 0 || head < lastSlotRead) {
            problems.add("poll must publish head after it reads the slot." + seen);
        } else if (!STRONG_WRITE.contains(ev.get(head).mode())
                && !fenceBetween(ev, lastSlotRead, head, Set.of("releaseFence", "fullFence"))) {
            problems.add("poll publishes head with " + ev.get(head).mode()
                + ", not a release after its reads of the slot (storeStoreFence orders stores only)." + seen);
        }
        if (ev.stream().anyMatch(e -> writes(e, SpscRing.TAIL))) {
            problems.add("poll writes tail, which only the producer may write." + seen);
        }
    }

    /** SpscRing's bytecode with every VarHandle and ByteBuffer access sent through Trace. */
    static byte[] rewrite() throws IOException {
        byte[] original;
        try (InputStream in = SpscRing.class.getResourceAsStream("SpscRing.class")) {
            original = in.readAllBytes();
        }
        ClassReader reader = new ClassReader(original);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        reader.accept(new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String sig, String[] ex) {
                return new MethodVisitor(Opcodes.ASM9, super.visitMethod(access, name, desc, sig, ex)) {
                    @Override
                    public void visitMethodInsn(int op, String owner, String method, String d, boolean itf) {
                        String trace = "concurrency/Trace";
                        if (owner.equals("java/lang/invoke/VarHandle")) {
                            // a call whose result is discarded has a void descriptor: call the helper, then pop
                            String discard = null;
                            if (d.endsWith(")V") && !d.equals("()V") && !method.startsWith("set")) {
                                d = d.replace(")V", method.startsWith("getAnd") || method.startsWith("compareAndExchange") ? ")J" : ")Z");
                                discard = d.endsWith("J") ? "POP2" : "POP";
                            }
                            String helper = switch (d) {
                                case "(Ljava/nio/ByteBuffer;I)J" -> "read";
                                case "(Ljava/nio/ByteBuffer;IJ)V" -> "write";
                                case "(Ljava/nio/ByteBuffer;IJJ)Z" -> "cas";
                                case "(Ljava/nio/ByteBuffer;IJ)J" -> "rmw";
                                case "(Ljava/nio/ByteBuffer;IJJ)J" -> "cax";
                                case "()V" -> "fence";
                                default -> null;
                            };
                            if (helper != null) {
                                super.visitLdcInsn(method);
                                String params = d.substring(1, d.indexOf(')'));
                                String ret = d.substring(d.indexOf(')') + 1);
                                String hd = helper.equals("fence") ? "(Ljava/lang/String;)V"
                                    : "(Ljava/lang/invoke/VarHandle;" + params + "Ljava/lang/String;)" + ret;
                                super.visitMethodInsn(Opcodes.INVOKESTATIC, trace, helper, hd, false);
                                if (discard != null) {
                                    super.visitInsn(discard.equals("POP2") ? Opcodes.POP2 : Opcodes.POP);
                                }
                                return;
                            }
                        }
                        if ((owner.equals("java/nio/ByteBuffer") || owner.equals("java/nio/MappedByteBuffer"))
                                && Set.of("get", "put", "getInt", "putInt", "getLong", "putLong").contains(method)
                                && !d.startsWith("()Ljava/nio/ByteBuffer")) {
                            String params = d.substring(1, d.indexOf(')'));
                            String ret = d.substring(d.indexOf(')') + 1).replace("MappedByteBuffer", "ByteBuffer");
                            super.visitMethodInsn(Opcodes.INVOKESTATIC, trace, "bb_" + method,
                                "(Ljava/nio/ByteBuffer;" + params + ")" + ret, false);
                            return;
                        }
                        super.visitMethodInsn(op, owner, method, d, itf);
                    }
                };
            }
        }, 0);
        return writer.toByteArray();
    }

    /** Defines the rewritten SpscRing itself; everything else comes from the test's class loader. */
    private static final class Loader extends ClassLoader {
        private final byte[] ring;

        Loader(byte[] ring) {
            super(BarrierCheckTest.class.getClassLoader());
            this.ring = ring;
        }

        @Override
        protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
            if (name.equals("concurrency.SpscRing")) {
                synchronized (getClassLoadingLock(name)) {
                    Class<?> c = findLoadedClass(name);
                    if (c == null) {
                        c = defineClass(name, ring, 0, ring.length);
                    }
                    return c;
                }
            }
            return super.loadClass(name, resolve);
        }
    }
}
