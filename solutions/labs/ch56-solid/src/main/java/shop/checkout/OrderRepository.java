package shop.checkout;

/**
 * Where checkout keeps placed orders. Checkout owns this interface: the storage code implements
 * it, so the dependency points from storage to checkout, never the other way.
 */
public interface OrderRepository {

    /** The next order id, such as "ORD-1001". Each call gives a new one. */
    String nextId();

    void save(PlacedOrder order);
}
