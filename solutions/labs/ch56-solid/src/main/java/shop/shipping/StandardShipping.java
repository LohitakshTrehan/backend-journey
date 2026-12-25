// learner: new file (Step 2)
package shop.shipping;

import shop.model.Order;

/** Free from $50 after discounts, $5.99 below that. */
public final class StandardShipping implements ShippingPolicy {

    @Override
    public long shippingCents(Order order, long afterDiscountCents) {
        return afterDiscountCents >= 5000 ? 0 : 599;
    }
}
