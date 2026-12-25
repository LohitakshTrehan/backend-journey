package booking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.URL;
import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Predicate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * Data races, found by the memory model's rules rather than by luck, as in Chapter 58. Your
 * booking classes are rewritten so that {@link Race} sees every field access, every call on a
 * java.util collection, and every lock, volatile and thread start. Two threads that touch the same
 * field or collection with nothing ordering them fail here every run, even when this machine
 * showed the right answer. The tests wait for their threads with a plain {@code join}, which tells
 * {@link Race} nothing, so only your own locks and volatiles can order what the threads share.
 */
@Timeout(60)
class BookingRaceTest {

    /** Every class of the lab's main code in package booking, whatever you named it. */
    static final Predicate<String> LAB = name -> {
        if (!name.startsWith("booking.")) return false;
        URL url = BookingRaceTest.class.getClassLoader().getResource(name.replace('.', '/') + ".class");
        return url != null && !url.toString().contains("test-classes");
    };

    private final ClassLoader loader = new Rewritten(LAB, next -> RaceInstrument.visitor(next, LAB));
    private Class<?> type;
    private Object system;

    /**
     * Called first in each test, on the test's own thread: JUnit runs a timed test on a thread of
     * its own, so a {@code @BeforeEach} would run on another one, with nothing that Race sees
     * ordering the two.
     */
    private void setUp() throws Exception {
        Race.reset();
        Thread.currentThread().setName("the test");
        type = loader.loadClass("booking.BookingSystem");
        InstantSource clock = () -> Instant.parse("2027-07-12T18:00:00Z");
        system = type.getConstructor(InstantSource.class, Duration.class).newInstance(clock, Duration.ofMinutes(10));
        call("addShow", "premiere", 4, 4);
        call("addShow", "encore", 2, 2);
    }

    @Test
    void aHoldMadeOnOneThreadIsSeenSafelyByAnother() throws Exception {
        setUp();
        AtomicReference<Object> hold = new AtomicReference<>();
        Thread buyer = fork("buyer", () -> hold.set(call("hold", "premiere", "alice", List.of("A1", "A2"))));
        buyer.join(5_000);
        Map<?, ?> seats = (Map<?, ?>) call("seats", "premiere");
        assertEquals("HELD", String.valueOf(seats.get("A1")));
        AtomicReference<Object> again = new AtomicReference<>();
        // Started before the test confirms, and nothing orders the two confirms but the show's lock.
        Thread late = fork("late-confirm", () -> {
            pause(100);
            again.set(call("confirm", id(hold.get())));
        });
        Object booking = call("confirm", id(hold.get()));
        late.join(5_000);
        assertEquals(booking, again.get(), "confirming again, on another thread, returns the same booking");
        assertNoRaces("a hold one thread made, then the seat map and two confirms on two more");
    }

    @Test
    void twoBuyersAtOnceAndThenTheTest() throws Exception {
        setUp();
        AtomicReference<Object> first = new AtomicReference<>(), second = new AtomicReference<>();
        Thread a = fork("buyer-a", () -> first.set(call("hold", "premiere", "alice", List.of("B1"))));
        Thread b = fork("buyer-b", () -> second.set(call("hold", "encore", "bob", List.of("A1"))));
        a.join(5_000);
        b.join(5_000);
        call("confirm", id(first.get()));
        call("release", id(second.get()));
        assertEquals("FREE", String.valueOf(((Map<?, ?>) call("seats", "encore")).get("A1")));
        assertNoRaces("two buyers on two threads, each making a hold, then the test");
    }

    @Test
    void twoBuyersOfOneShow() throws Exception {
        setUp();
        Thread a = fork("buyer-a", () -> call("hold", "premiere", "alice", List.of("C1")));
        Thread b = fork("buyer-b", () -> call("hold", "premiere", "bob", List.of("C2")));
        a.join(5_000);
        b.join(5_000);
        assertNoRaces("two buyers of one show, on two threads");
    }

    @Test
    void aNewShowAConfirmAndAReleaseOnOtherThreadsAreSeenSafely() throws Exception {
        setUp();
        AtomicReference<Object> kept = new AtomicReference<>(), freed = new AtomicReference<>();
        Thread buyer = fork("buyer", () -> {
            kept.set(call("hold", "premiere", "alice", List.of("D1")));
            freed.set(call("hold", "premiere", "bob", List.of("D2")));
        });
        buyer.join(5_000);
        call("addShow", "matinee", 1, 2);
        // Each thread ends with its one call, so nothing it does later can order that call for the test.
        Thread checkout = fork("checkout", () -> call("confirm", id(kept.get())));
        checkout.join(5_000);
        Thread refund = fork("refund", () -> call("release", id(freed.get())));
        refund.join(5_000);
        Map<?, ?> seats = (Map<?, ?>) call("seats", "premiere");
        assertEquals("BOOKED", String.valueOf(seats.get("D1")));
        assertEquals("FREE", String.valueOf(seats.get("D2")));
        assertNoRaces("holds on one thread, a new show on the test's, then a confirm and a release on two more");

        // A confirm and a release of one hold at once. The confirm reads the clock under the show's
        // lock and waits there, so the release comes while the hold is still held: it must wait for
        // the lock before it looks at the hold, and then find it booked.
        CountDownLatch inside = new CountDownLatch(1), go = new CountDownLatch(1);
        InstantSource slow = () -> {
            if (Thread.currentThread().getName().equals("pay")) {
                inside.countDown();
                try {
                    go.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            return Instant.parse("2027-07-12T18:00:00Z");
        };
        Object other = type.getConstructor(InstantSource.class, Duration.class).newInstance(slow, Duration.ofMinutes(10));
        callOn(other, "addShow", "late", 1, 2);
        Object carols = callOn(other, "hold", "late", "carol", List.of("A1"));
        Thread pay = fork("pay", () -> callOn(other, "confirm", id(carols)));
        assertTrue(inside.await(5, TimeUnit.SECONDS), "the confirm never read the clock");
        Thread cancel = fork("cancel", () -> {
            try {
                callOn(other, "release", id(carols));
            } catch (IllegalStateException booked) {
                // the right answer, once the confirm has booked it
            }
        });
        pause(200);
        go.countDown();
        pay.join(5_000);
        cancel.join(5_000);
        assertEquals("BOOKED", String.valueOf(((Map<?, ?>) callOn(other, "seats", "late")).get("A1")),
                "a release that looked at the hold before the confirm finished freed a booked seat");
        assertNoRaces("a confirm and a release of one hold, on two threads at once");
    }

    private Object call(String name, Object... args) {
        return callOn(system, name, args);
    }

    private Object callOn(Object target, String name, Object... args) {
        for (Method m : type.getMethods()) {
            if (m.getName().equals(name) && m.getParameterCount() == args.length) {
                try {
                    return m.invoke(target, args);
                } catch (InvocationTargetException e) {
                    throw new IllegalStateException(name + " threw", e.getCause());
                } catch (IllegalAccessException e) {
                    throw new IllegalStateException(e);
                }
            }
        }
        throw new IllegalStateException("no method " + name);
    }

    private static String id(Object hold) {
        try {
            return (String) hold.getClass().getMethod("id").invoke(hold);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A sleep, which tells the race check nothing, so it orders nothing. */
    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static Thread fork(String name, Runnable body) {
        Thread t = new Thread(body, name);
        Race.starting(t);
        t.start();
        return t;
    }

    private static void assertNoRaces(String scenario) {
        List<String> races = Race.races();
        assertTrue(races.isEmpty(), scenario + ": data races, with nothing ordering the two accesses:\n"
                + String.join("\n", races));
    }
}
