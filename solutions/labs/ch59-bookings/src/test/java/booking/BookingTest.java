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
        assertEquals("H1", system.hold("matinee", "alice", List.of("C10")).id(), "refusals use no hold id");
    }

    @Test
    void aHoldThenAConfirmBooksTheSeats() {
        system.addShow("matinee", 2, 4);
        Hold hold = system.hold("matinee", "alice", List.of("A2", "A3"));
        assertEquals(new Hold("H1", "matinee", "alice", List.of("A2", "A3"), clock.now.plus(Duration.ofMinutes(10))), hold);
        assertEquals(Map.of("A1", SeatState.FREE, "A2", SeatState.HELD, "A3", SeatState.HELD),
                only(system.seats("matinee"), "A1", "A2", "A3"));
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
        system.addShow("premiere", 1, 4);
        AtomicInteger won = new AtomicInteger();
        ConcurrentLinkedQueue<Throwable> errors = new ConcurrentLinkedQueue<>();
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> buyers = new ArrayList<>();
        for (int b = 0; b < 40; b++) {
            List<String> seats = b % 2 == 0 ? List.of("A1", "A2", "A3") : List.of("A3", "A2", "A1");
            Thread t = new Thread(() -> {
                try {
                    start.await();
                    system.hold("premiere", "someone", seats);
                    won.incrementAndGet();
                } catch (SeatsUnavailableException taken) {
                    // expected for all but one
                } catch (Throwable e) {
                    errors.add(e);
                }
            });
            buyers.add(t);
            t.start();
        }
        start.countDown();
        for (Thread t : buyers) {
            t.join(10_000);
            assertFalse(t.isAlive(), "a buyer is stuck: is it waiting for a lock another buyer holds?");
        }
        assertTrue(errors.isEmpty(), errors.toString());
        assertEquals(1, won.get(), "exactly one buyer gets the three seats");
        assertEquals(SeatState.FREE, system.seats("premiere").get("A4"));
        assertTrue(start.await(0, TimeUnit.SECONDS));
    }
}
