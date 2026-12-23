package concurrency;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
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

    private static void awaitTermination(WorkerPool pool) throws InterruptedException {
        while (!pool.awaitTermination(Duration.ofSeconds(1))) {
            // Fray decides when a timed wait times out, so wait again
        }
    }
}
