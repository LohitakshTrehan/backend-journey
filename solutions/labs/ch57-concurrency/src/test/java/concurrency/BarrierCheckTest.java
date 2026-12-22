package concurrency;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

/**
 * Step 6: checks, on any machine, that {@code offer} and {@code poll} each use an acquire load and
 * a release store. A stress test can't do this on x86: its processor never reorders two stores or
 * two loads, so code missing either one passes there and fails on an ARM Mac. This test reads the
 * compiled bytecode instead, with ASM, and lists the {@code VarHandle} calls in each method.
 */
class BarrierCheckTest {

    /** Loads at least as strong as acquire, and fences that order the loads before them. */
    private static final Set<String> ACQUIRE = Set.of("getAcquire", "getVolatile", "compareAndSet",
        "compareAndExchange", "compareAndExchangeAcquire", "getAndAdd", "getAndAddAcquire", "getAndSet",
        "getAndSetAcquire", "acquireFence", "fullFence", "loadLoadFence");
    /** Stores at least as strong as release, and fences that order the stores after them. */
    private static final Set<String> RELEASE = Set.of("setRelease", "setVolatile", "compareAndSet",
        "compareAndExchange", "compareAndExchangeRelease", "getAndAdd", "getAndAddRelease", "getAndSet",
        "getAndSetRelease", "releaseFence", "fullFence", "storeStoreFence");

    @Test
    void offerAndPollEachUseAnAcquireLoadAndAReleaseStore() throws IOException {
        Map<String, List<String>> calls = varHandleCalls();
        for (String method : List.of("offer", "poll")) {
            List<String> used = calls.getOrDefault(method, List.of());
            assertTrue(used.stream().anyMatch(ACQUIRE::contains), method + " reads the other side's index without an acquire"
                + " load, such as getAcquire: on ARM it may then read stale slot data. Its VarHandle calls: " + used);
            assertTrue(used.stream().anyMatch(RELEASE::contains), method + " publishes its index without a release"
                + " store, such as setRelease: on ARM the other side may see the index before the slot. Its VarHandle calls: " + used);
        }
    }

    /** The names of the VarHandle methods each method of SpscRing calls, in order. */
    static Map<String, List<String>> varHandleCalls() throws IOException {
        Map<String, List<String>> calls = new HashMap<>();
        try (InputStream in = SpscRing.class.getResourceAsStream("SpscRing.class")) {
            new ClassReader(in).accept(new ClassVisitor(Opcodes.ASM9) {
                @Override
                public MethodVisitor visitMethod(int access, String name, String descriptor, String signature,
                                                 String[] exceptions) {
                    List<String> used = calls.computeIfAbsent(name, n -> new ArrayList<>());
                    return new MethodVisitor(Opcodes.ASM9) {
                        @Override
                        public void visitMethodInsn(int opcode, String owner, String method, String desc, boolean itf) {
                            if (owner.equals("java/lang/invoke/VarHandle")) {
                                used.add(method);
                            }
                        }
                    };
                }
            }, 0);
        }
        return calls;
    }
}
