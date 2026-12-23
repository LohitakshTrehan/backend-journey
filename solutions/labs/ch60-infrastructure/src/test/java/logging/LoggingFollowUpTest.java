// learner: follow-up (Step 4)
package logging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import support.ManualClock;

@Timeout(60)
class LoggingFollowUpTest {
    private final ManualClock clock = new ManualClock("2027-08-02T09:00:00Z");
    private final List<Logging> opened = new ArrayList<>();

    private Logging logging() {
        Logging logging = new Logging(clock);
        logging.setLevel("", Level.DEBUG);
        opened.add(logging);
        return logging;
    }

    @AfterEach
    void closeAll() {
        opened.forEach(Logging::close);
    }

    /** Messages, with the notices as they are. */
    private static List<String> shown(Recorder r) {
        return r.lines().stream().map(l -> l.startsWith("[async]") ? l : l.substring(l.indexOf(" - ") + 3)).toList();
    }

    @Test
    void aFullQueueDropsDebugAndInfoAndSaysSoInTheirPlace() throws Exception {
        Logging logging = logging();
        Recorder out = new Recorder(true, 0);
        logging.addAppender(Logging.asyncDropping(out, 2));
        Logger log = logging.logger("app");
        log.info("1");
        assertTrue(out.held.await(5, TimeUnit.SECONDS));
        log.info("2");
        log.info("3");
        long start = System.nanoTime();
        log.info("4");
        log.debug("5");
        assertTrue(System.nanoTime() - start < 1_000_000_000L, "DEBUG and INFO lines waited for room");
        CountDownLatch warned = new CountDownLatch(1);
        Thread t = new Thread(() -> {
            log.warn("6");
            warned.countDown();
        });
        t.start();
        assertFalse(warned.await(300, TimeUnit.MILLISECONDS), "a WARN line must wait for room, not be dropped");
        out.release();
        assertTrue(warned.await(5, TimeUnit.SECONDS));
        long until = System.nanoTime() + 5_000_000_000L;
        while (out.lines().size() < 5 && System.nanoTime() < until) Thread.sleep(5);
        log.info("7");
        logging.close();
        assertEquals(List.of("1", "2", "3", "[async] dropped 2 lines", "6", "7"), shown(out));
        int notice = out.lines().indexOf("[async] dropped 2 lines");
        assertEquals(Level.WARN, out.levels.get(notice));

        // The notice goes before the next line queued, whatever its level, an INFO line included.
        Logging again = logging();
        Recorder out2 = new Recorder(true, 0);
        again.addAppender(Logging.asyncDropping(out2, 2));
        Logger log2 = again.logger("app");
        log2.info("1");
        assertTrue(out2.held.await(5, TimeUnit.SECONDS));
        for (String m : List.of("2", "3", "4", "5")) log2.info(m);
        out2.release();
        long until2 = System.nanoTime() + 5_000_000_000L;
        while (out2.lines().size() < 3 && System.nanoTime() < until2) Thread.sleep(5);
        log2.info("6");
        log2.warn("7");
        again.close();
        assertEquals(List.of("1", "2", "3", "[async] dropped 2 lines", "6", "7"), shown(out2),
                "the notice goes in place of the dropped lines, before the next line queued, even an INFO one");

        Logging ten = logging();
        Recorder slow = new Recorder(true, 0);
        ten.addAppender(Logging.asyncDropping(slow, 10));
        Logger tlog = ten.logger("app");
        tlog.info("1");
        assertTrue(slow.held.await(5, TimeUnit.SECONDS));
        for (int i = 2; i <= 12; i++) tlog.info(Integer.toString(i));
        slow.release();
        ten.close();
        List<String> expected = new ArrayList<>();
        for (int i = 1; i <= 11; i++) expected.add(Integer.toString(i));
        expected.add("[async] dropped 1 line");
        assertEquals(expected, shown(slow), "a queue of 10 holds 10 lines before it drops one: only a full queue drops");
    }

    @Test
    void linesDroppedAtTheEndAreReportedAtClose() throws Exception {
        Logging logging = logging();
        Recorder out = new Recorder(true, 50_000_000); // 50 ms a line: close must wait for the notice's append too
        logging.addAppender(Logging.asyncDropping(out, 1));
        Logger log = logging.logger("app");
        log.info("1");
        assertTrue(out.held.await(5, TimeUnit.SECONDS));
        log.info("2");
        log.debug("3");
        out.release();
        logging.close();
        assertEquals(List.of("1", "2", "[async] dropped 1 line"), shown(out));
        assertEquals(3, out.linesAtClose, "the notice is written before the target closes");
    }

    @Test
    void errorsAreNeverDropped() throws Exception {
        Logging logging = logging();
        Recorder out = new Recorder(true, 0);
        logging.addAppender(Logging.asyncDropping(out, 1));
        Logger log = logging.logger("app");
        log.error("1");
        assertTrue(out.held.await(5, TimeUnit.SECONDS));
        log.error("2");
        CountDownLatch done = new CountDownLatch(1);
        Thread t = new Thread(() -> {
            log.error("3");
            done.countDown();
        });
        t.start();
        assertFalse(done.await(300, TimeUnit.MILLISECONDS), "an ERROR line must wait for room");
        out.release();
        assertTrue(done.await(5, TimeUnit.SECONDS));
        logging.close();
        assertEquals(List.of("1", "2", "3"), shown(out));
    }

    @Test
    void underLoadEveryLineIsWrittenOrCounted() throws Exception {
        for (int round = 0; round < 3; round++) {
            Logging logging = logging();
            Recorder out = new Recorder(false, 20_000);
            logging.addAppender(Logging.asyncDropping(out, 16));
            List<Thread> threads = new ArrayList<>();
            for (int t = 0; t < 8; t++) {
                Logger log = logging.logger("t" + t);
                int id = t;
                threads.add(new Thread(() -> {
                    for (int i = 0; i < 2000; i++) log.info("{} {}", id, i);
                }));
            }
            threads.forEach(Thread::start);
            for (Thread t : threads) t.join(30_000);
            logging.close();
            long written = 0;
            long dropped = 0;
            int[] last = {-1, -1, -1, -1, -1, -1, -1, -1};
            List<String> lines = out.lines();
            for (int k = 0; k < lines.size(); k++) {
                String line = lines.get(k);
                if (line.startsWith("[async] dropped ")) {
                    assertEquals(Level.WARN, out.levels.get(k));
                    dropped += Long.parseLong(line.split(" ")[2]);
                    continue;
                }
                written++;
                String[] parts = line.substring(line.indexOf(" - ") + 3).split(" ");
                int t = Integer.parseInt(parts[0]);
                int i = Integer.parseInt(parts[1]);
                assertTrue(i > last[t], "round " + round + ": thread " + t + "'s lines out of order");
                last[t] = i;
            }
            assertTrue(dropped > 0, "round " + round + ": a slow target behind a queue of 16 should have dropped some lines");
            assertEquals(16_000, written + dropped, "round " + round + ": " + written + " written and " + dropped + " reported dropped");
        }
    }
}
