// learner: new file (Step 2)
package shop.pricing;

import java.time.LocalDate;

import shop.model.Order;

/** A coupon code worth a fixed amount when the subtotal reaches a minimum. */
public final class AmountOffCoupon implements DiscountRule {

    private final String code;
    private final long amountCents;
    private final long minimumCents;

    public AmountOffCoupon(String code, long amountCents, long minimumCents) {
        this.code = code;
        this.amountCents = amountCents;
        this.minimumCents = minimumCents;
    }

    @Override
    public long discountCents(Order order, long subtotalCents, long remainingCents, LocalDate today) {
        if (!Coupons.matches(order, code) || subtotalCents < minimumCents) {
            return 0;
        }
        return Math.min(amountCents, remainingCents);
    }
}
