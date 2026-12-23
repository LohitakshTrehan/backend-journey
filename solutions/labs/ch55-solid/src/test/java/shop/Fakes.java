package shop;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

import shop.checkout.Notifier;
import shop.checkout.OrderRepository;
import shop.checkout.PlacedOrder;
import shop.legacy.ExpressOrderProcessor;
import shop.legacy.OrderProcessor;
import shop.model.Order;

/** Fakes and helpers the tests share. */
final class Fakes {

    private Fakes() {
    }

    /** UTC+14, the earliest time zone: code that reads the day in another zone gets the day before, on any machine. */
    private static final ZoneId FAR_EAST = ZoneId.of("Pacific/Kiritimati");

    static Clock on(LocalDate day) {
        return Clock.fixed(day.atStartOfDay(FAR_EAST).toInstant(), FAR_EAST);
    }

    /**
     * Checks that a part the composition root returns is a class from its package, not a lambda or
     * an anonymous class written inside Shop, which would put the part's logic in the root.
     */
    static <T> T livesIn(String home, T part) {
        String actual = part.getClass().getPackageName();
        if (!actual.equals(home)) {
            throw new AssertionError("Shop should return a class from " + home + ", not " + part.getClass().getName());
        }
        // A part made of parts of its own kind, such as one shipping policy that picks between two:
        // those inner parts must be classes from the package too.
        for (java.lang.reflect.Field field : part.getClass().getDeclaredFields()) {
            if (java.lang.reflect.Modifier.isStatic(field.getModifiers()) || !field.getType().isInterface()
                || !field.getType().isInstance(part)) {
                continue;
            }
            try {
                field.setAccessible(true);
                Object inner = field.get(part);
                if (inner != null) {
                    livesIn(home, inner);
                }
            } catch (IllegalAccessException e) {
                throw new AssertionError(e);
            }
        }
        return part;
    }

    /** The legacy processor, with its day fixed through the seam it already has. */
    static OrderProcessor legacy(boolean express, LocalDate day) {
        return express
            ? new ExpressOrderProcessor() {
                @Override
                protected LocalDate today() {
                    return day;
                }
            }
            : new OrderProcessor() {
                @Override
                protected LocalDate today() {
                    return day;
                }
            };
    }

    /** What placing an order gave: a receipt's text, or the exception's class and message. */
    static String outcome(Supplier<String> place) {
        try {
            return place.get();
        } catch (RuntimeException e) {
            return e.getClass().getSimpleName() + ": " + e.getMessage();
        }
    }

    /** A repository that numbers orders T-1, T-2 and so on, and logs every call. */
    static final class Repository implements OrderRepository {
        final List<String> calls;
        final List<PlacedOrder> saved = new ArrayList<>();
        RuntimeException failSave;
        private int next = 1;

        Repository(List<String> calls) {
            this.calls = calls;
        }

        @Override
        public String nextId() {
            calls.add("nextId");
            return "T-" + next++;
        }

        @Override
        public void save(PlacedOrder order) {
            calls.add("save");
            if (failSave != null) {
                throw failSave;
            }
            saved.add(order);
        }
    }

    /** Wraps a real repository and keeps what was saved through it: a decorator. */
    static final class Recording implements OrderRepository {
        final OrderRepository inner;
        final List<PlacedOrder> saved = new ArrayList<>();

        Recording(OrderRepository inner) {
            this.inner = inner;
        }

        @Override
        public String nextId() {
            return inner.nextId();
        }

        @Override
        public void save(PlacedOrder order) {
            inner.save(order);
            saved.add(order);
        }
    }

    /** A notifier that keeps every order it was told about. */
    static final class Told implements Notifier {
        final List<String> calls;
        final List<PlacedOrder> orders = new ArrayList<>();

        Told(List<String> calls) {
            this.calls = calls;
        }

        @Override
        public void orderPlaced(PlacedOrder order) {
            calls.add("notify");
            orders.add(order);
        }
    }

    static Order withState(Order order, String state) {
        return new Order(order.customerId(), order.email(), order.tier(), state, order.lines(), order.coupon(),
            order.express());
    }
}
