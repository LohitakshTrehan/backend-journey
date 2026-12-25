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
 * {@code virtual} (blocking tasks on platform and virtual threads), {@code pinning} (virtual
 * threads that sleep inside {@code synchronized}, against a {@code ReentrantLock}) or {@code hoist}
 * (a loop that waits for a plain flag, against one that waits for a volatile flag). Each prints a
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
            case "hoist" -> hoist();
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

    private static boolean plainStop;
    private static volatile boolean volatileStop;

    /**
     * A thread spins until a flag is set, and main sets it after half a second. With a plain
     * field, the JIT may read the flag once, before the loop, and spin forever: the thread is a
     * daemon, so it can't keep the program from ending.
     */
    static void hoist() throws InterruptedException {
        System.out.println("| The loop waits for | Stopped within 2 s of the flag being set? |");
        System.out.println("| --- | --- |");
        Thread plain = daemon(() -> {
            long spins = 0;
            while (!plainStop) {
                spins++;
            }
        });
        Thread.sleep(500);
        plainStop = true;
        plain.join(2_000);
        System.out.println("| a plain `boolean` | " + (plain.isAlive() ? "no, still spinning" : "yes") + " |");
        Thread marked = daemon(() -> {
            long spins = 0;
            while (!volatileStop) {
                spins++;
            }
        });
        Thread.sleep(500);
        volatileStop = true;
        marked.join(2_000);
        System.out.println("| a `volatile boolean` | " + (marked.isAlive() ? "no, still spinning" : "yes") + " |");
    }

    private static Thread daemon(Runnable body) {
        Thread thread = new Thread(body);
        thread.setDaemon(true);
        thread.start();
        return thread;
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
