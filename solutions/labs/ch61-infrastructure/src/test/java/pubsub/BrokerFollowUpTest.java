// learner: follow-up (Step 6)
package pubsub;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * Each message is its topic's name. A subscriber gets one thread's messages in the order published,
 * so once the last message it should get has arrived, anything it shouldn't have got would have
 * arrived before: the checks need no sleeping.
 */
@Timeout(60)
class BrokerFollowUpTest {
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    @AfterEach
    void stop() {
        pool.shutdownNow();
    }

    private static void publishAll(Broker broker, String... topics) {
        for (String t : topics) broker.publish(t, t);
    }

    @Test
    void aStarMatchesExactlyOnePart() throws Exception {
        Broker broker = new Broker(pool);
        Inbox orders = new Inbox();
        Inbox created = new Inbox();
        Inbox middle = new Inbox();
        broker.subscribe("orders.*", orders);
        broker.subscribe("*.created", created);
        broker.subscribe("orders.*.created", middle);
        publishAll(broker, "orders.created", "orders.eu.created", "orders", "payments.created", "orders.paid", "orders.eu", "created",
                "Orders.created", "end.CREATED", "orders.end", "end.created", "orders.end.created");
        assertEquals(List.of("orders.created", "orders.paid", "orders.eu", "orders.end"), orders.await(4, 5000), "parts compare exactly, case included");
        assertEquals(List.of("orders.created", "payments.created", "Orders.created", "end.created"), created.await(4, 5000), "parts compare exactly, case included");
        assertEquals(List.of("orders.eu.created", "orders.end.created"), middle.await(2, 5000));
    }

    @Test
    void aHashMatchesAnyNumberOfPartsAtTheEnd() throws Exception {
        Broker broker = new Broker(pool);
        Inbox orders = new Inbox();
        Inbox everything = new Inbox();
        Inbox below = new Inbox();
        broker.subscribe("orders.#", orders);
        broker.subscribe("#", everything);
        broker.subscribe("orders.*.#", below);
        String[] topics = {"orders", "orders.created", "orders.eu.created", "ordersx", "payments", "payments.orders", "orders.zz.end"};
        publishAll(broker, topics);
        assertEquals(List.of("orders", "orders.created", "orders.eu.created", "orders.zz.end"), orders.await(4, 5000));
        assertEquals(List.of(topics), everything.await(7, 5000));
        assertEquals(List.of("orders.created", "orders.eu.created", "orders.zz.end"), below.await(3, 5000));
        assertTrue(Inbox.letGoOnceCancelled(broker, "orders.#"), "a canceled wildcard subscription's handler is still held by the broker");
        assertTrue(Inbox.topicLetGoOncePublished(broker, "orders"), "publishing to a topic only wildcard subscribers match left "
            + "something in the broker that holds its name: with per-entity topics, that grows without end");
    }

    @Test
    void wildcardAndPlainSubscribersShareOneOrder() throws Exception {
        Broker broker = new Broker(pool);
        List<Inbox> inboxes = new ArrayList<>();
        for (String pattern : new String[] {"orders.created", "orders.*", "orders.#", "#", "*.created"}) {
            Inbox i = new Inbox();
            broker.subscribe(pattern, i);
            inboxes.add(i);
        }
        CountDownLatch go = new CountDownLatch(1);
        List<Thread> publishers = new ArrayList<>();
        for (int p = 0; p < 4; p++) {
            int id = p;
            publishers.add(new Thread(() -> {
                try {
                    go.await();
                } catch (InterruptedException e) {
                    return;
                }
                for (int i = 0; i < 300; i++) broker.publish("orders.created", id + ":" + i);
            }));
        }
        publishers.forEach(Thread::start);
        go.countDown();
        for (Thread t : publishers) t.join(20_000);
        List<String> first = inboxes.get(0).await(1200, 10_000);
        assertEquals(1200, first.size());
        for (Inbox i : inboxes) assertEquals(first, i.await(1200, 10_000), "a wildcard subscriber saw the topic's messages in another order");

        Inbox one = new Inbox(), two = new Inbox();
        broker.subscribe("audit.#", one);
        broker.subscribe("*.login", two);
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> auditors = new ArrayList<>();
        for (int p = 0; p < 4; p++) {
            int id = p;
            auditors.add(new Thread(() -> {
                try {
                    start.await();
                } catch (InterruptedException e) {
                    return;
                }
                for (int i = 0; i < 300; i++) broker.publish("audit.login", id + ":" + i);
            }));
        }
        auditors.forEach(Thread::start);
        start.countDown();
        for (Thread t : auditors) t.join(20_000);
        assertEquals(one.await(1200, 10_000), two.await(1200, 10_000),
                "a topic with only wildcard subscribers: they saw its messages in two orders");

        Inbox mixed = new Inbox();
        broker.subscribe("orders.*", mixed);
        List<String> sent = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            String topic = i % 2 == 0 ? "orders.created" : "orders.paid";
            broker.publish(topic, topic + ":" + i);
            sent.add(topic + ":" + i);
        }
        assertEquals(sent, mixed.await(200, 10_000), "one thread's messages on two topics reached a wildcard subscriber out of order");
    }

    @Test
    void patternsAreCheckedAndPublishTakesOnlyATopic() throws Exception {
        Broker broker = new Broker(pool);
        Consumer<String> h = m -> { };
        for (String bad : new String[] {"ord*", "orders.#.created", "orders.**", "#.orders", "orders.", "*.", "", "a b.*"}) {
            assertThrows(IllegalArgumentException.class, () -> broker.subscribe(bad, h), "subscribe to " + bad);
        }
        for (String bad : new String[] {"orders.*", "#", "*", "orders.#"}) {
            assertThrows(IllegalArgumentException.class, () -> broker.publish(bad, "m"), "publish to " + bad);
        }
        Inbox wild = new Inbox();
        Inbox plain = new Inbox();
        Subscription s = broker.subscribe("orders.#", wild);
        broker.subscribe("orders.b", plain);
        broker.publish("orders.a", "a");
        assertEquals(List.of("a"), wild.await(1, 5000));
        s.cancel();
        broker.publish("orders.b", "b");
        assertEquals(List.of("b"), plain.await(1, 5000));
        Thread.sleep(200);
        assertEquals(List.of("a"), wild.got(), "a canceled wildcard subscriber got a message");
    }
}
