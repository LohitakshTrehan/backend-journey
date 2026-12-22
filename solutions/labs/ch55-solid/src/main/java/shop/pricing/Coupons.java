// learner: new file (Step 2)
package shop.pricing;

import java.util.Locale;

import shop.model.Order;

/** How a typed coupon code is read: spaces around it and letter case don't matter. */
final class Coupons {

    private Coupons() {
    }

    static boolean matches(Order order, String code) {
        return order.coupon() != null && order.coupon().trim().toUpperCase(Locale.ROOT).equals(code);
    }
}
