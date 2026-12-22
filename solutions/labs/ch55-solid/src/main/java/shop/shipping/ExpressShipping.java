// learner: new file (Step 2)
package shop.shipping;

import shop.model.Order;

/** A flat $14.99, whatever the order costs. */
public final class ExpressShipping implements ShippingPolicy {

    @Override
    public long shippingCents(Order order, long afterDiscountCents) {
        return 1499;
    }
}
