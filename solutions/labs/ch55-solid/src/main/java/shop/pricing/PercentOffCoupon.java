// learner: new file (Step 2)
package shop.pricing;

import java.time.LocalDate;

import shop.model.Order;

/** A coupon code worth a percentage of the subtotal, rounded down to the cent. */
public final class PercentOffCoupon implements DiscountRule {

    private final String code;
    private final int percent;

    public PercentOffCoupon(String code, int percent) {
        this.code = code;
        this.percent = percent;
    }

    @Override
    public long discountCents(Order order, long subtotalCents, long remainingCents, LocalDate today) {
        if (!Coupons.matches(order, code)) {
            return 0;
        }
        return Math.min(subtotalCents * percent / 100, remainingCents);
    }
}
