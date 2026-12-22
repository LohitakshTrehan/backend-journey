package shop;

import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import shop.checkout.Checkout;
import shop.checkout.Notifier;
import shop.checkout.OrderRepository;
import shop.model.Tier;
import shop.notify.Mailer;
import shop.pricing.DiscountRule;
import shop.shipping.ShippingPolicy;
import shop.tax.TaxRule;

/**
 * The composition root: the one place that names concrete classes and wires them together.
 * Tests reach the design through these methods, so the classes behind them are yours to name.
 */
public final class Shop {

    private Shop() {
    }

    /** The legacy code's rates, in basis points. */
    static final Map<String, Integer> LEGACY_RATES = Map.of("CA", 725, "NY", 400, "TX", 625, "WA", 650, "OR", 0);

    /** Every discount, in the order the legacy code applied them: coupons, the weekend sale, then tiers. */
    public static List<DiscountRule> discountRules() {
        throw new UnsupportedOperationException("discountRules: not written yet (Step 2)");
    }

    /** The taxes the legacy code charged: state sales tax in its five states. */
    public static List<TaxRule> taxRulesAsBefore() {
        throw new UnsupportedOperationException("taxRulesAsBefore: not written yet (Step 2)");
    }

    /** Today's taxes: for now the same as before; Step 4 adds Colorado. */
    public static List<TaxRule> taxRules() {
        throw new UnsupportedOperationException("taxRules: not written yet (Step 2)");
    }

    /** Standard shipping, or express when the order asks for it. */
    public static ShippingPolicy shipping() {
        throw new UnsupportedOperationException("shipping: not written yet (Step 2)");
    }

    /** Emails each placed order's receipt through the mailer. */
    public static Notifier emailNotifier(Mailer mailer) {
        throw new UnsupportedOperationException("emailNotifier: not written yet (Step 2)");
    }

    /** A new, empty repository that keeps orders in memory, numbered from ORD-1001. */
    public static OrderRepository inMemoryOrders() {
        throw new UnsupportedOperationException("inMemoryOrders: not written yet (Step 3)");
    }

    /** Checkout with exactly the legacy code's rules: the golden master compares the two. */
    public static Checkout asBefore(Clock clock, OrderRepository orders, Notifier notifier) {
        throw new UnsupportedOperationException("asBefore: not written yet (Step 3)");
    }

    /** Checkout with today's rules. */
    public static Checkout standard(Clock clock, OrderRepository orders, Notifier notifier) {
        throw new UnsupportedOperationException("standard: not written yet (Step 3)");
    }
}
