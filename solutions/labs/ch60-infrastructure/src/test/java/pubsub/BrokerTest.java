package pubsub;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import racecheck.Race;
import racecheck.Scenario;

@Timeout(60)
class BrokerTest {
    private final List<ExecutorService> pools = new ArrayList<>();
    private final List<CountDownLatch> gates = new ArrayList<>();

    private ExecutorService pool(int threads) {
        AtomicInteger n = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(threads, r -> new Thread(r, "delivery-" + n.incrementAndGet()));
        pools.add(pool);
        return pool;
    }

    private CountDownLatch gate() {
        CountDownLatch gate = new CountDownLatch(1);
        gates.add(gate);
        return gate;
    }

    @AfterEach
    void stop() {
        gates.forEach(CountDownLatch::countDown);
        pools.forEach(ExecutorService::shutdownNow);
    }

    private static List<String> numbers(int from, int to) {
        return IntStream.range(from, to).mapToObj(Integer::toString).toList();
    }

    private static void waitFor(CountDownLatch latch) {
        try {
            latch.await(30, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    void handlersRunOnTheExecutorAndPublishDoesntWaitForThem() throws Exception {
        Broker broker = new Broker(pool(2));
        CountDownLatch gate = gate();
        Inbox inbox = new Inbox() {
            @Override
            void after(String m) {
                waitFor(gate);
            }
        };
        broker.subscribe("orders.created", inbox);
        long start = System.nanoTime();
        broker.publish("orders.created", "1");
        broker.publish("orders.created", "2");
        assertTrue(System.nanoTime() - start < 2_000_000_000L, "publish waited for a handler that blocks");
        assertEquals(List.of("1"), inbox.await(1, 5000));
        gate.countDown();
        assertEquals(List.of("1", "2"), inbox.await(2, 5000));
        assertTrue(inbox.threads().stream().allMatch(t -> t.startsWith("delivery-")), "handlers run on the executor's threads: " + inbox.threads());

        ExecutorService behind = pool(2);
        AtomicInteger refusals = new AtomicInteger(1);
        Broker refusing = new Broker(task -> {
            if (refusals.getAndDecrement() > 0) throw new java.util.concurrent.RejectedExecutionException("busy, try later");
            behind.execute(task);
        });
        Inbox a = new Inbox(), b = new Inbox();
        refusing.subscribe("t", a);
        refusing.subscribe("t", b);
        assertThrows(java.util.concurrent.RejectedExecutionException.class, () -> refusing.publish("t", "1"),
                "the executor refused a's task: publish says so");
        refusing.publish("t", "2");
        refusing.publish("t", "3");
        assertEquals(List.of("1", "2", "3"), a.await(3, 5000), "a's first message waited for the next task the executor took");
        assertEquals(List.of("1", "2", "3"), b.await(3, 5000), "b got message 1 too: a refusal for a doesn't skip b");

        // A refusal can come on a delivery thread too, when a drain looks again at its mailbox: it must stay
        // inside the broker. Noise on the delivery threads makes that rare moment common.
        Scenario sc = new Scenario("pubsub", "Subscription");
        Race.noisy = t -> t.getName().startsWith("delivery-");
        try {
            ExecutorService under = pool(2);
            List<Throwable> escaped = new java.util.concurrent.CopyOnWriteArrayList<>();
            AtomicInteger calls = new AtomicInteger();
            java.util.concurrent.Executor everyOther = task -> {
                if (calls.incrementAndGet() > 1 && calls.get() % 2 == 0) {
                    throw new java.util.concurrent.RejectedExecutionException("busy");
                }
                under.execute(() -> {
                    try {
                        task.run();
                    } catch (Throwable t) {
                        escaped.add(t);
                    }
                });
            };
            Object noisy = sc.load("pubsub.Broker").getConstructor(java.util.concurrent.Executor.class).newInstance(everyOther);
            Scenario.call(noisy, "subscribe", "t", (Consumer<String>) m -> { });
            for (int i = 0; i < 3000; i++) {
                try {
                    Scenario.call(noisy, "publish", "t", "m" + i);
                } catch (IllegalStateException e) {
                    // publish rethrew the executor's refusal, as the spec says
                }
                long until = System.nanoTime() + java.util.concurrent.ThreadLocalRandom.current().nextLong(300_000);
                while (System.nanoTime() < until) Thread.onSpinWait();
            }
            Thread.sleep(500);
            assertEquals(List.of(), escaped.stream().map(Throwable::toString).limit(3).toList(),
                "a refusal from a drain's second look reached the executor's thread: catch it there, and let the messages wait");
        } finally {
            Race.noisy = null;
        }
    }

    @Test
    void onlyTheTopicsSubscribersGetItsMessages() throws Exception {
        Broker broker = new Broker(pool(2));
        Inbox created1 = new Inbox();
        Inbox created2 = new Inbox();
        Inbox paid = new Inbox();
        broker.subscribe("orders.created", created1);
        broker.subscribe("orders.created", created2);
        broker.subscribe("orders.paid", paid);
        broker.publish("orders.created", "a");
        broker.publish("orders.paid", "b");
        broker.publish("nobody.listens", "c");
        assertEquals(List.of("a"), created1.await(1, 5000));
        assertEquals(List.of("a"), created2.await(1, 5000));
        assertEquals(List.of("b"), paid.await(1, 5000));
        Thread.sleep(100);
        assertEquals(List.of("a"), created1.got());
        assertEquals(List.of("b"), paid.got());
    }

    @Test
    void aSubscriberGetsMessagesInTheOrderPublished() throws Exception {
        Broker broker = new Broker(pool(4));
        Inbox a = new Inbox();
        Inbox b = new Inbox();
        broker.subscribe("ticks", a);
        broker.subscribe("ticks", b);
        for (int i = 0; i < 1000; i++) broker.publish("ticks", Integer.toString(i));
        assertEquals(numbers(0, 1000), a.await(1000, 10_000));
        assertEquals(numbers(0, 1000), b.await(1000, 10_000));
    }

    @Test
    void everySubscriberOfATopicGetsTheSameOrderWhenManyPublish() throws Exception {
        for (int round = 0; round < 3; round++) {
            Broker broker = new Broker(pool(4));
            List<Inbox> inboxes = List.of(new Inbox(), new Inbox(), new Inbox());
            inboxes.forEach(i -> broker.subscribe("ticks", i));
            CountDownLatch go = new CountDownLatch(1);
            List<Thread> publishers = new ArrayList<>();
            for (int p = 0; p < 4; p++) {
                int id = p;
                publishers.add(new Thread(() -> {
                    waitFor(go);
                    for (int i = 0; i < 500; i++) broker.publish("ticks", id + ":" + i);
                }));
            }
            publishers.forEach(Thread::start);
            go.countDown();
            for (Thread t : publishers) t.join(20_000);
            List<String> first = inboxes.get(0).await(2000, 10_000);
            assertEquals(2000, first.size());
            for (Inbox i : inboxes) assertEquals(first, i.await(2000, 10_000), "round " + round + ": two subscribers saw different orders");
            int[] next = new int[4];
            for (String m : first) {
                int p = Integer.parseInt(m.substring(0, 1));
                assertEquals(next[p]++, Integer.parseInt(m.substring(2)), "publisher " + p + "'s messages out of order");
            }
        }
    }

    @Test
    void aHandlerIsNeverCalledFromTwoThreadsAtOnce() throws Exception {
        Broker broker = new Broker(pool(8));
        Inbox inbox = new Inbox() {
            @Override
            void before(String m) {
                Thread.onSpinWait();
            }
        };
        broker.subscribe("busy", inbox);
        Thread other = new Thread(() -> {
            for (int i = 0; i < 1000; i++) broker.publish("busy", "o" + i);
        });
        other.start();
        for (int i = 0; i < 1000; i++) broker.publish("busy", "t" + i);
        other.join(20_000);
        assertEquals(2000, inbox.await(2000, 10_000).size());
        assertEquals(0, inbox.overlaps.get(), "the handler ran on two threads at once");
        assertTrue(inbox.threads().stream().distinct().count() >= 1);
    }

    @Test
    void aMessagePublishedAsADeliveryEndsStillArrives() throws Exception {
        // Your broker's classes are loaded rewritten, as for the race check, and its delivery threads
        // pause at random, so a message often arrives just as a delivery finds its mailbox empty.
        Scenario s = new Scenario("pubsub", "Subscription");
        Race.noisy = t -> t.getName().startsWith("delivery-");
        try {
            for (int threads : new int[] {1, 4}) {
                Object broker = s.load("pubsub.Broker").getConstructor(java.util.concurrent.Executor.class).newInstance(pool(threads));
                AtomicInteger got = new AtomicInteger();
                AtomicInteger inCall = new AtomicInteger();
                List<Integer> order = java.util.Collections.synchronizedList(new ArrayList<>());
                Scenario.call(broker, "subscribe", "pings", (Consumer<String>) m -> {
                    if (inCall.incrementAndGet() > 1) order.add(-1); // a second call while one is in progress
                    order.add(Integer.parseInt(m));
                    inCall.decrementAndGet();
                    got.incrementAndGet();
                });
                for (int i = 0; i < 300; i++) {
                    long pause = java.util.concurrent.ThreadLocalRandom.current().nextLong(1_500_000);
                    long start = System.nanoTime();
                    while (System.nanoTime() - start < pause) Thread.onSpinWait();
                    Scenario.call(broker, "publish", "pings", Integer.toString(i));
                    long until = System.nanoTime() + 2_000_000_000L;
                    while (got.get() <= i) {
                        if (System.nanoTime() > until) {
                            throw new AssertionError("message " + i + " never arrived: published just as the delivery of " + (i - 1)
                                    + " ended, it found a delivery still running and started none. Does a delivery look at the mailbox once more after it says it's done?");
                        }
                        Thread.onSpinWait();
                    }
                }
                // Bursts, so several messages are in the mailbox while deliveries start and end.
                int sent = 300;
                for (int burst = 0; burst < (threads == 1 ? 100 : 1500); burst++) {
                    int n = 1 + java.util.concurrent.ThreadLocalRandom.current().nextInt(5);
                    for (int k = 0; k < n; k++) Scenario.call(broker, "publish", "pings", Integer.toString(sent++));
                    long until = System.nanoTime() + 2_000_000_000L;
                    while (got.get() < sent) {
                        assertTrue(System.nanoTime() < until, "a burst's messages never all arrived");
                        Thread.onSpinWait();
                    }
                }
                List<Integer> expected = new ArrayList<>();
                for (int i = 0; i < sent; i++) expected.add(i);
                assertEquals(expected, new ArrayList<>(order), "the handler was called out of order, or from two threads at once (-1)");

                // Cancels on another thread while messages wait: no call may start once cancel returns.
                for (int round = 0; round < 20; round++) {
                    AtomicBoolean returned = new AtomicBoolean();
                    AtomicBoolean late = new AtomicBoolean();
                    Subscription sub = (Subscription) Scenario.call(broker, "subscribe", "late", (Consumer<String>) m -> {
                        if (returned.get()) late.set(true);
                    });
                    for (int k = 0; k < 20; k++) Scenario.call(broker, "publish", "late", "m" + k);
                    Thread canceller = new Thread(() -> {
                        sub.cancel();
                        returned.set(true);
                    });
                    canceller.start();
                    canceller.join(5_000);
                    Thread.sleep(5);
                    assertFalse(late.get(), "round " + round + ": a call started after cancel had returned. Does a delivery check "
                            + "the canceled flag inside the lock that cancel takes?");
                }
            }
        } finally {
            Race.noisy = null;
        }
    }

    @Test
    void aSlowSubscriberDelaysNoOther() throws Exception {
        Broker broker = new Broker(pool(2));
        CountDownLatch gate = gate();
        Inbox slow = new Inbox() {
            @Override
            void after(String m) {
                waitFor(gate);
            }
        };
        Inbox b = new Inbox();
        Inbox c = new Inbox();
        broker.subscribe("news", slow);
        broker.subscribe("news", b);
        broker.subscribe("news", c);
        for (int i = 0; i < 100; i++) broker.publish("news", Integer.toString(i));
        assertEquals(numbers(0, 100), b.await(100, 5000), "a subscriber stuck in its handler held up another");
        assertEquals(numbers(0, 100), c.await(100, 5000), "a subscriber stuck in its handler held up another");
        assertEquals(List.of("0"), slow.await(1, 5000), "the slow subscriber got its first message, and is stuck in its handler");
        gate.countDown();
        assertEquals(numbers(0, 100), slow.await(100, 5000), "the slow subscriber still gets everything, in order");
    }

    @Test
    void aHandlerThatThrowsStillGetsTheMessagesAfter() throws Exception {
        ExecutorService pool = pool(1);
        List<Throwable> escaped = new java.util.concurrent.CopyOnWriteArrayList<>();
        Broker broker = new Broker(task -> pool.execute(() -> {
            try {
                task.run();
            } catch (Throwable t) {
                escaped.add(t);
            }
        }));
        Inbox inbox = new Inbox() {
            @Override
            void after(String m) {
                if (m.equals("2")) throw new RuntimeException("handler failed on 2");
            }
        };
        broker.subscribe("jobs", inbox);
        for (int i = 1; i <= 4; i++) broker.publish("jobs", Integer.toString(i));
        assertEquals(List.of("1", "2", "3", "4"), inbox.await(4, 5000));
        broker.publish("jobs", "5");
        assertEquals(List.of("1", "2", "3", "4", "5"), inbox.await(5, 5000), "a message published after the failure still arrives");
        assertEquals(List.of(), escaped.stream().map(Throwable::toString).toList(),
                "the handler's exception reached the executor: it must stop at the broker");
    }

    @Test
    void subscribingAndCancellingBoundWhatArrives() throws Exception {
        Broker broker = new Broker(pool(2));
        broker.publish("feed", "before");
        Inbox inbox = new Inbox();
        Subscription s = broker.subscribe("feed", inbox);
        broker.publish("feed", "after");
        assertEquals(List.of("after"), inbox.await(1, 5000));
        s.cancel();
        broker.publish("feed", "canceled");
        s.cancel();
        Thread.sleep(200);
        assertEquals(List.of("after"), inbox.got(), "a message published after cancel arrived");

        AtomicReference<Subscription> self = new AtomicReference<>();
        Inbox selfCancelling = new Inbox() {
            @Override
            void after(String m) {
                if (m.equals("3")) self.get().cancel();
            }
        };
        CountDownLatch subscribed = new CountDownLatch(1);
        Inbox gated = new Inbox() {
            @Override
            void before(String m) {
                waitFor(subscribed);
            }
        };
        broker.subscribe("count", gated);
        self.set(broker.subscribe("count", selfCancelling));
        subscribed.countDown();
        for (int i = 1; i <= 10; i++) broker.publish("count", Integer.toString(i));
        assertEquals(numbers(1, 11), gated.await(10, 5000));
        Thread.sleep(200);
        assertEquals(List.of("1", "2", "3"), selfCancelling.got(), "cancel from inside the handler makes that call the last");
        assertTrue(Inbox.letGoOnceCancelled(broker, "feed"), "a canceled subscription's handler is still held by the broker");

        // A topic's last subscriber cancels while another subscribes to it. Whatever the broker does
        // with a topic left empty, the new subscriber gets what's published after both return. On a
        // copy whose two threads pause at random before each lock, so both orders happen.
        Scenario churn = new Scenario("pubsub", "Subscription");
        Object churned = churn.load("pubsub.Broker").getConstructor(java.util.concurrent.Executor.class).newInstance(pool(2));
        Race.noisy = t -> t.getName().startsWith("churn-");
        try {
            for (int round = 0; round < 200; round++) {
                String topic = "churn." + round;
                Subscription last = (Subscription) Scenario.call(churned, "subscribe", topic, (Consumer<String>) m -> { });
                Inbox late = new Inbox();
                Thread canceller = Scenario.fork("churn-cancel", last::cancel);
                Thread subscriber = Scenario.fork("churn-subscribe", () -> Scenario.call(churned, "subscribe", topic, late));
                Scenario.join(canceller, subscriber);
                Scenario.call(churned, "publish", topic, "after");
                assertEquals(List.of("after"), late.await(1, 5000), "round " + round + ": a subscriber that joined as the topic's "
                    + "last one canceled never got its messages: did it join a topic the broker had already let go of?");
            }
        } finally {
            Race.noisy = null;
        }
    }

    @Test
    void cancelWaitsForACallInProgress() throws Exception {
        // Ten rounds: whether a wrong cancel lets message 2 through depends on which thread wins a lock.
        for (int round = 0; round < 10; round++) {
            Broker broker = new Broker(pool(2));
            CountDownLatch gate = gate();
            Inbox inbox = new Inbox() {
                @Override
                void after(String m) {
                    waitFor(gate);
                }
            };
            Subscription s = broker.subscribe("feed", inbox);
            broker.publish("feed", "1");
            assertEquals(List.of("1"), inbox.await(1, 5000));
            broker.publish("feed", "2");
            CountDownLatch cancelled = new CountDownLatch(1);
            Thread canceller = new Thread(() -> {
                s.cancel();
                cancelled.countDown();
            });
            canceller.start();
            assertFalse(cancelled.await(100, TimeUnit.MILLISECONDS), "round " + round + ": cancel returned while the handler was still running");
            gate.countDown();
            assertTrue(cancelled.await(5, TimeUnit.SECONDS), "round " + round + ": cancel never returned after the handler did");
            Thread.sleep(50);
            assertEquals(List.of("1"), inbox.got(), "round " + round + ": message 2 was waiting when cancel was called: it must never arrive");
        }
    }

    @Test
    void badArgumentsAreRefused() {
        assertThrows(IllegalArgumentException.class, () -> new Broker(null));
        Broker broker = new Broker(pool(1));
        Consumer<String> h = m -> { };
        for (String bad : new String[] {null, "", "a b", "a..b", ".a", "a.", "caf\u00e9"}) {
            assertThrows(IllegalArgumentException.class, () -> broker.subscribe(bad, h), "subscribe to " + bad);
            assertThrows(IllegalArgumentException.class, () -> broker.publish(bad, "m"), "publish to " + bad);
        }
        for (String bad : new String[] {"orders.*", "orders.#", "#", "*"}) {
            assertThrows(IllegalArgumentException.class, () -> broker.publish(bad, "m"), "publish to " + bad);
        }
        assertThrows(IllegalArgumentException.class, () -> broker.subscribe("a", null));
        assertThrows(IllegalArgumentException.class, () -> broker.publish("a", null));
        broker.subscribe("Orders_2.created-eu", h);
        broker.publish("Orders_2.created-eu", "fine");
    }

    @Test
    void theRaceCheckFindsNothingUnordered() throws Exception {
        Scenario s = new Scenario("pubsub", "Subscription");
        ExecutorService pool = pool(2);
        java.util.concurrent.Executor told = task -> {
            Object handoff = new Object();
            Race.release(handoff);
            pool.execute(() -> {
                Race.acquire(handoff);
                task.run();
            });
        };
        Object broker = s.load("pubsub.Broker").getConstructor(java.util.concurrent.Executor.class).newInstance(told);
        List<String> seen = new ArrayList<>();
        CountDownLatch all = new CountDownLatch(10);
        Consumer<String> handler = m -> {
            Race.contents(seen, true, "the test's handler");
            seen.add(m);
            all.countDown();
        };
        Subscription sub = (Subscription) Scenario.call(broker, "subscribe", "orders", handler);
        Subscription doomed = (Subscription) Scenario.call(broker, "subscribe", "orders", (Consumer<String>) m -> { });
        // Cancels while the test publishes, with nothing but the broker to order the two.
        Thread canceller = Scenario.fork("canceller", doomed::cancel);
        Thread publisher = Scenario.fork("publisher", () -> {
            for (int i = 0; i < 5; i++) Scenario.call(broker, "publish", "orders", "p" + i);
            // Last, so that nothing this thread does afterwards orders the new subscriber for the test.
            Scenario.call(broker, "subscribe", "orders", (Consumer<String>) m -> { });
            Scenario.call(broker, "subscribe", "returns", (Consumer<String>) m -> { });
        });
        for (int i = 0; i < 5; i++) Scenario.call(broker, "publish", "orders", "t" + i);
        Scenario.join(publisher, canceller);
        Scenario.call(broker, "publish", "returns", "after the join");
        assertTrue(all.await(10, TimeUnit.SECONDS), "not every message arrived");
        sub.cancel();
        Scenario.call(broker, "publish", "orders", "after cancel");
        Scenario.assertNoRaces("two publishers, a subscriber, and another canceled on a third thread");
        assertNotEquals(0, seen.size());
    }
}
