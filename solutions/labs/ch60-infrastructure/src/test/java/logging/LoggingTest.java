package logging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.InstantSource;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import racecheck.Race;
import racecheck.Scenario;
import support.ManualClock;

@Timeout(60)
class LoggingTest {
    private final ManualClock clock = new ManualClock("2027-08-02T09:00:00Z");
    private final List<Logging> opened = new ArrayList<>();

    private Logging logging() {
        Logging logging = new Logging(clock);
        opened.add(logging);
        return logging;
    }

    @AfterEach
    void closeAll() {
        opened.forEach(Logging::close);
    }

    @Test
    void linesAreFormattedWithTheTimeLevelThreadAndName() {
        Thread.currentThread().setName("web-1");
        Logging logging = logging();
        Recorder out = new Recorder();
        logging.addAppender(out);
        Logger log = logging.logger("app.db");
        log.info("user {} signed in from {}", 42, "home");
        log.warn("a {} b {}", 1);
        log.error("no arguments {}");
        log.info("left over", 1, 2);
        log.error("{}{}", null, "x");
        log.info("{} {}", "$1 {}", "\\");
        assertEquals(List.of(
                "2027-08-02T09:00:00Z INFO  [web-1] app.db - user 42 signed in from home",
                "2027-08-02T09:00:00Z WARN  [web-1] app.db - a 1 b {}",
                "2027-08-02T09:00:00Z ERROR [web-1] app.db - no arguments {}",
                "2027-08-02T09:00:00Z INFO  [web-1] app.db - left over",
                "2027-08-02T09:00:00Z ERROR [web-1] app.db - nullx",
                "2027-08-02T09:00:00Z INFO  [web-1] app.db - $1 {} \\"), out.lines(), "an argument's text goes in as it is");
        assertEquals(List.of(Level.INFO, Level.WARN, Level.ERROR, Level.INFO, Level.ERROR, Level.INFO), out.levels);
    }

    @Test
    void theSameNameGivesTheSameLogger() {
        Logging logging = logging();
        Logger a = logging.logger("app.db");
        assertSame(a, logging.logger("app.db"));
        assertEquals("app.db", a.name());
        assertNotEquals(a, logging.logger("app"));
        assertEquals("", logging.logger("").name());
    }

    @Test
    void levelsComeFromTheNearestNameAbove() {
        Logging logging = logging();
        Recorder out = new Recorder();
        logging.addAppender(out);
        Logger pool = logging.logger("app.db.pool");
        Logger db = logging.logger("app.db");
        Logger dbx = logging.logger("app.dbx");
        Logger other = logging.logger("other");

        pool.debug("1");
        pool.info("2");
        assertFalse(pool.isEnabled(Level.DEBUG), "the root is INFO until set");
        logging.setLevel("app", Level.WARN);
        db.info("3");
        db.warn("4");
        dbx.info("5");
        logging.setLevel("app.db", Level.DEBUG);
        pool.debug("6");
        dbx.info("7");
        assertTrue(pool.isEnabled(Level.DEBUG));
        assertFalse(dbx.isEnabled(Level.INFO), "app.dbx is below app, not below app.db");
        logging.setLevel("", Level.ERROR);
        other.warn("8");
        other.error("9");
        db.debug("10");
        assertEquals(List.of("2", "4", "6", "9", "10"), out.messages());
    }

    @Test
    void everyAppenderGetsEveryLineInOneOrder() {
        Logging logging = logging();
        Recorder first = new Recorder();
        Recorder second = new Recorder();
        logging.addAppender(first);
        logging.logger("a").info("before the second appender");
        logging.addAppender(second);
        logging.logger("a").warn("one");
        logging.logger("b").error("two");
        assertEquals(List.of("before the second appender", "one", "two"), first.messages());
        assertEquals(List.of("one", "two"), second.messages());
        assertEquals(List.of(Level.WARN, Level.ERROR), second.levels);
        List<String> calls = new ArrayList<>();
        logging.addAppender((level, line) -> calls.add("third"));
        logging.addAppender((level, line) -> calls.add("fourth"));
        logging.logger("c").info("three");
        assertEquals(List.of("third", "fourth"), calls, "each line goes to the appenders in the order they were added");
    }

    @Test
    void anAsyncAppenderWritesOnItsOwnThreadWithTheCallersTimeAndThread() throws Exception {
        Logging logging = logging();
        Recorder out = new Recorder(true, 0);
        logging.addAppender(Logging.async(out, 10));
        Logger log = logging.logger("app");
        Thread web1 = new Thread(() -> log.info("first"), "web-1");
        web1.start();
        web1.join();
        assertTrue(out.held.await(5, TimeUnit.SECONDS), "the writer thread never appended the first line");
        clock.advance(Duration.ofMinutes(1));
        Thread web2 = new Thread(() -> log.info("second"), "web-2");
        web2.start();
        web2.join();
        clock.advance(Duration.ofMinutes(1));
        out.release();
        logging.close();
        assertEquals(List.of(
                "2027-08-02T09:00:00Z INFO  [web-1] app - first",
                "2027-08-02T09:01:00Z INFO  [web-2] app - second"), out.lines(),
                "the time and the thread are the call's, taken before the line is queued");
        assertFalse(out.threads.contains("web-1") || out.threads.contains("web-2"), "the target is called on the writer's thread, not the caller's");
        assertEquals(1, out.threads.stream().distinct().count());
    }

    @Test
    void anAsyncAppenderWaitsWhenItsQueueIsFull() throws Exception {
        Logging logging = logging();
        Recorder out = new Recorder(true, 0);
        logging.addAppender(Logging.async(out, 2));
        Logger log = logging.logger("app");
        log.info("1");
        assertTrue(out.held.await(5, TimeUnit.SECONDS));
        log.info("2");
        log.info("3");
        CountDownLatch fourth = new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicBoolean stillInterrupted = new java.util.concurrent.atomic.AtomicBoolean();
        Thread t = new Thread(() -> {
            log.info("4");
            stillInterrupted.set(Thread.currentThread().isInterrupted());
            fourth.countDown();
        }, "web-4");
        t.start();
        assertFalse(fourth.await(300, TimeUnit.MILLISECONDS), "with the writer busy on 1 and 2 and 3 in a queue of 2, line 4 must wait for room");
        t.interrupt();
        assertFalse(fourth.await(100, TimeUnit.MILLISECONDS), "an interrupt doesn't end the wait: the line still goes");
        out.release();
        assertTrue(fourth.await(5, TimeUnit.SECONDS), "line 4 never got its room");
        assertTrue(stillInterrupted.get(), "the caller's interrupt was kept for it");
        logging.close();
        assertEquals(List.of("1", "2", "3", "4"), out.messages());

        Logging failing = logging();
        Recorder after = new Recorder();
        failing.addAppender(Logging.async((level, line) -> {
            if (line.endsWith("bad")) throw new IllegalStateException("the disk is full");
            if (line.endsWith("worse")) throw new AssertionError("the target ran out of something");
            after.append(level, line);
        }, 2));
        Logger flog = failing.logger("app");
        java.io.PrintStream err = System.err;
        java.io.ByteArrayOutputStream printed = new java.io.ByteArrayOutputStream();
        Thread caller = new Thread(() -> {
            for (String m : List.of("good", "bad", "next", "worse", "and", "more")) flog.info(m);
            failing.close();
        }, "web-5");
        caller.setDaemon(true);
        System.setErr(new java.io.PrintStream(printed, true, StandardCharsets.UTF_8));
        try {
            caller.start();
            caller.join(5_000);
        } finally {
            System.setErr(err);
        }
        assertFalse(caller.isAlive(), "the target threw on one line, and logging stopped: did the writer thread die, "
                + "leaving every later line waiting for room?");
        assertEquals(List.of("good", "next", "and", "more"), after.messages(),
                "a target that throws, an exception or an Error, loses that line, never the writer");
        String report = printed.toString(StandardCharsets.UTF_8);
        assertTrue(report.contains("the disk is full") && report.contains("the target ran out of something"),
                "each failure must be printed to System.err; it printed: " + report);
    }

    @Test
    void closeWritesEverythingThenClosesEachAppenderOnce() throws Exception {
        Logging logging = logging();
        Recorder slow = new Recorder(false, 200_000);
        Recorder sync = new Recorder();
        logging.addAppender(Logging.async(slow, 1000));
        logging.addAppender(sync);
        Logger log = logging.logger("app");
        for (int i = 0; i < 500; i++) log.info("{}", i);
        logging.close();
        List<String> expected = IntStream.range(0, 500).mapToObj(Integer::toString).toList();
        assertEquals(expected, slow.messages(), "close returns only when the queue is written");
        assertEquals(500, slow.linesAtClose, "the target is closed after its last line");
        assertEquals(1, slow.closes.get());
        assertEquals(1, sync.closes.get());
        logging.close();
        log.error("after close");
        assertEquals(1, slow.closes.get(), "closing twice closes nothing twice");
        assertEquals(500, sync.lines().size(), "lines logged after close are dropped");
        assertTrue(collectedOnceClosed(), "a closed Logging is still held, by its shutdown hook? close removes the hook");

        // Lines logged while close runs: none may reach an appender after it was closed. Noise on the
        // logging threads widens the moments between a check and the write.
        Scenario s = new Scenario("logging", "Level", "Appender", "Logger");
        Race.noisy = t -> t.getName().startsWith("logger-");
        java.util.concurrent.atomic.AtomicInteger late = new java.util.concurrent.atomic.AtomicInteger();
        try {
            for (int round = 0; round < 30; round++) {
                Object closing = s.load("logging.Logging").getConstructor(InstantSource.class).newInstance(clock);
                java.util.concurrent.atomic.AtomicBoolean shut = new java.util.concurrent.atomic.AtomicBoolean();
                Scenario.call(closing, "addAppender", (Appender) new Appender() {
                    @Override
                    public void append(Level level, String line) {
                        if (shut.get()) late.incrementAndGet();
                    }

                    @Override
                    public void close() {
                        shut.set(true);
                    }
                });
                Logger clog = (Logger) Scenario.call(closing, "logger", "app");
                java.util.concurrent.atomic.AtomicBoolean stop = new java.util.concurrent.atomic.AtomicBoolean();
                List<Thread> loggers = new ArrayList<>();
                for (int t = 0; t < 4; t++) {
                    Thread th = new Thread(() -> {
                        while (!stop.get()) clog.info("x");
                    }, "logger-" + t);
                    th.setDaemon(true);
                    th.start();
                    loggers.add(th);
                }
                Thread.sleep(5);
                Scenario.call(closing, "close");
                Thread.sleep(5);
                stop.set(true);
                for (Thread th : loggers) th.join(5_000);
            }
        } finally {
            Race.noisy = null;
        }
        assertEquals(0, late.get(), "lines reached an appender after close had closed it: check closed in the same "
                + "critical section that writes the line");
    }

    /** Closes a Logging nothing else holds, then waits for the garbage collector to take it. */
    private boolean collectedOnceClosed() throws InterruptedException {
        java.lang.ref.WeakReference<Logging> ref = closedLogging();
        long until = System.nanoTime() + 10_000_000_000L;
        while (ref.get() != null && System.nanoTime() < until) {
            System.gc();
            Thread.sleep(20);
        }
        return ref.get() == null;
    }

    private java.lang.ref.WeakReference<Logging> closedLogging() {
        Logging l = new Logging(clock);
        l.addAppender(Logging.async(new Recorder(), 4));
        l.logger("app").info("one line");
        l.close();
        return new java.lang.ref.WeakReference<>(l);
    }

    @Test
    void manyThreadsLoseNoLineAndKeepTheirOrder() throws Exception {
        Logging logging = logging();
        Recorder queued = new Recorder();
        Recorder direct = new Recorder();
        logging.addAppender(Logging.async(queued, 64));
        logging.addAppender(direct);
        List<Thread> threads = new ArrayList<>();
        for (int t = 0; t < 8; t++) {
            Logger log = logging.logger("t" + t);
            int id = t;
            threads.add(new Thread(() -> {
                for (int i = 0; i < 1000; i++) log.info("{} {}", id, i);
            }, "worker-" + t));
        }
        threads.forEach(Thread::start);
        for (Thread t : threads) t.join(30_000);
        logging.close();
        assertEquals(8000, queued.lines().size());
        assertEquals(direct.lines(), queued.lines(), "both appenders get the lines in one order");
        int[] next = new int[8];
        for (String m : queued.messages()) {
            String[] parts = m.split(" ");
            int t = Integer.parseInt(parts[0]);
            assertEquals(next[t]++, Integer.parseInt(parts[1]), "thread " + t + "'s lines out of order");
        }
        assertEquals(0, queued.overlaps.get() + direct.overlaps.get(), "an appender was called from two threads at once");
    }

    @Test
    void aProgramThatEndsWithoutClosingLosesNoLine() throws Exception {
        String java = ProcessHandle.current().info().command().orElse("java");
        Process child = new ProcessBuilder(java, "-cp", System.getProperty("java.class.path"), ExitMain.class.getName())
                .redirectErrorStream(true).start();
        List<String> out = new ArrayList<>();
        Thread reader = new Thread(() -> {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(child.getInputStream(), StandardCharsets.UTF_8))) {
                for (String line; (line = r.readLine()) != null; ) {
                    synchronized (out) {
                        out.add(line);
                    }
                }
            } catch (Exception e) {
                // the child is gone
            }
        });
        reader.start();
        try {
            if (!child.waitFor(30, TimeUnit.SECONDS)) {
                fail("the JVM was still running 30 s after main returned: a thread that isn't a daemon keeps it alive. Is the writer thread a daemon?");
            }
        } finally {
            child.destroyForcibly();
        }
        reader.join(5000);
        List<String> lines;
        synchronized (out) {
            lines = new ArrayList<>(out);
        }
        assertTrue(lines.contains("main returned"), "the program didn't run: " + lines);
        lines.remove("main returned");
        List<String> expected = IntStream.range(0, 300).mapToObj(i -> "line " + i).toList();
        List<String> other = lines.stream().filter(l -> !l.startsWith("line ") && !l.startsWith("Picked up ")).limit(20).toList();
        assertEquals(expected, lines.stream().filter(l -> l.startsWith("line ")).toList(),
                "lines still queued when main returned were lost: does Logging close itself in a shutdown hook?"
                        + (other.isEmpty() ? "" : " The program also printed: " + other));
    }

    @Test
    void badArgumentsAreRefused() {
        assertThrows(IllegalArgumentException.class, () -> new Logging(null));
        Logging logging = logging();
        assertThrows(IllegalArgumentException.class, () -> logging.logger(null));
        assertThrows(IllegalArgumentException.class, () -> logging.setLevel(null, Level.INFO));
        assertThrows(IllegalArgumentException.class, () -> logging.setLevel("app", null));
        assertThrows(IllegalArgumentException.class, () -> logging.addAppender(null));
        assertThrows(IllegalArgumentException.class, () -> Logging.async(null, 1));
        assertThrows(IllegalArgumentException.class, () -> Logging.async(new Recorder(), 0));
        assertThrows(IllegalArgumentException.class, () -> logging.logger("app").info(null));
        assertThrows(IllegalArgumentException.class, () -> logging.logger("app").log(null, "x"));
        assertThrows(IllegalArgumentException.class, () -> logging.logger("app").isEnabled(null));
        logging.setLevel("quiet", Level.ERROR);
        assertThrows(IllegalArgumentException.class, () -> logging.logger("quiet").debug(null),
                "a null message is refused at any level, even one that's off");
    }

    @Test
    void theRaceCheckFindsNothingUnordered() throws Exception {
        Scenario s = new Scenario("logging", "Level", "Appender", "Logger");
        Object logging = s.load("logging.Logging").getConstructor(InstantSource.class).newInstance(clock);
        List<String> seen = new ArrayList<>();
        Appender appender = (level, line) -> {
            Race.contents(seen, true, "the test's appender");
            seen.add(line);
        };
        Scenario.call(logging, "addAppender", appender);
        Logger log = (Logger) Scenario.call(logging, "logger", "app.db");
        log.info("from the test");
        // Three threads, each touching one structure, so nothing but that structure's own
        // ordering can order it for the test (Scenario.join tells the race check nothing).
        Thread worker = Scenario.fork("worker", () -> {
            log.info("from the worker");
            Scenario.call(logging, "addAppender", (Appender) (level, line) -> { });
        });
        Thread leveler = Scenario.fork("leveler", () -> Scenario.call(logging, "setLevel", "app", Level.WARN));
        Thread maker = Scenario.fork("maker", () -> Scenario.call(logging, "logger", "app.db.pool"));
        Scenario.join(worker);
        Scenario.join(leveler);
        Scenario.join(maker);
        log.info("after another thread set a level");
        ((Logger) Scenario.call(logging, "logger", "app.db.pool")).warn("a logger another thread made");
        log.warn("and a warning");
        // Started before close, and ordered after it only by what logging itself does.
        Thread late = Scenario.fork("late", () -> {
            try {
                Thread.sleep(150);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            log.error("after close: dropped");
        });
        Scenario.call(logging, "close");
        Scenario.join(late);

        // An async appender used from two threads, then closed.
        Class<?> loggingClass = s.load("logging.Logging");
        Object withAsync = loggingClass.getConstructor(InstantSource.class).newInstance(clock);
        List<String> written = new ArrayList<>();
        Appender target = (level, line) -> {
            Race.contents(written, true, "the test's appender");
            written.add(line);
        };
        Scenario.call(withAsync, "addAppender", Scenario.call(loggingClass, "async", target, 4));
        Logger alog = (Logger) Scenario.call(withAsync, "logger", "app");
        Thread second = Scenario.fork("second worker", () -> {
            for (int i = 0; i < 20; i++) alog.info("from the worker {}", i);
        });
        for (int i = 0; i < 20; i++) alog.info("from the test {}", i);
        Scenario.join(second);
        Scenario.call(withAsync, "close");
        Scenario.assertNoRaces("loggers, levels and appenders, an async one included, used from two threads");
    }
}
