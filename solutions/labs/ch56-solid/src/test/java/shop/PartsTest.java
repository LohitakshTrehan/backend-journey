package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import shop.checkout.PlacedOrder;
import shop.model.Category;
import shop.model.Charge;
import shop.model.Line;
import shop.model.Order;
import shop.model.Tier;
import shop.pricing.DiscountRule;
import shop.tax.TaxRule;

/** Step 2: the rules, shipping and the email, each on its own, reached through {@link Shop}. */
class PartsTest {

    private static final LocalDate FRIDAY = LocalDate.of(2027, 1, 8);
    private static final LocalDate SATURDAY = LocalDate.of(2027, 1, 9);
    private static final LocalDate SUNDAY = LocalDate.of(2027, 1, 10);
    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);

    @Test
    void couponsReadTheCodeLoosely() {
        assertEquals(199, discount(order("CA", Tier.REGULAR, "SAVE10", toy(1999)), MONDAY));
        assertEquals(199, discount(order("CA", Tier.REGULAR, " save10 ", toy(1999)), MONDAY));
        assertEquals(500, discount(order("CA", Tier.REGULAR, "flat5", toy(2500)), MONDAY));
        assertEquals(0, discount(order("CA", Tier.REGULAR, "FLAT5", toy(2499)), MONDAY));
        assertEquals(0, discount(order("CA", Tier.REGULAR, "SAVE20", toy(2500)), MONDAY));
        assertEquals(0, discount(order("CA", Tier.REGULAR, "SAVE100", toy(2500)), MONDAY), "a code that only starts with SAVE10 isn't SAVE10");
        // The legacy code upper-cases, then compares: the ligature \uFB02 upper-cases to FL, so "\uFB02at5" is FLAT5.
        assertEquals(500, discount(order("CA", Tier.REGULAR, "\uFB02at5", toy(2500)), MONDAY), "read the code as the legacy code does");
        assertEquals(0, discount(order("CA", Tier.REGULAR, null, toy(2500)), MONDAY));
        // A coupon reads the subtotal, even when earlier discounts left less: 10% of 2,000, and
        // FLAT5's minimum checked against the 2,500 subtotal, not the 2,000 left.
        assertEquals(200, discountWithLeft(order("CA", Tier.REGULAR, "SAVE10", toy(2000)), 1500));
        assertEquals(500, discountWithLeft(order("CA", Tier.REGULAR, "FLAT5", toy(2500)), 2000));
        // With less left than its $5, a coupon takes what is left, as Hint 2's contract says.
        assertEquals(300, discountWithLeft(order("CA", Tier.REGULAR, "FLAT5", toy(2500)), 300));
        // An order copies its lines, so changing the caller's list afterward changes nothing.
        List<Line> lines = new ArrayList<>(List.of(toy(1000)));
        Order copied = order("CA", Tier.REGULAR, null, lines.toArray(Line[]::new));
        Order kept = new Order("C1", "a@example.com", Tier.REGULAR, "CA", lines, null, false);
        lines.add(toy(5000));
        assertEquals(copied.lines(), kept.lines());
    }

    @Test
    void goldComesLastAndRoundsHalfUp() {
        assertEquals(51, discount(order("CA", Tier.GOLD, null, toy(1010)), MONDAY));
        assertEquals(50, discount(order("CA", Tier.GOLD, null, toy(1009)), MONDAY));
        // SAVE10 takes 100 of 1,000; gold takes 5% of the 900 left: 45.
        assertEquals(145, discount(order("CA", Tier.GOLD, "SAVE10", toy(1000)), MONDAY));
        // The weekend sale takes 400 of 2,000; gold takes 5% of the 1,600 left: 80.
        assertEquals(480, discount(order("CA", Tier.GOLD, null, new Line("BO-1", Category.BOOK, 2000, 1)), SUNDAY));
    }

    @Test
    void booksAreOnSaleOnlyAtWeekends() {
        Order books = order("CA", Tier.REGULAR, null, new Line("BO-1", Category.BOOK, 1999, 2),
            new Line("BO-2", Category.BOOK, 1001, 1), toy(5000));
        assertEquals(799 + 200, discount(books, SATURDAY));
        assertEquals(799 + 200, discount(books, SUNDAY));
        assertEquals(0, discount(books, FRIDAY));
        assertEquals(0, discount(books, MONDAY));
    }

    @Test
    void salesTaxGoesLineByLine() {
        assertEquals(new Charge("Tax", 145), tax(order("CA", Tier.REGULAR, null, toy(1999))));
        // Each line rounds on its own: two 7-cent lines pay 1 cent each (0.51 rounds up), where
        // one 14-cent line would pay 1 cent in all.
        assertEquals(new Charge("Tax", 2), tax(order("CA", Tier.REGULAR, null, toy(7), toy(7))));
        assertEquals(new Charge("Tax", 1), tax(order("CA", Tier.REGULAR, null, toy(14))));
        assertEquals(new Charge("Tax", 440), tax(order("NY", Tier.REGULAR, null,
            new Line("CL-1", Category.CLOTHING, 10999, 3), new Line("CL-2", Category.CLOTHING, 11000, 1))));
        // Outside New York, clothing is taxed at any price; food never is.
        assertEquals(new Charge("Tax", 797), tax(order("CA", Tier.REGULAR, null,
            new Line("CL-3", Category.CLOTHING, 10999, 1), new Line("FD-1", Category.FOOD, 5000, 1))));
        assertEquals(new Charge("Tax", 0), tax(order("WA", Tier.REGULAR, null, new Line("FD-2", Category.FOOD, 5000, 2))));
        assertEquals(new Charge("Tax", 0), tax(order("OR", Tier.REGULAR, null, toy(5000))));
    }

    @Test
    void anUnknownStateIsRefused() {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
            () -> tax(order("ZZ", Tier.REGULAR, null, toy(1000))));
        assertEquals("we don't ship to ZZ", e.getMessage());
    }

    @Test
    void shippingIsFreeFromFiftyDollarsUnlessExpress() {
        Order standard = order("CA", Tier.REGULAR, null, toy(1000));
        Order express = new Order("C1", "a@example.com", Tier.REGULAR, "CA", List.of(toy(1000)), null, true);
        Fakes.livesIn("shop.shipping", Shop.shipping());
        assertEquals(599, Shop.shipping().shippingCents(standard, 4999));
        assertEquals(0, Shop.shipping().shippingCents(standard, 5000));
        assertEquals(1499, Shop.shipping().shippingCents(express, 4999));
        assertEquals(1499, Shop.shipping().shippingCents(express, 50000));
    }

    @Test
    void theEmailCarriesTheReceipt() {
        List<String> sent = new ArrayList<>();
        Fakes.livesIn("shop.notify", Shop.emailNotifier((to, subject, body) -> sent.add(to + "|" + subject + "|" + body)))
            .orderPlaced(new PlacedOrder("ORD-1042", "C7", "grace@example.com", 1234, "the receipt\n"));
        assertEquals(List.of("grace@example.com|Order ORD-1042 confirmed|the receipt\n"), sent);
    }

    private static Line toy(long cents) {
        return new Line("TY-1", Category.TOY, cents, 1);
    }

    private static Order order(String state, Tier tier, String coupon, Line... lines) {
        return new Order("C1", "a@example.com", tier, state, List.of(lines), coupon, false);
    }

    /** Every discount rule on a Monday, each told that only {@code left} of the subtotal is left. */
    private static long discountWithLeft(Order order, long left) {
        long subtotal = order.lines().stream().mapToLong(Line::amountCents).sum();
        long discount = 0;
        for (DiscountRule rule : Shop.discountRules()) {
            discount += rule.discountCents(order, subtotal, left, MONDAY);
        }
        return discount;
    }

    /** Every discount rule, in the order the shop applies them. */
    private static long discount(Order order, LocalDate day) {
        long subtotal = order.lines().stream().mapToLong(Line::amountCents).sum();
        long discount = 0;
        for (DiscountRule rule : Shop.discountRules()) {
            discount += Fakes.livesIn("shop.pricing", rule).discountCents(order, subtotal, subtotal - discount, day);
        }
        return discount;
    }

    private static Charge tax(Order order) {
        List<TaxRule> rules = Shop.taxRulesAsBefore();
        assertEquals(1, rules.size(), "the legacy code had one tax rule");
        Optional<Charge> charge = Fakes.livesIn("shop.tax", rules.get(0)).charge(order, MONDAY);
        return charge.orElseThrow(() -> new AssertionError("sales tax always shows, even when it is $0.00"));
    }
}
