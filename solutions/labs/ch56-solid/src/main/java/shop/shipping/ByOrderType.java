// learner: new file (Step 2)
package shop.shipping;

import shop.model.Order;

/** Picks the policy each order asked for: composition where the legacy code used a subclass. */
public final class ByOrderType implements ShippingPolicy {

    private final ShippingPolicy standard;
    private final ShippingPolicy express;

    public ByOrderType(ShippingPolicy standard, ShippingPolicy express) {
        this.standard = standard;
        this.express = express;
    }

    @Override
    public long shippingCents(Order order, long afterDiscountCents) {
        return (order.express() ? express : standard).shippingCents(order, afterDiscountCents);
    }
}
