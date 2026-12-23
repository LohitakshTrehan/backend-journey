package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicIntegerArray;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** Step 2: the thread pool: running, failing, rejecting and shutting down. */
@Timeout(30)
class PoolTest {

    private final List<WorkerPool> pools = new ArrayList<>();

    @AfterEach
    void stopEveryPool() throws InterruptedException {
        for (WorkerPool pool : pools) {
            pool.shutdownNow();
            pool.awaitTermination(Duration.ofSeconds(5));
        }
    }

    private WorkerPool pool(int threads, int capacity, WorkerPool.Rejection policy) {
        WorkerPool pool = new WorkerPool(threads, capacity, policy);
        pools.add(pool);
        return pool;
    }

    @Test
    void tasksRunOnTheWorkersAtTheSameTime() throws Exception {
        WorkerPool pool = pool(3, 10, WorkerPool.Rejection.ABORT);
        CountDownLatch allRunning = new CountDownLatch(3);
        Set<String> names = ConcurrentHashMap.newKeySet();
        List<Future<Integer>> futures = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            int n = i;
            futures.add(pool.submit(() -> {
                names.add(Thread.currentThread().getName());
                allRunning.countDown();
                assertTrue(allRunning.await(5, TimeUnit.SECONDS), "three tasks should run at once");
                return n * 10;
            }));
        }
        for (int i = 0; i < 3; i++) {
            assertEquals(i * 10, futures.get(i).get(5, TimeUnit.SECONDS));
        }
        assertEquals(Set.of("worker-1", "worker-2", "worker-3"), names);
        assertThrows(IllegalArgumentException.class, () -> new WorkerPool(0, 1, WorkerPool.Rejection.ABORT));
    }

    @Test
    void aTaskThatThrowsDoesNotKillItsWorker() throws Exception {
        WorkerPool pool = pool(1, 10, WorkerPool.Rejection.ABORT);
        Future<String> failing = pool.submit(() -> {
            throw new IllegalStateException("task failed");
        });
        ExecutionException e = assertThrows(ExecutionException.class, () -> failing.get(5, TimeUnit.SECONDS));
        assertEquals("task failed", e.getCause().getMessage());
        assertEquals("worker-1", pool.submit(() -> Thread.currentThread().getName()).get(5, TimeUnit.SECONDS));
    }

    @Test
    void aFullQueueIsHandledByThePolicy() throws Exception {
        for (WorkerPool.Rejection policy : WorkerPool.Rejection.values()) {
            WorkerPool pool = pool(1, 1, policy);
            CountDownLatch release = new CountDownLatch(1);
            CountDownLatch started = new CountDownLatch(1);
            pool.submit(() -> {
                started.countDown();
                return release.await(10, TimeUnit.SECONDS);
            });
            assertTrue(started.await(5, TimeUnit.SECONDS));
            Future<String> queued = pool.submit(() -> "queued");
            switch (policy) {
                case ABORT -> {
                    RejectedExecutionException e = assertThrows(RejectedExecutionException.class,
                        () -> pool.submit(() -> "extra"));
                    assertEquals("queue full", e.getMessage());
                }
                case CALLER_RUNS -> assertEquals(Thread.currentThread().getName(),
                    pool.submit(() -> Thread.currentThread().getName()).get(1, TimeUnit.SECONDS));
                case DISCARD -> {
                    AtomicBoolean ran = new AtomicBoolean();
                    Future<Boolean> dropped = pool.submit(() -> ran.getAndSet(true));
                    assertTrue(dropped.isCancelled());
                    release.countDown();
                    queued.get(5, TimeUnit.SECONDS);
                    assertFalse(ran.get());
                }
            }
            release.countDown();
            assertEquals("queued", queued.get(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void shutdownRefusesNewTasksAndFinishesQueuedOnes() throws Exception {
        WorkerPool pool = pool(2, 100, WorkerPool.Rejection.ABORT);
        AtomicInteger done = new AtomicInteger();
        for (int i = 0; i < 20; i++) {
            pool.submit(() -> {
                Thread.sleep(10);
                return done.incrementAndGet();
            });
        }
        pool.shutdown();
        assertTrue(pool.isShutdown());
        RejectedExecutionException e = assertThrows(RejectedExecutionException.class, () -> pool.submit(() -> 1));
        assertEquals("shut down", e.getMessage());
        assertTrue(pool.awaitTermination(Duration.ofSeconds(10)));
        assertTrue(pool.isTerminated());
        assertEquals(20, done.get());
    }

    @Test
    void shutdownNowInterruptsTheRunningTaskAndReturnsTheQueuedOnes() throws Exception {
        WorkerPool pool = pool(1, 10, WorkerPool.Rejection.ABORT);
        CountDownLatch started = new CountDownLatch(1);
        AtomicBoolean interrupted = new AtomicBoolean();
        AtomicInteger ran = new AtomicInteger();
        pool.submit(() -> {
            started.countDown();
            try {
                Thread.sleep(10_000);
            } catch (InterruptedException e) {
                interrupted.set(true);
            }
            return null;
        });
        assertTrue(started.await(5, TimeUnit.SECONDS));
        for (int i = 0; i < 5; i++) {
            pool.submit(ran::incrementAndGet);
        }
        List<Runnable> never = pool.shutdownNow();
        assertEquals(5, never.size());
        assertTrue(pool.awaitTermination(Duration.ofSeconds(5)), "the pool should stop within 5 s");
        assertTrue(interrupted.get(), "the running task was not interrupted");
        assertEquals(0, ran.get());
        assertThrows(RejectedExecutionException.class, () -> pool.submit(() -> 1));
    }

    @Test
    void awaitTerminationReturnsFalseWhileATaskStillRuns() throws Exception {
        WorkerPool pool = pool(1, 10, WorkerPool.Rejection.ABORT);
        CountDownLatch release = new CountDownLatch(1);
        pool.submit(() -> release.await(10, TimeUnit.SECONDS));
        pool.shutdown();
        assertFalse(pool.awaitTermination(Duration.ofMillis(100)));
        assertFalse(pool.isTerminated());
        release.countDown();
        assertTrue(pool.awaitTermination(Duration.ofSeconds(5)));
    }

    @Test
    void underLoadEveryTaskRunsExactlyOnce() throws Exception {
        WorkerPool pool = pool(4, 16, WorkerPool.Rejection.CALLER_RUNS);
        int submitters = 8;
        int perSubmitter = 5_000;
        AtomicIntegerArray runs = new AtomicIntegerArray(submitters * perSubmitter);
        List<Thread> threads = new ArrayList<>();
        for (int s = 0; s < submitters; s++) {
            int base = s * perSubmitter;
            threads.add(Threads.start("submitter-" + s, () -> {
                for (int i = 0; i < perSubmitter; i++) {
                    int id = base + i;
                    pool.submit(() -> runs.incrementAndGet(id));
                }
            }));
        }
        for (Thread thread : threads) {
            thread.join(20_000);
        }
        pool.shutdown();
        assertTrue(pool.awaitTermination(Duration.ofSeconds(10)));
        for (int i = 0; i < runs.length(); i++) {
            assertEquals(1, runs.get(i), "task " + i + " ran " + runs.get(i) + " times");
        }
    }

    @Test
    void callerRunsKeepsTheExceptionInTheFutureAndHoldsNoPoolLock() throws Exception {
        WorkerPool pool = pool(1, 1, WorkerPool.Rejection.CALLER_RUNS);
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        pool.submit(() -> {
            started.countDown();
            return release.await(20, TimeUnit.SECONDS);
        });
        assertTrue(started.await(5, TimeUnit.SECONDS));
        pool.submit(() -> "queued");
        Future<Object> failing = pool.submit(() -> {
            throw new IllegalStateException("caller ran it");
        });
        ExecutionException e = assertThrows(ExecutionException.class, () -> failing.get(1, TimeUnit.SECONDS));
        assertEquals("caller ran it", e.getCause().getMessage());
        // A caller running a slow task must not hold the lock shutdown takes.
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        Thread caller = Threads.start("caller", () -> pool.submit(() -> {
            inside.countDown();
            return finish.await(20, TimeUnit.SECONDS);
        }));
        assertTrue(inside.await(5, TimeUnit.SECONDS));
        Thread stopper = Threads.start("stopper", pool::shutdown);
        stopper.join(2_000);
        boolean blocked = stopper.isAlive();
        finish.countDown();
        release.countDown();
        caller.join(5_000);
        assertFalse(blocked, "shutdown() waited for a task the caller was running");
    }

    @Test
    void awaitTerminationHonorsAFractionOfASecond() throws Exception {
        WorkerPool pool = pool(1, 1, WorkerPool.Rejection.ABORT);
        pool.submit(() -> {
            Thread.sleep(100);
            return null;
        });
        pool.shutdown();
        assertTrue(pool.awaitTermination(Duration.ofMillis(900)), "the last task ended after 100 ms");
        assertTrue(pool.awaitTermination(ChronoUnit.FOREVER.getDuration()), "any timeout, however long, must work");
    }

    @Test
    void anInterruptedIdleWorkerKeepsWorking() throws Exception {
        WorkerPool pool = pool(1, 4, WorkerPool.Rejection.ABORT);
        Thread worker = pool.submit(Thread::currentThread).get(5, TimeUnit.SECONDS);
        Threads.awaitWaiting(worker);
        worker.interrupt(); // a stray interrupt, not a shutdownNow
        try {
            assertEquals("ran", pool.submit(() -> "ran").get(5, TimeUnit.SECONDS));
        } catch (TimeoutException e) {
            throw new AssertionError("an idle worker that was interrupted stopped taking tasks: only a stopped or "
                + "drained pool may end a worker", e);
        }
    }

    @Test
    void isTerminatedWaitsForEveryRunningTask() throws Exception {
        WorkerPool pool = pool(2, 4, WorkerPool.Rejection.ABORT);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        pool.submit(() -> {
            started.countDown();
            return release.await(20, TimeUnit.SECONDS);
        });
        assertTrue(started.await(5, TimeUnit.SECONDS));
        Thread idle = pool.submit(Thread::currentThread).get(5, TimeUnit.SECONDS);
        pool.shutdown();
        idle.join(5_000);
        assertFalse(idle.isAlive(), "the idle worker should exit once the pool is shut down and its queue is empty");
        assertFalse(pool.isTerminated(), "isTerminated() said true while a task was still running");
        release.countDown();
        assertTrue(pool.awaitTermination(Duration.ofSeconds(5)));
        assertTrue(pool.isTerminated());
    }

    @Test
    void submitKeepsTheCallersInterrupt() {
        WorkerPool pool = pool(1, 4, WorkerPool.Rejection.ABORT);
        Thread.currentThread().interrupt();
        try {
            pool.submit(() -> "queued or refused");
        } catch (RejectedExecutionException refused) {
            // refusing an interrupted caller is fine; losing its interrupt isn't
        }
        assertTrue(Thread.interrupted(), "submit swallowed the caller's interrupt: set it again after catching it");
    }
}
