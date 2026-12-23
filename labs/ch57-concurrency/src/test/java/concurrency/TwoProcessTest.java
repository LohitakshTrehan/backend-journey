package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/**
 * Step 5: the same ring shared by two processes. The test creates the file and starts a second
 * JVM ({@link RingMain}) on it, with this JVM's own class path.
 */
@Timeout(120)
class TwoProcessTest {

    private static final long COUNT = 200_000;

    @TempDir
    Path dir;

    private final List<Process> children = new ArrayList<>();

    @AfterEach
    void killChildren() {
        for (Process child : children) {
            child.destroyForcibly();
        }
    }

    @Test
    void anotherProcessProducesAndThisOneConsumes() throws Exception {
        Path file = dir.resolve("ring");
        try (SpscRing ring = SpscRing.create(file, 256, 64)) {
            Process child = start("produce", file);
            for (long n = 0; n < COUNT; n++) {
                byte[] got;
                long waitedSince = System.nanoTime();
                while ((got = ring.poll()) == null) {
                    if (!child.isAlive() || System.nanoTime() - waitedSince > 30_000_000_000L) {
                        fail("no message " + n + " after 30 s; the producer " + (child.isAlive() ? "is running" : "exited with "
                            + child.exitValue() + ": " + output(child)));
                    }
                    Thread.onSpinWait();
                }
                String problem = RingMain.check(got, n);
                assertNull(problem, problem);
            }
            assertEquals("produced " + COUNT, finish(child));
            byte[] extra = ring.poll();
            assertNull(extra, "the producer sent more than " + COUNT + " messages: the next one was "
                + (extra == null ? "" : RingMain.check(extra, COUNT) == null ? "message " + COUNT : extra.length + " bytes"));
        }
    }

    @Test
    void thisProcessProducesAndAnotherOneConsumes() throws Exception {
        Path file = dir.resolve("ring");
        try (SpscRing ring = SpscRing.create(file, 256, 64)) {
            Process child = start("consume", file);
            for (long n = 0; n < COUNT; n++) {
                byte[] message = RingMain.message(n);
                long waitedSince = System.nanoTime();
                while (!ring.offer(message)) {
                    if (!child.isAlive() || System.nanoTime() - waitedSince > 30_000_000_000L) {
                        fail("no room for message " + n + " after 30 s; the consumer " + (child.isAlive() ? "is running"
                            : "exited with " + child.exitValue() + ": " + output(child)));
                    }
                    Thread.onSpinWait();
                }
            }
            assertEquals("consumed " + COUNT + " ok", finish(child));
            assertEquals(0, ring.size(), "the consumer said it took all " + COUNT + " messages, but some are still in the ring");
        }
    }

    private Process start(String mode, Path file) throws IOException {
        String java = ProcessHandle.current().info().command().orElse("java");
        Process child = new ProcessBuilder(java, "-cp", System.getProperty("java.class.path"), RingMain.class.getName(),
            mode, file.toString(), Long.toString(COUNT)).redirectErrorStream(true).start();
        children.add(child);
        return child;
    }

    private static String finish(Process child) throws Exception {
        if (!child.waitFor(60, TimeUnit.SECONDS)) {
            fail("the other process was still running after 60 s");
        }
        String out = output(child);
        assertEquals(0, child.exitValue(), "the other process exited with " + child.exitValue() + ": " + out);
        return out;
    }

    /** The child's last line of output; the JVM may print notes about its options before it. */
    private static String output(Process child) throws IOException {
        String[] lines = new String(child.getInputStream().readAllBytes(), StandardCharsets.UTF_8).strip().split("\n");
        return lines[lines.length - 1].strip();
    }
}
