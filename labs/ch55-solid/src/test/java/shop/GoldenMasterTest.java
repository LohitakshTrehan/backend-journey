package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import shop.checkout.Checkout;
import shop.checkout.PlacedOrder;
import shop.legacy.LegacyDb;
import shop.legacy.Smtp;

/**
 * Step 3: the golden master. Thousands of seeded orders go through the legacy processor and
 * through the new design; every receipt, error, saved row and email must match exactly.
 */
class GoldenMasterTest {

    private static final int ORDERS = 3000;

    @BeforeEach
    void freshGlobals() {
        LegacyDb.INSTANCE.clear();
        Smtp.clear();
    }

    @Test
    void everyReceiptAndErrorMatches() {
        List<String> legacy = new ArrayList<>();
        List<String> current = new ArrayList<>();
        run(legacy, current, new Fakes.Recording(Shop.inMemoryOrders()), new Fakes.Told(new ArrayList<>()));
        assertEquals(orders().size(), current.size());
        for (int i = 0; i < legacy.size(); i++) {
            assertEquals(legacy.get(i), current.get(i), "order " + i + " of the golden master");
        }
    }

    @Test
    void theSameRowsAreSavedAndTheSameEmailsSent() {
        Fakes.Recording orders = new Fakes.Recording(Shop.inMemoryOrders());
        Fakes.Told told = new Fakes.Told(new ArrayList<>());
        run(new ArrayList<>(), new ArrayList<>(), orders, told);

        List<String> legacyRows = LegacyDb.INSTANCE.rows().stream()
            .map(r -> r.id() + "|" + r.customerId() + "|" + r.totalCents() + "|" + r.receipt()).toList();
        List<String> rows = orders.saved.stream()
            .map(o -> o.id() + "|" + o.customerId() + "|" + o.totalCents() + "|" + o.receipt()).toList();
        assertEquals(legacyRows, rows);

        List<String> legacyMail = Smtp.outbox().stream().map(m -> m.to() + "|" + m.subject() + "|" + m.body()).toList();
        List<String> mail = new ArrayList<>();
        for (PlacedOrder placed : told.orders) {
            Shop.emailNotifier((to, subject, body) -> mail.add(to + "|" + subject + "|" + body)).orderPlaced(placed);
        }
        assertEquals(legacyMail, mail);
    }

    /** The edge cases first, then thousands of seeded orders. */
    private static List<OrderGenerator.Dated> orders() {
        List<OrderGenerator.Dated> orders = new ArrayList<>(OrderGenerator.edges());
        orders.addAll(OrderGenerator.orders(42, ORDERS, OrderGenerator.LEGACY_STATES));
        return orders;
    }

    private static void run(List<String> legacy, List<String> current, Fakes.Recording orders, Fakes.Told told) {
        for (OrderGenerator.Dated dated : orders()) {
            legacy.add(Fakes.outcome(() -> Fakes.legacy(dated.order().express(), dated.day()).process(dated.order())));
            Checkout checkout = Shop.asBefore(Fakes.on(dated.day()), orders, told);
            current.add(Fakes.outcome(() -> checkout.place(dated.order()).render()));
        }
    }
}
