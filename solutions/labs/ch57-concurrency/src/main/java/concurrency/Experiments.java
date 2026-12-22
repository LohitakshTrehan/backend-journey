package concurrency;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.locks.ReentrantLock;

/**
 * The chapter's measurements: {@code mvn -q compile exec:java -Dexec.args=NAME}, where NAME is
 * {@code virtual} (blocking tasks on platform and virtual threads) or {@code pinning} (virtual
 * threads that sleep inside {@code synchronized}, against a {@code ReentrantLock}). Each prints a
 * Markdown table; times vary from run to run, so run each a few times.
 */
public final class Experiments {

    private Experiments() {
    }

    public static void main(String[] args) throws Exception {
        String name = args.length == 0 ? "virtual" : args[0];
        System.out.println("Java " + Runtime.version() + ", " + Runtime.getRuntime().availableProcessors() + " processors");
        switch (name) {
            case "virtual" -> virtual();
            case "pinning" -> pinning();
            default -> throw new IllegalArgumentException("no experiment named " + name);
        }
    }

    /** 10,000 tasks that each block for 100 ms: on 200 platform threads, then one virtual thread each. */
    static void virtual() throws Exception {
        int tasks = 10_000;
        Duration block = Duration.ofMillis(100);
        System.out.println("| Threads | Tasks | Each blocks for | Wall time |");
        System.out.println("| --- | --- | --- | --- |");
        for (int round = 0; round < 2; round++) {
            try (ExecutorService platform = Executors.newFixedThreadPool(200)) {
                System.out.println("| 200 platform threads | " + tasks + " | 100 ms | " + time(platform, tasks, () -> sleep(block)) + " |");
            }
            try (ExecutorService virtual = Executors.newVirtualThreadPerTaskExecutor()) {
                System.out.println("| A virtual thread per task | " + tasks + " | 100 ms | " + time(virtual, tasks, () -> sleep(block)) + " |");
            }
        }
    }

    /** 200 virtual threads that each sleep 50 ms while holding a lock of their own. */
    static void pinning() throws Exception {
        int tasks = 200;
        Duration block = Duration.ofMillis(50);
        System.out.println("| Lock held while sleeping | Virtual threads | Each sleeps for | Wall time |");
        System.out.println("| --- | --- | --- | --- |");
        for (int round = 0; round < 2; round++) {
            try (ExecutorService virtual = Executors.newVirtualThreadPerTaskExecutor()) {
                System.out.println("| `synchronized` | " + tasks + " | 50 ms | " + time(virtual, tasks, () -> {
                    Object lock = new Object();
                    synchronized (lock) {
                        sleep(block);
                    }
                }) + " |");
            }
            try (ExecutorService virtual = Executors.newVirtualThreadPerTaskExecutor()) {
                System.out.println("| `ReentrantLock` | " + tasks + " | 50 ms | " + time(virtual, tasks, () -> {
                    ReentrantLock lock = new ReentrantLock();
                    lock.lock();
                    try {
                        sleep(block);
                    } finally {
                        lock.unlock();
                    }
                }) + " |");
            }
        }
    }

    private static String time(ExecutorService executor, int tasks, Runnable task) throws Exception {
        long start = System.nanoTime();
        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < tasks; i++) {
            futures.add(executor.submit(task));
        }
        for (Future<?> future : futures) {
            future.get();
        }
        return String.format("%.2f s", (System.nanoTime() - start) / 1e9);
    }

    private static void sleep(Duration duration) {
        try {
            Thread.sleep(duration);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
