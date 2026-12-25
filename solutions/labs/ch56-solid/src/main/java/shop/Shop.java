package shop;

import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import shop.checkout.Checkout;
import shop.checkout.Notifier;
import shop.checkout.OrderRepository;
import shop.model.Tier;
import shop.notify.EmailNotifier;
import shop.notify.Mailer;
import shop.pricing.AmountOffCoupon;
import shop.pricing.DiscountRule;
import shop.pricing.PercentOffCoupon;
import shop.pricing.TierDiscount;
import shop.pricing.WeekendBookSale;
import shop.shipping.ByOrderType;
import shop.shipping.ExpressShipping;
import shop.shipping.ShippingPolicy;
import shop.shipping.StandardShipping;
import shop.store.InMemoryOrderRepository;
import shop.tax.DeliveryFee;
import shop.tax.StateSalesTax;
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
        // learner: Step 2
        return List.of(
            new PercentOffCoupon("SAVE10", 10),
            new AmountOffCoupon("FLAT5", 500, 2500),
            new WeekendBookSale(),
            new TierDiscount(Tier.GOLD, 5));
    }

    /** The taxes the legacy code charged: state sales tax in its five states. */
    public static List<TaxRule> taxRulesAsBefore() {
        // learner: Step 2
        return List.of(new StateSalesTax(LEGACY_RATES));
    }

    /** Today's taxes: for now the same as before; Step 4 adds Colorado. */
    public static List<TaxRule> taxRules() {
        // learner: Step 2
        // learner: before Step 4: return taxRulesAsBefore();
        Map<String, Integer> rates = new HashMap<>(LEGACY_RATES);
        rates.put("CO", 290);
        return List.of(new StateSalesTax(rates), new DeliveryFee("CO", 30));
    }

    /** Standard shipping, or express when the order asks for it. */
    public static ShippingPolicy shipping() {
        // learner: Step 2
        return new ByOrderType(new StandardShipping(), new ExpressShipping());
    }

    /** Emails each placed order's receipt through the mailer. */
    public static Notifier emailNotifier(Mailer mailer) {
        // learner: Step 2
        return new EmailNotifier(mailer);
    }

    /** A new, empty repository that keeps orders in memory, numbered from ORD-1001. */
    public static OrderRepository inMemoryOrders() {
        // learner: Step 3
        return new InMemoryOrderRepository();
    }

    /** Checkout with exactly the legacy code's rules: the golden master compares the two. */
    public static Checkout asBefore(Clock clock, OrderRepository orders, Notifier notifier) {
        // learner: Step 3
        return new Checkout(discountRules(), taxRulesAsBefore(), shipping(), orders, notifier, clock);
    }

    /** Checkout with today's rules. */
    public static Checkout standard(Clock clock, OrderRepository orders, Notifier notifier) {
        // learner: Step 3
        return new Checkout(discountRules(), taxRules(), shipping(), orders, notifier, clock);
    }
}
