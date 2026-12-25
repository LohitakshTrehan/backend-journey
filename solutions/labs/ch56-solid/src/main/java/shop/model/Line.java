package shop.model;

/** One line of an order: a product, its unit price in cents, and how many. */
public record Line(String sku, Category category, long unitCents, int quantity) {

    /** The line's price before any discount. */
    public long amountCents() {
        return unitCents * quantity;
    }
}
