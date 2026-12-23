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

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** Step 3: a deadlock to cause, then transfers that can't deadlock. */
@Timeout(60)
class BankTest {

    @Test
    void naiveTransfersInOppositeDirectionsDeadlock() throws InterruptedException {
        Bank bank = new Bank(2, 1_000_000_000L);
        Threads.start("a-to-b", () -> {
            while (true) {
                bank.transferNaive(0, 1, 1);
            }
        });
        Threads.start("b-to-a", () -> {
            while (true) {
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
        // The two threads stay stuck: daemon threads, so the test run can still end.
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
                fail("transfers still running after 30 s; deadlocked threads: " + Threads.deadlocks());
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
        assertEquals(300, bank.total());
    }
}
