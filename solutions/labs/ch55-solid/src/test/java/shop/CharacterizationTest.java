package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.LocalDate;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import shop.legacy.LegacyDb;
import shop.legacy.Smtp;
import shop.model.Category;
import shop.model.Line;
import shop.model.Order;
import shop.model.Tier;

/**
 * Step 1: pin what the legacy code does today, before changing anything. Each test runs the
 * legacy processor on one order. Run them, read the value each one actually got from its failure
 * message, and write that value in place of the 0. A characterization test records what the
 * code does, not what it should do.
 */
class CharacterizationTest {

    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 4);
    private static final LocalDate SATURDAY = LocalDate.of(2027, 1, 9);

    @BeforeEach
    void freshGlobals() {
        LegacyDb.INSTANCE.clear();
        Smtp.clear();
    }

    @Test
    void save10RoundsDown() {
        String receipt = place(order("CA", Tier.REGULAR, "SAVE10", false, new Line("TY-101", Category.TOY, 1999, 1)), MONDAY);
        assertEquals(199, cents(receipt, "Discount")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Discount"));
    }

    @Test
    void flat5NeedsTwentyFiveDollars() {
        String receipt = place(order("TX", Tier.REGULAR, "FLAT5", false, new Line("TY-102", Category.TOY, 2499, 1)), MONDAY);
        assertEquals(3254, cents(receipt, "Total")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Total"));
    }

    @Test
    void taxIgnoresDiscounts() {
        String receipt = place(order("CA", Tier.REGULAR, "SAVE10", false, new Line("EL-401", Category.ELECTRONICS, 10000, 1)), MONDAY);
        assertEquals(725, cents(receipt, "Tax")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Tax"));
    }

    @Test
    void newYorkClothingUnder110IsUntaxed() {
        String receipt = place(order("NY", Tier.REGULAR, null, false,
            new Line("CL-301", Category.CLOTHING, 10999, 1), new Line("CL-302", Category.CLOTHING, 11000, 1)), MONDAY);
        assertEquals(440, cents(receipt, "Tax")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Tax"));
    }

    @Test
    void goldRoundsHalfUp() {
        String receipt = place(order("OR", Tier.GOLD, null, false, new Line("TY-103", Category.TOY, 1010, 1)), MONDAY);
        assertEquals(51, cents(receipt, "Discount")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Discount"));
    }

    @Test
    void booksAreOnSaleAtWeekends() {
        String receipt = place(order("CA", Tier.REGULAR, null, false,
            new Line("BO-201", Category.BOOK, 2000, 2), new Line("TY-104", Category.TOY, 1000, 1)), SATURDAY);
        assertEquals(800, cents(receipt, "Discount")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Discount"));
    }

    @Test
    void expressAlwaysPays() {
        String receipt = place(order("WA", Tier.REGULAR, null, true, new Line("EL-402", Category.ELECTRONICS, 6000, 1)), MONDAY);
        assertEquals(1499, cents(receipt, "Shipping")); // starter: assertEquals(0 /* fill in (Step 1) */, cents(receipt, "Shipping"));
    }

    @Test
    void theEmailGoesOutBeforeTheSave() {
        LegacyDb.INSTANCE.setReadOnly(true);
        Order order = order("CA", Tier.REGULAR, null, false, new Line("TY-105", Category.TOY, 1500, 1));
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> place(order, MONDAY));
        assertEquals("database is read-only", e.getMessage());
        assertEquals(1, Smtp.outbox().size()); // starter: assertEquals(0 /* fill in (Step 1) */, Smtp.outbox().size());
    }

    private static Order order(String state, Tier tier, String coupon, boolean express, Line... lines) {
        return new Order("C100", "ada@example.com", tier, state, List.of(lines), coupon, express);
    }

    private static String place(Order order, LocalDate day) {
        return Fakes.legacy(order.express(), day).process(order);
    }

    /** The amount on the receipt line that starts with the label, in cents: "Tax: $7.25" gives 725. */
    static long cents(String receipt, String label) {
        Matcher m = Pattern.compile("(?m)^" + label + ": -?\\$(\\d+)\\.(\\d\\d)$").matcher(receipt);
        if (!m.find()) {
            throw new AssertionError("no " + label + " line in:\n" + receipt);
        }
        return Long.parseLong(m.group(1)) * 100 + Long.parseLong(m.group(2));
    }
}
