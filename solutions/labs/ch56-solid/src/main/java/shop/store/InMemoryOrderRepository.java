// learner: new file (Step 3)
package shop.store;

import java.util.ArrayList;
import java.util.List;

import shop.checkout.OrderRepository;
import shop.checkout.PlacedOrder;

/** Keeps orders in a list, with ids from ORD-1001 up, as the legacy database numbers them. */
public final class InMemoryOrderRepository implements OrderRepository {

    private final List<PlacedOrder> orders = new ArrayList<>();
    private long next = 1001;

    @Override
    public String nextId() {
        return "ORD-" + next++;
    }

    @Override
    public void save(PlacedOrder order) {
        orders.add(order);
    }

    public List<PlacedOrder> orders() {
        return List.copyOf(orders);
    }
}
