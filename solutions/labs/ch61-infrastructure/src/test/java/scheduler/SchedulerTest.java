package scheduler;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import racecheck.Scenario;

/**
 * Real time, measured with System.nanoTime. Every "not before" check is exact; every "soon after"
 * check allows hundreds of milliseconds, so a busy machine doesn't fail a correct scheduler.
 */
@Timeout(60)
class SchedulerTest {
    private static final long MS = 1_000_000;
    private final List<Scheduler> schedulers = new ArrayList<>();
    private final List<CountDownLatch> gates = new ArrayList<>();

    private Scheduler scheduler(int threads) {
        Scheduler s = new Scheduler(threads);
        schedulers.add(s);
        return s;
    }

    private CountDownLatch gate() {
        CountDownLatch gate = new CountDownLatch(1);
        gates.add(gate);
        return gate;
    }

    @AfterEach
    void stop() {
        gates.forEach(CountDownLatch::countDown);
        schedulers.forEach(Scheduler::shutdownNow);
    }

    private static Duration ms(long n) {
        return Duration.ofMillis(n);
    }

    private static void waitFor(CountDownLatch latch) {
        try {
            latch.await(30, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static void eventually(String what, BooleanSupplier condition) throws InterruptedException {
        long until = System.nanoTime() + 5_000 * MS;
        while (!condition.getAsBoolean()) {
            assertTrue(System.nanoTime() < until, what);
            Thread.sleep(5);
        }
    }

    /** Start and end times of each run, in nanoseconds since {@code zero}. */
    private static final class Runs {
        final long zero = System.nanoTime();
        final List<long[]> runs = new ArrayList<>();

        synchronized int start() {
            runs.add(new long[] {System.nanoTime() - zero, -1});
            return runs.size() - 1;
        }

        synchronized void end(int k) {
            runs.get(k)[1] = System.nanoTime() - zero;
        }

        synchronized int count() {
            return runs.size();
        }

        synchronized long startOf(int k) {
            return runs.get(k)[0];
        }

        synchronized long endOf(int k) {
            return runs.get(k)[1];
        }

        /** A task body that records its run and takes {@code millis} to do it. */
        Runnable taking(long millis) {
            return () -> {
                int k = start();
                sleep(millis);
                end(k);
            };
        }
    }

    private static void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    void aTaskRunsOnceNoSoonerThanItsDelay() throws Exception {
        Scheduler s = scheduler(2);
        CountDownLatch ran = new CountDownLatch(1);
        AtomicInteger runs = new AtomicInteger();
        AtomicReference<Long> at = new AtomicReference<>();
        long t0 = System.nanoTime();
        Task task = s.schedule(() -> {
            at.set(System.nanoTime() - t0);
            runs.incrementAndGet();
            ran.countDown();
        }, ms(150));
        assertEquals(1, s.pending());
        assertFalse(task.isDone());
        assertTrue(ran.await(5, TimeUnit.SECONDS), "the task never ran");
        assertTrue(at.get() >= 150 * MS, "ran " + at.get() / MS + " ms after scheduling, before its 150 ms delay");
        assertTrue(at.get() < 1150 * MS, "ran " + at.get() / MS + " ms after scheduling, long after its 150 ms delay");
        eventually("a one-shot task that ran isn't done", task::isDone);
        assertEquals(0, s.pending());
        Thread.sleep(200);
        assertEquals(1, runs.get(), "a one-shot task ran twice");

        CountDownLatch now = new CountDownLatch(1);
        s.schedule(now::countDown, Duration.ZERO);
        assertTrue(now.await(1, TimeUnit.SECONDS), "a task with no delay runs at once");
    }

    @Test
    void tasksStartInTheOrderTheyreDue() throws Exception {
        Scheduler s = scheduler(1);
        CountDownLatch gate = gate();
        List<String> order = new ArrayList<>();
        s.schedule(() -> waitFor(gate), Duration.ZERO);
        for (String[] t : new String[][] {{"C", "300"}, {"A", "100"}, {"B", "200"}, {"X", "0"}, {"Y", "0"}, {"Z", "0"}}) {
            s.schedule(() -> {
                synchronized (order) {
                    order.add(t[0]);
                }
            }, ms(Long.parseLong(t[1])));
        }
        Thread.sleep(400);
        gate.countDown();
        eventually("not every task ran", () -> {
            synchronized (order) {
                return order.size() == 6;
            }
        });
        assertEquals(List.of("X", "Y", "Z", "A", "B", "C"), order, "by due time, then by the order scheduled");
    }

    @Test
    void aNewEarlierTaskWakesAWaitingWorker() throws Exception {
        Scheduler s = scheduler(1);
        s.schedule(() -> { }, Duration.ofSeconds(30));
        Thread.sleep(100);
        CountDownLatch ran = new CountDownLatch(1);
        long t0 = System.nanoTime();
        AtomicReference<Long> at = new AtomicReference<>();
        s.schedule(() -> {
            at.set(System.nanoTime() - t0);
            ran.countDown();
        }, ms(100));
        assertTrue(ran.await(3, TimeUnit.SECONDS), "the worker waiting for a task due in 30 s never woke for one due in 100 ms");
        assertTrue(at.get() >= 100 * MS, "ran after " + at.get() / MS + " ms, before its delay");

        // Two idle workers, then a task that runs long and one due just after it: the second must
        // start when due, on the other worker, not when the first one's worker is free again.
        Scheduler two = scheduler(2);
        Thread.sleep(100);
        CountDownLatch longRun = gate();
        CountDownLatch second = new CountDownLatch(1);
        long t1 = System.nanoTime();
        two.schedule(() -> waitFor(longRun), ms(50));
        AtomicReference<Long> secondAt = new AtomicReference<>();
        two.schedule(() -> {
            secondAt.set(System.nanoTime() - t1);
            second.countDown();
        }, ms(60));
        boolean started = second.await(2, TimeUnit.SECONDS);
        longRun.countDown();
        assertTrue(started, "a task due at 60 ms waited for the busy worker while the other slept: when a task is added, "
            + "wake every worker that might take it, not just one");
    }

    @Test
    void aFixedRateTaskKeepsItsBeat() throws Exception {
        Scheduler s = scheduler(2);
        Runs r = new Runs();
        Task task = s.scheduleAtFixedRate(r.taking(60), Duration.ZERO, ms(100));
        eventually("a fixed-rate task stopped running", () -> r.count() >= 7);
        task.cancel();
        for (int k = 0; k < 7; k++) {
            assertTrue(r.startOf(k) >= k * 100 * MS, "run " + k + " started at " + r.startOf(k) / MS + " ms, before it was due at " + k * 100);
            if (k > 0) assertTrue(r.startOf(k) >= r.endOf(k - 1), "run " + k + " started before run " + (k - 1) + " ended");
        }
        assertTrue(r.startOf(6) < 850 * MS, "run 6 is due at 600 ms but started at " + r.startOf(6) / MS
                + " ms: is the next run timed from the end of the last one? That's fixed delay, not fixed rate");
    }

    @Test
    void aLateFixedRateRunMakesTheNextStartAtOnce() throws Exception {
        Scheduler s = scheduler(2);
        Runs r = new Runs();
        AtomicInteger n = new AtomicInteger();
        Task task = s.scheduleAtFixedRate(() -> {
            int k = r.start();
            sleep(n.getAndIncrement() == 0 ? 350 : 10);
            r.end(k);
        }, Duration.ZERO, ms(100));
        eventually("a fixed-rate task stopped running", () -> r.count() >= 5 && r.endOf(4) >= 0);
        task.cancel();
        assertTrue(r.startOf(1) - r.endOf(0) < 150 * MS, "run 1 was due at 100 ms, during run 0; it should start as run 0 ends, not "
                + (r.startOf(1) - r.endOf(0)) / MS + " ms later");
        assertTrue(r.startOf(3) < r.endOf(0) + 150 * MS, "runs 1 to 3 were all due by the time run 0 ended, at "
                + r.endOf(0) / MS + " ms, so they run back to back (none skipped, none timed from a late start); run 3 started at "
                + r.startOf(3) / MS);
        assertTrue(r.startOf(4) >= 400 * MS, "run 4 is due at 400 ms, and started at " + r.startOf(4) / MS);
        for (int k = 1; k < 5; k++) assertTrue(r.startOf(k) >= r.endOf(k - 1), "runs " + (k - 1) + " and " + k + " overlapped");
    }

    @Test
    void aFixedDelayTaskWaitsAfterEachRun() throws Exception {
        Scheduler s = scheduler(2);
        Runs r = new Runs();
        Task task = s.scheduleWithFixedDelay(r.taking(50), ms(20), ms(100));
        eventually("a fixed-delay task stopped running", () -> r.count() >= 4);
        task.cancel();
        assertTrue(r.startOf(0) >= 20 * MS);
        for (int k = 1; k < 4; k++) {
            long gap = r.startOf(k) - r.endOf(k - 1);
            assertTrue(gap >= 100 * MS, "run " + k + " started " + gap / MS + " ms after run " + (k - 1) + " ended, not 100");
        }
        CountDownLatch first = new CountDownLatch(1);
        s.scheduleWithFixedDelay(first::countDown, Duration.ZERO, Duration.ofSeconds(5));
        assertTrue(first.await(1, TimeUnit.SECONDS), "an initial delay of 0 means the first run starts at once, not after the delay");
    }

    @Test
    void aTaskThatFailsNeverStopsAWorker() throws Exception {
        Scheduler s = scheduler(1);
        s.schedule(() -> {
            throw new IllegalStateException("a one-shot task failed");
        }, Duration.ZERO);
        s.schedule(() -> {
            throw new AssertionError("an Error, not an exception");
        }, Duration.ZERO);
        AtomicInteger runs = new AtomicInteger();
        Task periodic = s.scheduleAtFixedRate(() -> {
            if (runs.incrementAndGet() == 3) throw new IllegalStateException("run 3 failed");
        }, ms(10), ms(20));
        s.schedule(() -> {
            long until = System.nanoTime() + 20 * MS;
            while (System.nanoTime() < until) Thread.onSpinWait();
            Thread.currentThread().interrupt();
        }, ms(150));
        AtomicBoolean interrupted = new AtomicBoolean(true);
        CountDownLatch later = new CountDownLatch(1);
        s.schedule(() -> {
            interrupted.set(Thread.currentThread().isInterrupted());
            later.countDown();
        }, ms(151));
        assertTrue(later.await(5, TimeUnit.SECONDS), "after tasks failed (one with an Error), and one interrupted its thread, the worker ran no more");
        assertFalse(interrupted.get(), "a task found the interrupt another task left on the worker thread");
        assertEquals(3, runs.get(), "a periodic task whose run failed must never run again");
        assertTrue(periodic.isDone());
        assertFalse(periodic.cancel(), "a task that failed is done, so cancel returns false");
        assertEquals(0, s.pending());
    }

    @Test
    void cancelStopsATask() throws Exception {
        Scheduler s = scheduler(2);
        AtomicInteger waitingRuns = new AtomicInteger();
        Task waiting = s.schedule(waitingRuns::incrementAndGet, ms(300));
        assertEquals(1, s.pending());
        assertTrue(waiting.cancel());
        assertEquals(0, s.pending(), "a canceled task leaves the queue at once");
        assertTrue(waiting.isDone());
        assertFalse(waiting.cancel(), "canceling twice");

        AtomicInteger selfRuns = new AtomicInteger();
        AtomicReference<Task> self = new AtomicReference<>();
        CountDownLatch scheduled = new CountDownLatch(1);
        self.set(s.scheduleAtFixedRate(() -> {
            waitFor(scheduled);
            if (selfRuns.incrementAndGet() == 3) self.get().cancel();
        }, Duration.ZERO, ms(20)));
        scheduled.countDown();

        CountDownLatch gate = gate();
        CountDownLatch inRun = new CountDownLatch(1);
        AtomicInteger blockedRuns = new AtomicInteger();
        Task blocked = s.scheduleWithFixedDelay(() -> {
            blockedRuns.incrementAndGet();
            inRun.countDown();
            waitFor(gate);
        }, Duration.ZERO, ms(10));
        assertTrue(inRun.await(5, TimeUnit.SECONDS));
        assertFalse(blocked.isDone(), "a periodic task in a run will run again: it isn't done");
        assertTrue(blocked.cancel(), "canceling a periodic task while it runs");
        assertTrue(blocked.isDone());

        CountDownLatch oneShot = new CountDownLatch(1);
        Task done = s.schedule(oneShot::countDown, Duration.ZERO);
        assertTrue(oneShot.await(5, TimeUnit.SECONDS), "with one of two workers busy, the other must run a task that's due");
        gate.countDown();
        eventually("a one-shot task that ran isn't done", done::isDone);
        assertFalse(done.cancel(), "a task that already ran can't be canceled");

        Thread.sleep(400);
        assertEquals(0, waitingRuns.get(), "a canceled task ran");
        assertEquals(3, selfRuns.get(), "a task that cancels itself in run 3 runs 3 times");
        assertEquals(1, blockedRuns.get(), "a periodic task canceled during a run ran again");
        assertEquals(0, s.pending());
    }

    @Test
    void pendingCountsTasksWaitingButNotRunsInProgress() throws Exception {
        Scheduler s = scheduler(1);
        CountDownLatch gate = gate();
        CountDownLatch inRun = new CountDownLatch(1);
        Task inProgress = s.schedule(() -> {
            inRun.countDown();
            waitFor(gate);
        }, Duration.ZERO);
        assertTrue(inRun.await(5, TimeUnit.SECONDS));
        assertEquals(0, s.pending(), "the task in progress isn't waiting");
        assertFalse(inProgress.isDone(), "a one-shot task in its run hasn't run yet: it isn't done");
        assertTrue(inProgress.cancel(), "so canceling it returns true");
        assertTrue(inProgress.isDone());
        s.schedule(() -> { }, Duration.ofSeconds(10));
        s.scheduleAtFixedRate(() -> { }, Duration.ofSeconds(10), ms(5));
        s.schedule(() -> { }, Duration.ZERO);
        assertEquals(3, s.pending(), "two tasks not yet due, and one due but with no worker free");
    }

    @Test
    void shutdownLetsOneShotTasksRunAndCancelsPeriodicOnes() throws Exception {
        Scheduler s = scheduler(2);
        CountDownLatch ran = new CountDownLatch(1);
        AtomicReference<Long> at = new AtomicReference<>();
        long t0 = System.nanoTime();
        Task oneShot = s.schedule(() -> {
            at.set(System.nanoTime() - t0);
            ran.countDown();
        }, ms(300));
        AtomicInteger periodicRuns = new AtomicInteger();
        Task periodic = s.scheduleAtFixedRate(periodicRuns::incrementAndGet, Duration.ZERO, Duration.ofSeconds(10));
        eventually("the periodic task's first run never finished", () -> periodicRuns.get() == 1 && s.pending() == 2);
        s.shutdown();
        assertTrue(periodic.isDone(), "shutdown cancels a periodic task waiting for its next run, at once");
        assertEquals(1, s.pending(), "only the one-shot task is left");
        assertThrows(RejectedExecutionException.class, () -> s.schedule(() -> { }, Duration.ZERO));
        assertThrows(RejectedExecutionException.class, () -> s.scheduleWithFixedDelay(() -> { }, Duration.ZERO, ms(1)));
        assertFalse(s.awaitTermination(ms(50)), "the one-shot task due at 300 ms hasn't run yet, so the workers can't have ended");
        assertTrue(ran.await(5, TimeUnit.SECONDS), "a one-shot task scheduled before shutdown never ran");
        assertTrue(at.get() >= 300 * MS, "it ran before it was due");
        assertTrue(s.awaitTermination(Duration.ofSeconds(5)), "the workers never ended once nothing was left");
        assertTrue(oneShot.isDone());
        assertEquals(1, periodicRuns.get(), "a periodic task ran after shutdown");

        Scheduler idle = scheduler(2);
        Thread.sleep(50);
        idle.shutdown();
        assertTrue(idle.awaitTermination(Duration.ofSeconds(2)), "no task was left, so the idle workers must end at shutdown");

        Scheduler busy = scheduler(2);
        CountDownLatch inRuns = new CountDownLatch(2);
        CountDownLatch first = gate(), second = gate();
        AtomicInteger busyRuns = new AtomicInteger();
        Task busyPeriodic = busy.scheduleAtFixedRate(() -> {
            busyRuns.incrementAndGet();
            inRuns.countDown();
            waitFor(first);
        }, Duration.ZERO, ms(10));
        busy.schedule(() -> {
            inRuns.countDown();
            waitFor(second);
        }, Duration.ZERO);
        assertTrue(inRuns.await(5, TimeUnit.SECONDS));
        busy.shutdown();
        assertTrue(busyPeriodic.isDone(), "at shutdown, a periodic task's run in progress is its last: it will never run again");
        assertFalse(busyPeriodic.cancel(), "and so it can't be canceled");
        Thread opener = new Thread(() -> {
            sleep(100);
            first.countDown();
            sleep(200);
            second.countDown();
        });
        opener.start();
        assertTrue(busy.awaitTermination(Duration.ofSeconds(5)),
                "both workers end, one 100 ms after shutdown and one 300 ms after: awaitTermination waits for the last, and the "
                + "periodic task's run in progress at shutdown must be its last");
        assertEquals(1, busyRuns.get());
        opener.join();
    }

    @Test
    void shutdownNowCancelsWaitingTasksAndInterruptsRuns() throws Exception {
        Scheduler s = scheduler(2);
        CountDownLatch inRun = new CountDownLatch(1);
        CountDownLatch interrupted = new CountDownLatch(1);
        s.schedule(() -> {
            inRun.countDown();
            try {
                Thread.sleep(30_000);
            } catch (InterruptedException e) {
                interrupted.countDown();
            }
        }, Duration.ZERO);
        AtomicInteger ran = new AtomicInteger();
        List<Task> waiting = List.of(
                s.schedule(ran::incrementAndGet, Duration.ofSeconds(1)),
                s.scheduleAtFixedRate(ran::incrementAndGet, Duration.ofSeconds(1), ms(10)),
                s.scheduleWithFixedDelay(ran::incrementAndGet, Duration.ofSeconds(1), ms(10)));
        assertTrue(inRun.await(5, TimeUnit.SECONDS));
        assertEquals(3, s.shutdownNow(), "three tasks were waiting");
        assertTrue(interrupted.await(5, TimeUnit.SECONDS), "the run in progress wasn't interrupted");
        assertTrue(s.awaitTermination(Duration.ofSeconds(5)), "the workers never ended");
        assertTrue(waiting.stream().allMatch(Task::isDone));
        Thread.sleep(1200);
        assertEquals(0, ran.get(), "a task canceled by shutdownNow ran");
        assertThrows(RejectedExecutionException.class, () -> s.schedule(() -> { }, Duration.ZERO));
    }

    @Test
    void badArgumentsAreRefused() {
        assertThrows(IllegalArgumentException.class, () -> new Scheduler(0));
        Scheduler s = scheduler(1);
        Runnable r = () -> { };
        assertThrows(IllegalArgumentException.class, () -> s.schedule(null, Duration.ZERO));
        assertThrows(IllegalArgumentException.class, () -> s.schedule(r, null));
        assertThrows(IllegalArgumentException.class, () -> s.schedule(r, ms(-1)));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAtFixedRate(r, Duration.ZERO, Duration.ZERO));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAtFixedRate(r, ms(-1), ms(10)));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleWithFixedDelay(r, Duration.ZERO, ms(-5)));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleWithFixedDelay(r, Duration.ZERO, Duration.ZERO));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleWithFixedDelay(null, Duration.ZERO, ms(5)));
        assertEquals(0, s.pending(), "a refused task was queued");
    }

    @Test
    void theRaceCheckFindsNothingUnordered() throws Exception {
        Scenario sc = new Scenario("scheduler", "Task");
        Object s = sc.load("scheduler.Scheduler").getConstructor(int.class).newInstance(2);
        CountDownLatch ran = new CountDownLatch(3);
        Task first = (Task) Scenario.call(s, "schedule", (Runnable) ran::countDown, Duration.ZERO);
        Task periodic = (Task) Scenario.call(s, "scheduleAtFixedRate", (Runnable) ran::countDown, ms(5), ms(5));
        AtomicReference<Task> fromOther = new AtomicReference<>();
        Thread other = Scenario.fork("another caller", () -> {
            fromOther.set((Task) Scenario.call(s, "schedule", (Runnable) () -> { }, Duration.ofSeconds(10)));
            Scenario.call(s, "pending");
        });
        Scenario.join(other);
        assertTrue(ran.await(5, TimeUnit.SECONDS), "the tasks never ran");
        first.isDone();
        periodic.isDone();
        fromOther.get().cancel();
        periodic.cancel();
        Scenario.call(s, "pending");
        AtomicReference<Throwable> refused = new AtomicReference<>();
        // Started before the shutdown, and ordered after it only by what the scheduler itself does.
        Thread late = Scenario.fork("late caller", () -> {
            sleep(150);
            try {
                Scenario.call(s, "schedule", (Runnable) () -> { }, Duration.ZERO);
            } catch (IllegalStateException e) {
                refused.set(e.getCause());
            }
        });
        Scenario.call(s, "shutdown");
        Scenario.join(late);
        assertTrue(refused.get() instanceof RejectedExecutionException, "scheduling after shutdown, from another thread: " + refused.get());
        assertTrue((Boolean) Scenario.call(s, "awaitTermination", Duration.ofSeconds(5)));

        // shutdownNow from another thread, while a task runs and others wait.
        Object s2 = sc.load("scheduler.Scheduler").getConstructor(int.class).newInstance(2);
        CountDownLatch running = new CountDownLatch(1);
        Scenario.call(s2, "schedule", (Runnable) () -> {
            running.countDown();
            sleep(2_000);
        }, Duration.ZERO);
        Task waiting = (Task) Scenario.call(s2, "schedule", (Runnable) () -> { }, Duration.ofSeconds(10));
        Scenario.call(s2, "scheduleWithFixedDelay", (Runnable) () -> { }, Duration.ofSeconds(10), ms(5));
        assertTrue(running.await(5, TimeUnit.SECONDS));
        Thread stopper = Scenario.fork("stopper", () -> Scenario.call(s2, "shutdownNow"));
        // Read the scheduler while the stopper runs: only the scheduler's lock can order these reads with its writes.
        for (int i = 0; i < 20; i++) {
            waiting.isDone();
            Scenario.call(s2, "pending");
        }
        Scenario.join(stopper);
        assertTrue((Boolean) Scenario.call(s2, "awaitTermination", Duration.ofSeconds(5)));
        Scenario.assertNoRaces("tasks scheduled and canceled from two threads while two workers run them, then a shutdown, "
            + "and a shutdownNow from another thread");
    }
}
