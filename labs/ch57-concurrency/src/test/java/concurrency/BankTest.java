package concurrency;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.util.ArrayList;
import java.util.List;
import java.util.SplittableRandom;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** Step 3: a deadlock to cause, then transfers that can't deadlock. */
@Timeout(60)
class BankTest {

    @Test
    void naiveTransfersInOppositeDirectionsDeadlock() throws InterruptedException {
        Bank bank = new Bank(2, 1_000_000_000L);
        AtomicBoolean stop = new AtomicBoolean();
        Threads.start("a-to-b", () -> {
            while (!stop.get()) {
                bank.transferNaive(0, 1, 1);
            }
        });
        Threads.start("b-to-a", () -> {
            while (!stop.get()) {
                bank.transferNaive(1, 0, 1);
            }
        });
        long deadline = System.nanoTime() + 10_000_000_000L;
        List<String> deadlocked = List.of();
        while (deadlocked.isEmpty() && System.nanoTime() < deadline) {
            Thread.sleep(10);
            // Only this test's two threads: another test's deadlocked threads may still be stuck.
            deadlocked = Threads.deadlocks().stream()
                .filter(line -> line.startsWith("a-to-b ") || line.startsWith("b-to-a "))
                .toList();
        }
        // Deadlocked, the two threads stay stuck: daemon threads, so the test run can still end. If
        // they never deadlocked, the flag stops them, so they don't spin for the rest of the run.
        stop.set(true);
        assertEquals(2, deadlocked.size(), "expected a deadlock within 10 s, found " + deadlocked);
    }

    @Test
    void transfersNeverDeadlockAndConserveMoney() throws InterruptedException {
        int accounts = 10;
        Bank bank = new Bank(accounts, 1_000);
        List<Thread> threads = new ArrayList<>();
        ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
        for (int t = 0; t < 8; t++) {
            SplittableRandom random = new SplittableRandom(57 + t);
            threads.add(Threads.start("transfers-" + t, () -> {
                try {
                    for (int i = 0; i < 100_000; i++) {
                        int from = random.nextInt(accounts);
                        int to = random.nextInt(accounts);
                        bank.transfer(from, to, 1 + random.nextInt(50));
                    }
                } catch (Throwable e) {
                    errors.add(e);
                }
            }));
        }
        for (Thread thread : threads) {
            thread.join(30_000);
            if (thread.isAlive()) {
                fail("transfers still running after 30 s; deadlocked threads: " + deadlocksOf("transfers-"));
            }
        }
        assertTrue(errors.isEmpty(), "a transfer thread failed: " + errors.peek());
        assertEquals(accounts * 1_000L, bank.total());
        for (int i = 0; i < accounts; i++) {
            assertTrue(bank.balance(i) >= 0, "account " + i + " went negative: " + bank.balance(i));
        }
    }

    @Test
    void aTransferNeedsFundsAndAPositiveAmount() {
        Bank bank = new Bank(3, 100);
        assertFalse(bank.transfer(0, 1, 101));
        assertEquals(100, bank.balance(0));
        assertTrue(bank.transfer(0, 1, 100));
        assertEquals(0, bank.balance(0));
        assertEquals(200, bank.balance(1));
        assertTrue(bank.transfer(2, 2, 100));
        assertFalse(bank.transfer(2, 2, 101));
        assertEquals(100, bank.balance(2));
        assertThrows(IllegalArgumentException.class, () -> bank.transfer(1, 2, 0));
        assertThrows(IllegalArgumentException.class, () -> bank.transfer(1, 2, -5));
        assertThrows(IllegalArgumentException.class, () -> bank.transfer(2, 2, -5), "a transfer to the same account needs a positive amount too");
        assertThrows(IllegalArgumentException.class, () -> bank.transfer(2, 2, 0));
        // From a higher id to a lower one, where the locks are taken in the other order.
        assertTrue(bank.transfer(1, 0, 50));
        assertEquals(50, bank.balance(0), "the money must go to the destination, whichever account is locked first");
        assertEquals(150, bank.balance(1));
        assertFalse(bank.transfer(2, 0, 101));
        assertEquals(50, bank.balance(0));
        assertEquals(300, bank.total());
    }

    @Test
    void totalNeverSeesATransferHalfDone() throws InterruptedException {
        int accounts = 10;
        Bank bank = new Bank(accounts, 1_000);
        AtomicBoolean done = new AtomicBoolean();
        ConcurrentLinkedQueue<String> problems = new ConcurrentLinkedQueue<>();
        List<Thread> threads = new ArrayList<>();
        for (int t = 0; t < 4; t++) {
            SplittableRandom random = new SplittableRandom(570 + t);
            threads.add(Threads.start("mover-" + t, () -> {
                try {
                    for (int i = 0; i < 200_000; i++) {
                        bank.transfer(random.nextInt(accounts), random.nextInt(accounts), 1 + random.nextInt(50));
                    }
                } catch (Throwable e) {
                    problems.add("a transfer thread failed: " + e);
                }
            }));
        }
        Thread checker = Threads.start("total", () -> {
            while (!done.get()) {
                long total = bank.total();
                if (total != accounts * 1_000L) {
                    problems.add("total() saw " + total + ", in the middle of a transfer");
                    return;
                }
            }
        });
        for (Thread thread : threads) {
            thread.join(30_000);
            if (thread.isAlive()) {
                fail("transfers still running after 30 s; deadlocked threads: " + deadlocksOf("mover-"));
            }
        }
        done.set(true);
        checker.join(5_000);
        if (checker.isAlive()) {
            fail("total() still running; deadlocked threads: " + deadlocksOf("mover-", "total"));
        }
        assertTrue(problems.isEmpty(), problems.toString());
    }

    @Test
    void racingWithdrawalsNeverOverdraw() throws Exception {
        int threads = 4;
        Bank bank = new Bank(threads + 1, 100);
        AtomicBoolean done = new AtomicBoolean();
        AtomicLong lowest = new AtomicLong();
        ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
        List<Thread> started = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            int mine = t + 1;
            started.add(Threads.start("w" + t, () -> {
                try {
                    for (int i = 0; i < 2_000_000; i++) {
                        if (bank.transfer(0, mine, 100)) {
                            bank.transfer(mine, 0, 100);
                        }
                    }
                } catch (Throwable e) {
                    errors.add(e);
                }
            }));
        }
        Thread watcher = Threads.start("watcher", () -> {
            while (!done.get()) {
                lowest.accumulateAndGet(bank.balance(0), Math::min);
            }
        });
        for (Thread thread : started) {
            thread.join(30_000);
        }
        done.set(true);
        watcher.join(5_000);
        assertTrue(errors.isEmpty(), "a transfer thread failed: " + errors.peek());
        assertTrue(lowest.get() >= 0, "account 0 went to " + lowest.get());
        assertEquals((threads + 1) * 100L, bank.total());
        for (int i = 0; i <= threads; i++) {
            assertEquals(100, bank.balance(i), "every withdrawal from account 0 was paid back, so account " + i
                + " ends where it began: did a transfer to a lower id move the money the wrong way?");
        }
    }

    /**
     * The deadlocked threads whose names start with one of these, so one test's message leaves out
     * threads another test left stuck, such as the naive demo's, which stay stuck on purpose.
     */
    private static List<String> deadlocksOf(String... prefixes) {
        return Threads.deadlocks().stream().filter(line -> java.util.Arrays.stream(prefixes).anyMatch(line::startsWith)).toList();
    }

    @Test
    void balanceSeesAnotherThreadsTransfer() throws InterruptedException {
        Bank bank = new Bank(2, 100);
        AtomicReference<String> outcome = new AtomicReference<>();
        Thread watcher = Threads.start("watcher", () -> {
            long deadline = System.nanoTime() + 3_000_000_000L;
            while (bank.balance(1) == 100 && System.nanoTime() < deadline) {
                // Spin. The JIT compiles this loop, and may keep a copy of a balance read without the lock.
            }
            outcome.set(System.nanoTime() < deadline ? "saw it" : "never saw it");
        });
        Thread.sleep(300);
        assertTrue(bank.transfer(0, 1, 10));
        watcher.join(5_000);
        assertEquals("saw it", outcome.get(),
            "balance() never saw another thread's transfer: read it under the account's lock");
    }
}
