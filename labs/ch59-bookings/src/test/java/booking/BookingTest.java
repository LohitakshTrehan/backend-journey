package booking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(30)
class BookingTest {

    /** A clock the test moves by hand; threads may read it at any time. */
    static final class TestClock implements InstantSource {
        volatile Instant now = Instant.parse("2027-07-12T18:00:00Z");

        @Override
        public Instant instant() {
            return now;
        }

        void advance(Duration d) {
            now = now.plus(d);
        }
    }

    final TestClock clock = new TestClock();
    final BookingSystem system = new BookingSystem(clock, Duration.ofMinutes(10));

    static Map<String, SeatState> only(Map<String, SeatState> map, String... seats) {
        Map<String, SeatState> picked = new HashMap<>();
        for (String seat : seats) picked.put(seat, map.get(seat));
        return picked;
    }

    @Test
    void aNewShowListsEverySeatFreeRowByRow() {
        system.addShow("matinee", 2, 3);
        Map<String, SeatState> seats = system.seats("matinee");
        assertEquals(List.of("A1", "A2", "A3", "B1", "B2", "B3"), new ArrayList<>(seats.keySet()));
        assertTrue(seats.values().stream().allMatch(s -> s == SeatState.FREE));
    }

    @Test
    void badArgumentsAreRefused() {
        assertThrows(IllegalArgumentException.class, () -> new BookingSystem(null, Duration.ofMinutes(1)));
        assertThrows(IllegalArgumentException.class, () -> new BookingSystem(clock, Duration.ZERO));
        assertThrows(IllegalArgumentException.class, () -> new BookingSystem(clock, Duration.ofMinutes(-1)));
        assertThrows(IllegalArgumentException.class, () -> new BookingSystem(clock, null));
        assertThrows(IllegalArgumentException.class, () -> system.addShow(null, 1, 1));
        assertThrows(IllegalArgumentException.class, () -> system.addShow(" ", 1, 1));
        system.addShow("matinee", 3, 10);
        assertThrows(IllegalArgumentException.class, () -> system.addShow("matinee", 1, 1), "added twice");
        assertThrows(IllegalArgumentException.class, () -> system.addShow("late", 0, 5));
        assertThrows(IllegalArgumentException.class, () -> system.addShow("late", 27, 5));
        assertThrows(IllegalArgumentException.class, () -> system.addShow("late", 5, 100));
        assertThrows(IllegalArgumentException.class, () -> system.hold("late", "alice", List.of("A1")), "no such show");
        for (String seat : List.of("D1", "A11", "A0", "a1", "A01", "", "AA1")) {
            assertThrows(IllegalArgumentException.class, () -> system.hold("matinee", "alice", List.of(seat)), seat);
        }
        assertThrows(IllegalArgumentException.class, () -> system.hold("matinee", "alice", List.of()));
        assertThrows(IllegalArgumentException.class, () -> system.hold("matinee", "alice", List.of("A1", "A1")));
        assertThrows(IllegalArgumentException.class, () -> system.hold("matinee", " ", List.of("A1")));
        assertThrows(IllegalArgumentException.class, () -> system.hold("matinee", null, List.of("A1")));
        assertThrows(IllegalArgumentException.class, () -> system.confirm("H1"));
        assertThrows(IllegalArgumentException.class, () -> system.release("H1"));
        assertThrows(IllegalArgumentException.class, () -> system.seats("late"));
        system.addShow("largest", 26, 99);
        List<String> largest = new ArrayList<>(system.seats("largest").keySet());
        assertEquals(26 * 99, largest.size(), "26 rows of 99 seats is the largest show");
        assertEquals("Z99", largest.get(largest.size() - 1));
        assertEquals("H1", system.hold("matinee", "alice", List.of("C10")).id(), "refusals use no hold id");
    }

    @Test
    void aHoldThenAConfirmBooksTheSeats() {
        system.addShow("matinee", 2, 4);
        Map<String, SeatState> before = system.seats("matinee");
        Hold hold = system.hold("matinee", "alice", List.of("A2", "A3"));
        assertEquals(new Hold("H1", "matinee", "alice", List.of("A2", "A3"), clock.now.plus(Duration.ofMinutes(10))), hold);
        assertEquals(Map.of("A1", SeatState.FREE, "A2", SeatState.HELD, "A3", SeatState.HELD),
                only(system.seats("matinee"), "A1", "A2", "A3"));
        assertEquals(SeatState.FREE, before.get("A2"), "a seat map already returned doesn't change, even after another call");
        clock.advance(Duration.ofMinutes(9));
        assertEquals(new Booking("H1", "matinee", "alice", List.of("A2", "A3")), system.confirm("H1"));
        assertEquals(Map.of("A2", SeatState.BOOKED, "A3", SeatState.BOOKED), only(system.seats("matinee"), "A2", "A3"));
    }

    @Test
    void aHoldIsAllOrNothing() {
        system.addShow("matinee", 1, 5);
        system.hold("matinee", "alice", List.of("A1", "A2"));
        SeatsUnavailableException e = assertThrows(SeatsUnavailableException.class,
                () -> system.hold("matinee", "bob", List.of("A3", "A2", "A1")));
        assertEquals(List.of("A2", "A1"), e.seats(), "the taken seats, in the order asked");
        assertThrows(IllegalArgumentException.class, () -> system.hold("matinee", "bob", List.of("A1", "Z9")),
                "an unknown seat is a bad argument, checked before whether the others are free");
        assertEquals(SeatState.FREE, system.seats("matinee").get("A3"), "nothing held");
        assertThrows(SeatsUnavailableException.class, () -> system.hold("matinee", "alice", List.of("A2")),
                "the same user can't hold a seat twice either");
        assertEquals("H2", system.hold("matinee", "bob", List.of("A3")).id(), "a refused hold uses no id");
        system.confirm("H2");
        assertEquals(List.of("A3"), assertThrows(SeatsUnavailableException.class,
                () -> system.hold("matinee", "carol", List.of("A3", "A4"))).seats(), "a booked seat");
    }

    @Test
    void aHoldExpiresByTheClock() {
        system.addShow("matinee", 1, 3);
        system.hold("matinee", "alice", List.of("A1"));
        clock.advance(Duration.ofMinutes(10).minusNanos(1));
        assertEquals(SeatState.HELD, system.seats("matinee").get("A1"));
        assertThrows(SeatsUnavailableException.class, () -> system.hold("matinee", "bob", List.of("A1")));
        clock.advance(Duration.ofNanos(1));
        assertEquals(SeatState.FREE, system.seats("matinee").get("A1"), "free at the moment it expires");
        assertThrows(HoldExpiredException.class, () -> system.confirm("H1"));
        system.release("H1");
        Hold bobs = system.hold("matinee", "bob", List.of("A1"));
        assertThrows(HoldExpiredException.class, () -> system.confirm("H1"), "still expired");
        system.release("H1");
        assertEquals(SeatState.HELD, system.seats("matinee").get("A1"), "releasing alice's old hold left bob's alone");
        clock.advance(Duration.ofMinutes(-5));
        assertThrows(HoldExpiredException.class, () -> system.confirm("H1"),
                "a clock that steps back counts as no time: alice's hold stays expired, and her seat stays bob's");
        assertEquals(SeatState.HELD, system.seats("matinee").get("A1"));
        assertEquals("H2", system.confirm(bobs.id()).id());

        // The system keeps the latest time it has read, across its shows: once any call has seen a
        // time, a clock that steps back changes nothing, whichever method reads it next.
        TestClock clock2 = new TestClock();
        BookingSystem two = new BookingSystem(clock2, Duration.ofMinutes(10));
        two.addShow("a", 1, 3);
        two.addShow("b", 1, 1);
        Hold first = two.hold("a", "alice", List.of("A1"));
        Hold second = two.hold("a", "alice", List.of("A2"));
        clock2.advance(Duration.ofMinutes(11));
        two.seats("b"); // the system reads 11 minutes in, through another show
        Instant seen = clock2.now;
        clock2.advance(Duration.ofMinutes(-6)); // the clock now says 5 minutes in
        assertEquals(SeatState.FREE, two.seats("a").get("A1"), "the seat map: alice's holds expired at 10 minutes, and 11 were seen");
        assertThrows(HoldExpiredException.class, () -> two.confirm(first.id()), "confirming: expired, though this show saw no time past 0");
        two.release(second.id());
        assertThrows(HoldExpiredException.class, () -> two.confirm(second.id()),
                "releasing an expired hold did nothing: the hold is expired, not released");
        Hold bob = two.hold("a", "bob", List.of("A1"));
        assertEquals(seen.plus(Duration.ofMinutes(10)), bob.expiresAt(), "a new hold lasts 10 minutes from the latest time seen");
    }

    @Test
    void confirmingIsSafeToRepeat() {
        system.addShow("matinee", 1, 3);
        Hold hold = system.hold("matinee", "alice", List.of("A1", "A3"));
        Booking first = system.confirm(hold.id());
        clock.advance(Duration.ofHours(2));
        assertEquals(first, system.confirm(hold.id()), "confirmed for good, long after the hold's time");
        assertEquals(SeatState.BOOKED, system.seats("matinee").get("A3"));
    }

    @Test
    void releasingFreesTheSeatsAndBookedSeatsStayBooked() {
        system.addShow("matinee", 1, 3);
        Hold a = system.hold("matinee", "alice", List.of("A1", "A2"));
        system.release(a.id());
        system.release(a.id());
        assertEquals(SeatState.FREE, system.seats("matinee").get("A1"));
        assertThrows(IllegalStateException.class, () -> system.confirm(a.id()), "released");
        Hold b = system.hold("matinee", "bob", List.of("A1"));
        system.confirm(b.id());
        assertThrows(IllegalStateException.class, () -> system.release(b.id()), "booked");
        assertEquals(SeatState.BOOKED, system.seats("matinee").get("A1"));
        clock.advance(Duration.ofMinutes(11));
        assertThrows(IllegalStateException.class, () -> system.confirm(a.id()), "released stays released, even past its expiry");
        assertThrows(IllegalStateException.class, () -> system.release(b.id()), "booked stays booked, even past its hold's expiry");
    }

    @Test
    void manyBuyersAtOnceNeverShareASeat() throws Exception {
        for (long seed = 1; seed <= 5; seed++) {
            BookingSystem shared = new BookingSystem(clock, Duration.ofMinutes(10));
            shared.addShow("premiere", 10, 10);
            shared.addShow("encore", 5, 5);
            List<String> premiere = new ArrayList<>(shared.seats("premiere").keySet());
            ConcurrentLinkedQueue<Booking> bookings = new ConcurrentLinkedQueue<>();
            ConcurrentLinkedQueue<Hold> held = new ConcurrentLinkedQueue<>();
            ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
            CountDownLatch start = new CountDownLatch(1);
            List<Thread> buyers = new ArrayList<>();
            for (int b = 0; b < 32; b++) {
                Random random = new Random(seed * 100 + b);
                String user = "buyer-" + b;
                Thread t = new Thread(() -> {
                    try {
                        start.await();
                        for (int i = 0; i < 100; i++) {
                            List<String> want = new ArrayList<>(premiere);
                            Collections.shuffle(want, random);
                            String show = random.nextInt(5) == 0 ? "encore" : "premiere";
                            List<String> seats = show.equals("encore")
                                    ? List.of("A" + (1 + random.nextInt(5)))
                                    : want.subList(0, 1 + random.nextInt(4));
                            try {
                                Hold hold = shared.hold(show, user, seats);
                                switch (random.nextInt(3)) {
                                    case 0 -> bookings.add(shared.confirm(hold.id()));
                                    case 1 -> shared.release(hold.id());
                                    default -> held.add(hold);
                                }
                            } catch (SeatsUnavailableException taken) {
                                // another buyer got there first
                            }
                        }
                    } catch (Throwable e) {
                        errors.add(e);
                    }
                }, user);
                buyers.add(t);
                t.start();
            }
            start.countDown();
            for (Thread t : buyers) {
                t.join(20_000);
                assertFalse(t.isAlive(), "a buyer is stuck: " + t.getName());
            }
            assertTrue(errors.isEmpty(), "seed " + seed + ": " + errors);
            Map<String, String> owner = new HashMap<>();
            Set<String> ids = new HashSet<>();
            for (Booking booking : bookings) {
                assertTrue(ids.add(booking.id()), "two bookings with id " + booking.id());
                for (String seat : booking.seats()) {
                    String key = booking.show() + "/" + seat;
                    assertTrue(owner.putIfAbsent(key, booking.id()) == null, "seed " + seed + ": " + key + " booked twice");
                }
            }
            for (Hold hold : held) {
                assertTrue(ids.add(hold.id()), "two holds with id " + hold.id());
                for (String seat : hold.seats()) {
                    String key = hold.show() + "/" + seat;
                    assertTrue(owner.putIfAbsent(key, hold.id()) == null, "seed " + seed + ": " + key + " held twice");
                }
            }
            for (String show : List.of("premiere", "encore")) {
                for (Map.Entry<String, SeatState> seat : shared.seats(show).entrySet()) {
                    String id = owner.get(show + "/" + seat.getKey());
                    SeatState expected = id == null ? SeatState.FREE
                            : bookings.stream().anyMatch(b -> b.id().equals(id)) ? SeatState.BOOKED : SeatState.HELD;
                    assertEquals(expected, seat.getValue(), "seed " + seed + ": " + show + "/" + seat.getKey());
                }
            }
        }
    }

    @Test
    void buyersAskingForTheSameSeatsInOppositeOrdersDontDeadlock() throws Exception {
        // Many short rounds: a deadlock needs two buyers to each take a first seat before either takes
        // its second, so one round rarely shows it. Every round shares one deadline, inside the
        // class's 30 seconds, so a deadlock fails here with its own message.
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        for (int round = 0; round < 300; round++) {
            BookingSystem s = new BookingSystem(clock, Duration.ofMinutes(10));
            s.addShow("premiere", 1, 4);
            AtomicInteger won = new AtomicInteger();
            ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
            java.util.concurrent.CyclicBarrier start = new java.util.concurrent.CyclicBarrier(4);
            List<Thread> buyers = new ArrayList<>();
            for (int b = 0; b < 4; b++) {
                List<String> seats = b % 2 == 0 ? List.of("A1", "A2", "A3") : List.of("A3", "A2", "A1");
                Thread t = new Thread(() -> {
                    try {
                        start.await(10, TimeUnit.SECONDS);
                        s.hold("premiere", "someone", seats);
                        won.incrementAndGet();
                    } catch (SeatsUnavailableException taken) {
                        // expected for all but one
                    } catch (Throwable e) {
                        errors.add(e);
                    }
                });
                t.setDaemon(true); // a deadlocked buyer must not keep the test run alive
                buyers.add(t);
                t.start();
            }
            for (Thread t : buyers) {
                t.join(Math.max(1, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())));
                assertFalse(t.isAlive(), "round " + round + ": a buyer is stuck: is it waiting for a lock another buyer holds?");
            }
            assertTrue(errors.isEmpty(), "round " + round + ": " + errors);
            assertEquals(1, won.get(), "round " + round + ": exactly one buyer gets the three seats");
            assertEquals(SeatState.FREE, s.seats("premiere").get("A4"));
        }
    }
}
