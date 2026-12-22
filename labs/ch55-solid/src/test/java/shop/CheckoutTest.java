package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import shop.checkout.Checkout;
import shop.checkout.PlacedOrder;
import shop.model.Category;
import shop.model.Line;
import shop.model.Order;
import shop.model.Receipt;
import shop.model.Tier;

/** Step 3: checkout on fakes, so each test sees exactly what checkout asked of its parts. */
class CheckoutTest {

    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);
    private static final LocalDate SATURDAY = LocalDate.of(2027, 1, 9);

    private final List<String> calls = new ArrayList<>();
    private final Fakes.Repository orders = new Fakes.Repository(calls);
    private final Fakes.Told told = new Fakes.Told(calls);

    @Test
    void itTakesAnIdThenSavesThenTells() {
        Order order = order("CA", new Line("TY-1", Category.TOY, 1999, 2));
        Receipt receipt = checkout(MONDAY).place(order);
        assertEquals(List.of("nextId", "save", "notify"), calls);
        assertEquals("T-1", receipt.orderId());
        PlacedOrder placed = orders.saved.get(0);
        assertEquals(new PlacedOrder("T-1", "C9", "ada@example.com", receipt.totalCents(), receipt.render()), placed);
        assertSame(placed, told.orders.get(0));
        assertEquals(3998 + 290 + 599, receipt.totalCents());
    }

    @Test
    void aFailedSaveTellsNobody() {
        orders.failSave = new IllegalStateException("disk full");
        Order order = order("CA", new Line("TY-1", Category.TOY, 1999, 1));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> checkout(MONDAY).place(order));
        assertEquals("disk full", e.getMessage());
        assertEquals(List.of("nextId", "save"), calls, "the legacy code emailed first; the new design must not");
        assertTrue(told.orders.isEmpty());
    }

    @Test
    void aRefusedOrderTakesNoIdAndTouchesNothing() {
        assertRefused(order("CA"), "order has no lines");
        assertRefused(new Order("C9", "ada@example.com", Tier.REGULAR, "CA", null, null, false), "order has no lines");
        assertRefused(order("CA", new Line("TY-1", Category.TOY, 100, 1), new Line("TY-2", Category.TOY, 100, 0)),
            "bad quantity for TY-2");
        assertRefused(order("CA", new Line("TY-3", Category.TOY, 100, 100)), "bad quantity for TY-3");
        assertRefused(order("ZZ", new Line("TY-4", Category.TOY, 100, 1)), "we don't ship to ZZ");
        assertEquals(List.of(), calls);
    }

    @Test
    void theDayComesFromTheClock() {
        Order order = order("OR", new Line("BO-1", Category.BOOK, 3000, 1));
        long weekday = checkout(MONDAY).place(order).discountCents();
        long weekend = checkout(SATURDAY).place(order).discountCents();
        assertEquals(0, weekday);
        assertEquals(600, weekend);
        assertNotEquals(weekday, weekend);
    }

    private void assertRefused(Order order, String message) {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> checkout(MONDAY).place(order));
        assertEquals(message, e.getMessage());
    }

    private Checkout checkout(LocalDate day) {
        return Shop.asBefore(Fakes.on(day), orders, told);
    }

    private static Order order(String state, Line... lines) {
        return new Order("C9", "ada@example.com", Tier.REGULAR, state, List.of(lines), null, false);
    }
}
