package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import shop.checkout.Checkout;
import shop.model.Category;
import shop.model.Line;
import shop.model.Order;
import shop.model.Tier;
import shop.tax.TaxRule;

/**
 * Step 4: the shop now ships to Colorado. Its state tax is 2.9%, and every delivery there with at
 * least one taxable line pays a 30-cent delivery fee, on its own receipt line after the tax. Add
 * the fee as a new class, and change only the composition root.
 */
class DeliveryFeeTest {

    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);

    @Test
    void coloradoPaysTaxThenTheFee() {
        for (TaxRule rule : Shop.taxRules()) {
            Fakes.livesIn("shop.tax", rule);
        }
        String receipt = standard().place(order("CO", new Line("EL-1", Category.ELECTRONICS, 10000, 1),
            new Line("FD-1", Category.FOOD, 500, 2), new Line("CL-1", Category.CLOTHING, 1000, 2))).render();
        assertEquals("""
            Order ORD-1001
              1 x EL-1 @ $100.00 = $100.00
              2 x FD-1 @ $5.00 = $10.00
              2 x CL-1 @ $10.00 = $20.00
            Subtotal: $130.00
            Tax: $3.48
            Delivery fee: $0.30
            Shipping: $0.00
            Total: $133.78
            """, receipt);
        // One fee per delivery, whatever is taxable in it: even a 1-cent item whose tax rounds to $0.00.
        for (Category category : new Category[] {Category.BOOK, Category.CLOTHING, Category.ELECTRONICS, Category.TOY}) {
            String cheap = standard().place(order("CO", new Line("XX-1", category, 1, 1))).render();
            assertTrue(cheap.contains("Delivery fee: $0.30\n"), category + " is taxable, so it pays the fee:\n" + cheap);
        }
    }

    @Test
    void noFeeWithoutATaxableLine() {
        String receipt = standard().place(order("CO", new Line("FD-1", Category.FOOD, 500, 2))).render();
        assertEquals("""
            Order ORD-1001
              2 x FD-1 @ $5.00 = $10.00
            Subtotal: $10.00
            Tax: $0.00
            Shipping: $5.99
            Total: $15.99
            """, receipt);
    }

    @Test
    void everyOtherStateIsUnchanged() {
        List<String> before = new ArrayList<>();
        List<String> now = new ArrayList<>();
        for (OrderGenerator.Dated dated : OrderGenerator.orders(7, 1000, OrderGenerator.LEGACY_STATES)) {
            Checkout asBefore = Shop.asBefore(Fakes.on(dated.day()), Shop.inMemoryOrders(), placed -> { });
            Checkout standard = Shop.standard(Fakes.on(dated.day()), Shop.inMemoryOrders(), placed -> { });
            before.add(Fakes.outcome(() -> asBefore.place(dated.order()).render()));
            now.add(Fakes.outcome(() -> standard.place(dated.order()).render()));
        }
        assertEquals(before, now);
    }

    @Test
    void theLegacyRulesStillRefuseColorado() {
        Order order = order("CO", new Line("EL-1", Category.ELECTRONICS, 10000, 1));
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
            () -> Shop.asBefore(Fakes.on(MONDAY), Shop.inMemoryOrders(), placed -> { }).place(order));
        assertEquals("we don't ship to CO", e.getMessage());
    }

    private static Checkout standard() {
        return Shop.standard(Fakes.on(MONDAY), Shop.inMemoryOrders(), placed -> { });
    }

    private static Order order(String state, Line... lines) {
        return new Order("C3", "ada@example.com", Tier.REGULAR, state, List.of(lines), null, false);
    }
}
