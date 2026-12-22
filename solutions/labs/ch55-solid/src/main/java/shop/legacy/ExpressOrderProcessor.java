package shop.legacy;

/** Express orders pay a flat $14.99 to ship, whatever they cost. */
public class ExpressOrderProcessor extends OrderProcessor {

    @Override
    protected long shippingCents(long afterDiscount) {
        return 1499;
    }
}
