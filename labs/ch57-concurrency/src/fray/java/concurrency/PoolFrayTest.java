package concurrency;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;

import org.junit.jupiter.api.extension.ExtendWith;
import org.pastalab.fray.junit.junit5.FrayTestExtension;
import org.pastalab.fray.junit.junit5.annotations.FrayTest;

/** The pool's shutdown, under many schedules. Run with {@code mvn test -Pfray}. */
@ExtendWith(FrayTestExtension.class)
class PoolFrayTest {

    /** A task queued before shutdown runs before the pool says it's terminated. */
    @FrayTest(iterations = 2000)
    void shutdownFinishesQueuedTasks() throws Exception {
        WorkerPool pool = new WorkerPool(1, 2, WorkerPool.Rejection.ABORT);
        Future<Integer> future = pool.submit(() -> 57);
        pool.shutdown();
        awaitTermination(pool);
        assertTrue(future.isDone(), "the pool terminated with a queued task that never ran");
    }

    /** A submit that races shutdown is either refused or run: never accepted and then dropped. */
    @FrayTest(iterations = 2000)
    void aSubmitRacingShutdownIsRefusedOrRun() throws Exception {
        WorkerPool pool = new WorkerPool(1, 2, WorkerPool.Rejection.ABORT);
        Future<?>[] future = new Future<?>[1];
        Thread submitter = new Thread(() -> {
            try {
                future[0] = pool.submit(() -> 57);
            } catch (RejectedExecutionException refused) {
                // refused: fine, the caller knows
            }
        });
        submitter.start();
        pool.shutdown();
        submitter.join();
        awaitTermination(pool);
        assertTrue(future[0] == null || future[0].isDone(),
                "the pool accepted a task, then terminated without running it");
    }

    /** Under CALLER_RUNS, a task the full queue turns back runs in the caller, even when shutdown comes in between. */
    @FrayTest(iterations = 2000)
    void aCallerRunsTaskRacingShutdownStillRuns() throws Exception {
        WorkerPool pool = new WorkerPool(1, 1, WorkerPool.Rejection.CALLER_RUNS);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        pool.submit(() -> {
            started.countDown();
            release.await();
            return 1;
        });
        started.await();
        pool.submit(() -> 2); // fills the queue
        Future<?>[] future = new Future<?>[1];
        Thread submitter = new Thread(() -> {
            try {
                future[0] = pool.submit(() -> 3);
            } catch (RejectedExecutionException refused) {
                // refused: fine, the caller knows
            }
        });
        submitter.start();
        pool.shutdown();
        submitter.join();
        release.countDown();
        awaitTermination(pool);
        assertTrue(future[0] == null || future[0].isDone(),
                "a task the caller was to run was accepted, then never ran");
    }

    /** shutdownNow interrupts the running task and returns the queued one: the freed worker mustn't start it. */
    @FrayTest(iterations = 2000)
    void shutdownNowInterruptsWhatItDoesNotReturn() throws Exception {
        WorkerPool pool = new WorkerPool(1, 2, WorkerPool.Rejection.ABORT);
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch never = new CountDownLatch(1);
        pool.submit(() -> {
            started.countDown();
            never.await(); // ends only when interrupted
            return 1;
        });
        started.await();
        pool.submit(() -> {
            never.await(); // so does this one, if it ever starts
            return 2;
        });
        pool.shutdownNow();
        boolean terminated = false;
        for (int i = 0; i < 1_000 && !terminated; i++) {
            terminated = pool.awaitTermination(Duration.ofSeconds(1));
        }
        assertTrue(terminated, "the worker started a queued task after shutdownNow, and nothing interrupted it");
    }

    private static void awaitTermination(WorkerPool pool) throws InterruptedException {
        while (!pool.awaitTermination(Duration.ofSeconds(1))) {
            // Fray decides when a timed wait times out, so wait again
        }
    }
}
