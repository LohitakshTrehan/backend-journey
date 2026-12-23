package shop.pricing;

import java.time.LocalDate;

import shop.model.Order;

/**
 * One discount the shop offers. Checkout asks each rule in turn, and subtracts what it returns.
 *
 * <p>The contract every rule keeps, so checkout can call any rule in any position:
 * <ul>
 *   <li>the result is between 0 and {@code remainingCents}, both included;</li>
 *   <li>the same arguments always give the same result;</li>
 *   <li>it never changes the order, and never throws for an order checkout accepted.</li>
 * </ul>
 */
public interface DiscountRule {

    /**
     * How much this rule takes off the order.
     *
     * @param order          the order being placed
     * @param subtotalCents  the order's price before any discount
     * @param remainingCents what is left after the rules before this one (at most the subtotal)
     * @param today          the day the order is placed
     * @return the discount, in cents
     */
    long discountCents(Order order, long subtotalCents, long remainingCents, LocalDate today);
}
