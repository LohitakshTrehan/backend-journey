// learner: follow-up (Step 8)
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
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(60)
class SchedulerFollowUpTest {
    private final List<Scheduler> schedulers = new ArrayList<>();
    private final List<String> events = new ArrayList<>();

    private Scheduler scheduler(int threads) {
        Scheduler s = new Scheduler(threads);
        schedulers.add(s);
        return s;
    }

    @AfterEach
    void stop() {
        schedulers.forEach(Scheduler::shutdownNow);
    }

    private Runnable step(String name, long millis) {
        return () -> {
            note(name + " start");
            try {
                Thread.sleep(millis);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            note(name + " end");
        };
    }

    private void note(String e) {
        synchronized (events) {
            events.add(e);
        }
    }

    private List<String> events() {
        synchronized (events) {
            return List.copyOf(events);
        }
    }

    private static void eventually(String what, BooleanSupplier condition) throws InterruptedException {
        long until = System.nanoTime() + 5_000_000_000L;
        while (!condition.getAsBoolean()) {
            assertTrue(System.nanoTime() < until, what);
            Thread.sleep(5);
        }
    }

    @Test
    void aTaskWaitsForEveryPrerequisite() throws Exception {
        Scheduler s = scheduler(4);
        Task export = s.schedule(step("export", 100), Duration.ofMillis(50));
        Task cleanup = s.schedule(step("cleanup", 50), Duration.ofMillis(200));
        Task report = s.scheduleAfter(step("report", 0), export, cleanup);
        assertEquals(3, s.pending(), "the report waits too, so it counts as pending");
        assertFalse(report.isDone());
        eventually("the report never ran", report::isDone);
        List<String> e = events();
        assertTrue(e.indexOf("report start") > e.indexOf("export end"), "the report started before the export ended: " + e);
        assertTrue(e.indexOf("report start") > e.indexOf("cleanup end"), "the report started before the cleanup ended: " + e);
        assertEquals(0, s.pending());

        Task slow = s.schedule(step("slow", 200), Duration.ZERO);
        eventually("the slow task never started", () -> events().contains("slow start"));
        Task tail = s.scheduleAfter(step("tail", 0), slow);
        eventually("the tail never ran", () -> tail.isDone() && slow.isDone());
        e = events();
        assertTrue(e.indexOf("tail start") > e.indexOf("slow end"), "a prerequisite in its run isn't done: the tail started before it ended: " + e);
    }

    @Test
    void aTaskWhosePrerequisitesHaveRunRunsAtOnce() throws Exception {
        Scheduler s = scheduler(2);
        Task done = s.schedule(() -> { }, Duration.ZERO);
        eventually("a one-shot task never finished", done::isDone);
        CountDownLatch ran = new CountDownLatch(1);
        s.scheduleAfter(ran::countDown, done, done);
        assertTrue(ran.await(1, TimeUnit.SECONDS), "every prerequisite had run, so it should run at once");
    }

    @Test
    void aFailedOrCancelledPrerequisiteCancelsTheChain() throws Exception {
        Scheduler s = scheduler(2);
        AtomicInteger ran = new AtomicInteger();
        Task fails = s.schedule(() -> {
            throw new IllegalStateException("the export failed");
        }, Duration.ofMillis(100));
        Task next = s.scheduleAfter(ran::incrementAndGet, fails);
        Task last = s.scheduleAfter(ran::incrementAndGet, next);
        eventually("a task whose prerequisite failed isn't done", () -> next.isDone() && last.isDone());
        assertFalse(next.cancel(), "it was canceled already");

        Task later = s.schedule(ran::incrementAndGet, Duration.ofSeconds(10));
        Task after = s.scheduleAfter(ran::incrementAndGet, later);
        Task afterThat = s.scheduleAfter(ran::incrementAndGet, after, next);
        assertTrue(afterThat.isDone(), "one of its prerequisites was canceled already: it's canceled at once");
        assertEquals(2, s.pending());
        assertTrue(later.cancel());
        assertTrue(after.isDone(), "canceling a prerequisite cancels the task waiting for it at once");
        assertEquals(0, s.pending());
        Task tooLate = s.scheduleAfter(ran::incrementAndGet, fails);
        assertTrue(tooLate.isDone(), "a prerequisite that failed already cancels it at once");

        Task soon = s.schedule(() -> { }, Duration.ofMillis(200));
        Task waiting = s.scheduleAfter(ran::incrementAndGet, soon);
        Task behind = s.scheduleAfter(ran::incrementAndGet, waiting);
        assertEquals(3, s.pending());
        assertTrue(waiting.cancel(), "a task waiting for its prerequisites can be canceled");
        assertEquals(1, s.pending(), "it leaves the count at once, and so does the task waiting for it");
        assertTrue(behind.isDone(), "canceling a waiting task cancels the tasks that wait for it");
        Thread.sleep(400);
        assertTrue(soon.isDone());
        assertEquals(0, ran.get(), "a task whose prerequisite failed or was canceled ran, or a canceled one ran when its prerequisite ended");

        // A prerequisite canceled while it runs: its run ends, but the task waiting for it is canceled at once.
        CountDownLatch inRun = new CountDownLatch(1), finish = new CountDownLatch(1);
        Task running = s.schedule(() -> {
            inRun.countDown();
            try {
                finish.await(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }, Duration.ZERO);
        Task dependent = s.scheduleAfter(ran::incrementAndGet, running);
        assertTrue(inRun.await(5, TimeUnit.SECONDS));
        assertTrue(running.cancel(), "a run in progress can be canceled");
        assertTrue(dependent.isDone(), "canceling a prerequisite while it runs cancels the task waiting for it at once");
        assertEquals(0, s.pending());
        finish.countDown();
        Thread.sleep(200);
        assertEquals(0, ran.get(), "the task waiting for a canceled prerequisite ran when its run ended");
    }

    @Test
    void aDiamondRunsItsLastTaskOnceAfterBothBranches() throws Exception {
        Scheduler s = scheduler(4);
        AtomicInteger finals = new AtomicInteger();
        Task a = s.schedule(step("a", 30), Duration.ZERO);
        Task b = s.scheduleAfter(step("b", 80), a);
        Task c = s.scheduleAfter(step("c", 20), a);
        Task d = s.scheduleAfter(() -> {
            note("d start");
            finals.incrementAndGet();
        }, b, c);
        eventually("the last task never ran", d::isDone);
        Thread.sleep(100);
        assertEquals(1, finals.get(), "the last task ran more than once");
        List<String> e = events();
        assertTrue(e.indexOf("b start") > e.indexOf("a end") && e.indexOf("c start") > e.indexOf("a end"), e.toString());
        assertTrue(e.indexOf("d start") > e.indexOf("b end") && e.indexOf("d start") > e.indexOf("c end"), e.toString());
    }

    @Test
    void tasksReleasedTogetherStartInTheOrderScheduled() throws Exception {
        Scheduler s = scheduler(1);
        Task first = s.schedule(step("first", 20), Duration.ofMillis(50));
        List<Task> after = new ArrayList<>();
        for (String name : new String[] {"b", "c", "d", "e"}) after.add(s.scheduleAfter(step(name, 0), first));
        eventually("the tasks never ran", () -> after.stream().allMatch(Task::isDone));
        assertEquals(List.of("first start", "first end", "b start", "b end", "c start", "c end", "d start", "d end", "e start", "e end"), events(),
                "released by one prerequisite's end, they're due at one moment: the one scheduled first starts first");
    }

    @Test
    void prerequisitesMustBeOneShotTasksOfThisScheduler() throws Exception {
        Scheduler s = scheduler(1);
        Scheduler other = scheduler(1);
        Task periodic = s.scheduleAtFixedRate(() -> { }, Duration.ofSeconds(10), Duration.ofSeconds(1));
        Task elsewhere = other.schedule(() -> { }, Duration.ofSeconds(10));
        Task fine = s.schedule(() -> { }, Duration.ofSeconds(10));
        Runnable r = () -> { };
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAfter(r));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAfter(r, (Task[]) null));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAfter(r, fine, null));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAfter(r, periodic));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAfter(r, elsewhere));
        assertThrows(IllegalArgumentException.class, () -> s.scheduleAfter(null, fine));
        assertEquals(2, s.pending(), "a refused task was counted");

        s.scheduleAfter(r, fine);
        assertEquals(3, s.shutdownNow(), "shutdownNow cancels a task waiting for its prerequisites, and counts it");
        assertThrows(RejectedExecutionException.class, () -> s.scheduleAfter(r, fine));
    }

    @Test
    void aWaitingTaskStillRunsAfterShutdown() throws Exception {
        Scheduler s = scheduler(2);
        CountDownLatch ran = new CountDownLatch(1);
        Task first = s.schedule(() -> { }, Duration.ofMillis(150));
        s.scheduleAfter(ran::countDown, first);
        s.shutdown();
        assertTrue(ran.await(5, TimeUnit.SECONDS), "a task waiting for a one-shot task must still run after shutdown");
        assertTrue(s.awaitTermination(Duration.ofSeconds(5)));
    }
}
