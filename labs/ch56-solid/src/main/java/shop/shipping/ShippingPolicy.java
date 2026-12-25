package shop.shipping;

import shop.model.Order;

/** What an order pays to ship, given its price after discounts. Never negative. */
public interface ShippingPolicy {

    long shippingCents(Order order, long afterDiscountCents);
}
