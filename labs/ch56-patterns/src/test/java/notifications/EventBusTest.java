package notifications;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

/** Step 2: the observer, with the four rules its Javadoc states. */
class EventBusTest {

    private final List<RuntimeException> errors = new ArrayList<>();
    private final EventBus bus = new EventBus(errors::add);
    private final List<String> heard = new ArrayList<>();

    @Test
    void listenersHearTheirTypeInTheOrderTheySubscribed() {
        bus.subscribe(String.class, e -> heard.add("strings:" + e));
        bus.subscribe(Object.class, e -> heard.add("everything:" + e));
        bus.subscribe(Integer.class, e -> heard.add("numbers:" + e));
        bus.publish("a");
        bus.publish(7);
        assertEquals(List.of("strings:a", "everything:a", "everything:7", "numbers:7"), heard);
    }

    @Test
    void aListenerThatThrowsDoesNotStopTheOthers() {
        bus.subscribe(String.class, e -> heard.add("first:" + e));
        bus.subscribe(String.class, e -> {
            throw new IllegalStateException("broken listener");
        });
        bus.subscribe(String.class, e -> heard.add("third:" + e));
        bus.publish("a");
        bus.publish("b");
        assertEquals(List.of("first:a", "third:a", "first:b", "third:b"), heard);
        assertEquals(2, errors.size());
        assertEquals("broken listener", errors.get(0).getMessage());
    }

    @Test
    void anEventPublishedDuringDeliveryWaitsItsTurn() {
        bus.subscribe(String.class, e -> {
            heard.add("one:" + e);
            if (e.equals("a")) {
                bus.publish("b");
                bus.publish("c");
            }
        });
        bus.subscribe(String.class, e -> heard.add("two:" + e));
        bus.publish("a");
        assertEquals(List.of("one:a", "two:a", "one:b", "two:b", "one:c", "two:c"), heard);
        bus.publish("d");
        assertEquals(List.of("one:d", "two:d"), heard.subList(6, 8));
    }

    @Test
    void aListenerClosedDuringDeliveryIsNotCalledAgain() {
        List<EventBus.Subscription> later = new ArrayList<>();
        bus.subscribe(String.class, e -> {
            heard.add("one:" + e);
            later.get(0).close();
        });
        later.add(bus.subscribe(String.class, e -> heard.add("two:" + e)));
        bus.publish("a");
        bus.publish("b");
        later.get(0).close();
        assertEquals(List.of("one:a", "one:b"), heard);
    }

    @Test
    void aListenerAddedDuringDeliveryHearsTheNextEvent() {
        bus.subscribe(String.class, e -> {
            heard.add("one:" + e);
            if (e.equals("a")) {
                bus.subscribe(String.class, x -> heard.add("new:" + x));
            }
        });
        bus.publish("a");
        bus.publish("b");
        assertEquals(List.of("one:a", "one:b", "new:b"), heard);
    }

    @Test
    void aListenerAddedDuringDeliveryHearsAnEventPublishedInThatDelivery() {
        bus.subscribe(String.class, e -> {
            heard.add("one:" + e);
            if (e.equals("a")) {
                bus.subscribe(String.class, x -> heard.add("new:" + x));
                bus.publish("b");
            }
        });
        bus.publish("a");
        assertEquals(List.of("one:a", "one:b", "new:b"), heard);
    }

    @Test
    void anErrorHandlerThatThrowsLeavesTheBusWorking() {
        EventBus touchy = new EventBus(e -> {
            throw new IllegalStateException("the error handler failed too");
        });
        touchy.subscribe(String.class, e -> {
            if (e.equals("bad")) {
                touchy.publish("queued");
                throw new IllegalArgumentException("bad");
            }
            heard.add(e);
        });
        assertThrows(IllegalStateException.class, () -> touchy.publish("bad"), "the error handler's exception reaches the publisher");
        touchy.publish("good");
        assertEquals(List.of("queued", "good"), heard, "an event still waiting is delivered at the next publish");
    }

    @Test
    void theBusLetsGoOfAClosedListener() throws InterruptedException {
        WeakReference<Object> ref = subscribeAndClose(bus);
        for (int i = 0; i < 50 && ref.get() != null; i++) {
            System.gc();
            Thread.sleep(20);
        }
        assertNull(ref.get(), "the bus still holds a listener whose subscription was closed");
        bus.publish("still works");

        // One listener subscribed twice: closing one subscription leaves the other.
        List<Object> heard = new ArrayList<>();
        java.util.function.Consumer<Object> listener = heard::add;
        EventBus.Subscription strings = bus.subscribe(String.class, listener);
        bus.subscribe(Integer.class, listener);
        strings.close();
        bus.publish("a");
        bus.publish(7);
        assertEquals(List.of(7), heard, "closing the String subscription silenced the Integer one");
    }

    /** Subscribes a listener that holds an object only it refers to, closes it, and keeps a weak reference. */
    private static WeakReference<Object> subscribeAndClose(EventBus bus) {
        Object held = new byte[1 << 20];
        WeakReference<Object> ref = new WeakReference<>(held);
        bus.subscribe(String.class, e -> held.hashCode()).close();
        return ref;
    }
}
