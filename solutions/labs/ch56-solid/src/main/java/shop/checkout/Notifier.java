package shop.checkout;

/** Tells the customer about their order. Checkout owns this interface, as it owns {@link OrderRepository}. */
public interface Notifier {

    void orderPlaced(PlacedOrder order);
}
