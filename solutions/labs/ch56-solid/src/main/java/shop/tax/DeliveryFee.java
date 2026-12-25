// learner: new file (Step 4)
package shop.tax;

import java.time.LocalDate;
import java.util.Optional;

import shop.model.Category;
import shop.model.Charge;
import shop.model.Order;

/** A flat fee on every delivery to one state that has at least one taxable line. */
public final class DeliveryFee implements TaxRule {

    private final String state;
    private final long cents;

    public DeliveryFee(String state, long cents) {
        this.state = state;
        this.cents = cents;
    }

    @Override
    public Optional<Charge> charge(Order order, LocalDate today) {
        boolean taxable = order.lines().stream().anyMatch(line -> line.category() != Category.FOOD);
        if (!order.state().equals(state) || !taxable) {
            return Optional.empty();
        }
        return Optional.of(new Charge("Delivery fee", cents));
    }
}
