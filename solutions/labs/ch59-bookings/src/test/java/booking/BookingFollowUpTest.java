// learner: follow-up (Step 4)
package booking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** The interviewer's follow-up: a group wants seats side by side. */
@Timeout(30)
class BookingFollowUpTest {

    final BookingTest.TestClock clock = new BookingTest.TestClock();
    final BookingSystem system = new BookingSystem(clock, Duration.ofMinutes(10));

    @Test
    void aGroupGetsTheLeftmostSeatsSideBySideInTheFirstRowWithRoom() {
        system.addShow("matinee", 2, 5);
        system.hold("matinee", "alice", List.of("A2"));
        assertEquals(List.of("A3", "A4", "A5"), system.holdTogether("matinee", "bob", 3).seats());
        assertEquals(List.of("B1", "B2", "B3"), system.holdTogether("matinee", "cal", 3).seats(), "only A1 is left in row A");
        assertEquals(List.of("B4", "B5"), system.holdTogether("matinee", "dev", 2).seats());
        Hold last = system.holdTogether("matinee", "eve", 1);
        assertEquals(List.of("A1"), last.seats());
        assertEquals("H5", last.id());
        SeatsUnavailableException full = assertThrows(SeatsUnavailableException.class,
                () -> system.holdTogether("matinee", "fay", 1));
        assertEquals(List.of(), full.seats());
        assertEquals(clock.now.plus(Duration.ofMinutes(10)), last.expiresAt());
        system.addShow("encore", 1, 1);
        assertEquals("H6", system.hold("encore", "fay", List.of("A1")).id(), "a group with no room uses no hold id");
    }

    @Test
    void expiredHoldsLeaveRoomAndBookedSeatsDont() {
        system.addShow("matinee", 1, 4);
        system.confirm(system.hold("matinee", "alice", List.of("A3")).id());
        system.hold("matinee", "bob", List.of("A1"));
        assertThrows(SeatsUnavailableException.class, () -> system.holdTogether("matinee", "cal", 2));
        clock.advance(Duration.ofMinutes(10));
        assertEquals(List.of("A1", "A2"), system.holdTogether("matinee", "cal", 2).seats(), "bob's hold expired");
        assertThrows(SeatsUnavailableException.class, () -> system.holdTogether("matinee", "dev", 2), "A3 is booked");
    }

    @Test
    void badGroupsAreRefused() {
        system.addShow("matinee", 2, 5);
        assertThrows(IllegalArgumentException.class, () -> system.holdTogether("matinee", "alice", 0));
        assertThrows(IllegalArgumentException.class, () -> system.holdTogether("matinee", "alice", 6));
        assertThrows(IllegalArgumentException.class, () -> system.holdTogether("late", "alice", 2));
        assertThrows(IllegalArgumentException.class, () -> system.holdTogether("matinee", " ", 2));
        assertEquals("H1", system.holdTogether("matinee", "alice", 5).id());
    }

    @Test
    void groupsOnTwoThreadsShareNothingUnordered() throws Exception {
        ClassLoader loader = new Rewritten(BookingRaceTest.LAB, next -> RaceInstrument.visitor(next, BookingRaceTest.LAB));
        Race.reset();
        Thread.currentThread().setName("the test");
        Class<?> type = loader.loadClass("booking.BookingSystem");
        Object shared = type.getConstructor(java.time.InstantSource.class, Duration.class).newInstance(clock, Duration.ofMinutes(10));
        type.getMethod("addShow", String.class, int.class, int.class).invoke(shared, "premiere", 2, 6);
        java.lang.reflect.Method together = type.getMethod("holdTogether", String.class, String.class, int.class);
        java.lang.reflect.Method hold = type.getMethod("hold", String.class, String.class, List.class);
        Thread buyer = new Thread(() -> {
            try {
                hold.invoke(shared, "premiere", "alice", List.of("A1"));
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException(e);
            }
        }, "buyer");
        Race.starting(buyer);
        buyer.start();
        buyer.join(5_000); // a plain join orders nothing: only the classes' own locks can
        List<Thread> groups = new ArrayList<>();
        for (String user : List.of("group-a", "group-b")) {
            Thread t = new Thread(() -> {
                try {
                    together.invoke(shared, "premiere", user, 3);
                } catch (ReflectiveOperationException e) {
                    throw new IllegalStateException(e);
                }
            }, user);
            Race.starting(t);
            t.start();
            groups.add(t);
        }
        for (Thread t : groups) t.join(5_000);
        type.getMethod("seats", String.class).invoke(shared, "premiere");
        assertTrue(Race.races().isEmpty(), "a hold, then two groups, on three threads: data races, with nothing ordering the two accesses:\n"
                + String.join("\n", Race.races()));
    }

    @Test
    void manyGroupsAtOnceGetSeparateBlocks() throws Exception {
        system.addShow("premiere", 6, 10);
        ConcurrentLinkedQueue<Hold> holds = new ConcurrentLinkedQueue<>();
        ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> groups = new ArrayList<>();
        for (int g = 0; g < 30; g++) {
            String user = "group-" + g;
            Thread t = new Thread(() -> {
                try {
                    start.await();
                    holds.add(system.holdTogether("premiere", user, 4));
                } catch (SeatsUnavailableException full) {
                    // no room left
                } catch (Throwable e) {
                    errors.add(e);
                }
            });
            groups.add(t);
            t.start();
        }
        start.countDown();
        for (Thread t : groups) {
            t.join(10_000);
            assertFalse(t.isAlive(), "a group is stuck");
        }
        assertTrue(errors.isEmpty(), errors.toString());
        assertEquals(12, holds.size(), "leftmost first, every row of 10 holds two blocks of 4, whatever the order");
        Set<String> seen = new HashSet<>();
        for (Hold hold : holds) {
            List<String> seats = hold.seats();
            char row = seats.get(0).charAt(0);
            int first = Integer.parseInt(seats.get(0).substring(1));
            for (int k = 0; k < seats.size(); k++) {
                assertEquals(row + String.valueOf(first + k), seats.get(k), "side by side in one row: " + seats);
                assertTrue(seen.add(seats.get(k)), seats.get(k) + " held twice");
            }
            assertTrue(first == 1 || first == 5, "the leftmost blocks: " + seats);
        }
    }
}
