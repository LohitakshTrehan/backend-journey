// learner: new file (Step 2)
package shop.pricing;

import java.time.LocalDate;

import shop.model.Order;
import shop.model.Tier;

/** A tier's percentage off whatever is left, rounded half up. */
public final class TierDiscount implements DiscountRule {

    private final Tier tier;
    private final int percent;

    public TierDiscount(Tier tier, int percent) {
        this.tier = tier;
        this.percent = percent;
    }

    @Override
    public long discountCents(Order order, long subtotalCents, long remainingCents, LocalDate today) {
        if (order.tier() != tier) {
            return 0;
        }
        return (remainingCents * percent + 50) / 100;
    }
}
