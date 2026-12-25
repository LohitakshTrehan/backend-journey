// learner: new file (Step 2)
package shop.tax;

import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;

import shop.model.Category;
import shop.model.Charge;
import shop.model.Line;
import shop.model.Order;

/**
 * Each state's sales tax, line by line on the price before discounts, rounded half up. Food is
 * never taxed, and New York doesn't tax clothing under $110 an item.
 */
public final class StateSalesTax implements TaxRule {

    private final Map<String, Integer> basisPoints;

    /** Rates by state code, in basis points: 725 is 7.25%. */
    public StateSalesTax(Map<String, Integer> basisPoints) {
        this.basisPoints = Map.copyOf(basisPoints);
    }

    @Override
    public Optional<Charge> charge(Order order, LocalDate today) {
        Integer rate = basisPoints.get(order.state());
        if (rate == null) {
            throw new IllegalArgumentException("we don't ship to " + order.state());
        }
        long tax = 0;
        for (Line line : order.lines()) {
            if (!exempt(line, order.state())) {
                tax += (line.amountCents() * rate + 5000) / 10000;
            }
        }
        return Optional.of(new Charge("Tax", tax));
    }

    private static boolean exempt(Line line, String state) {
        return line.category() == Category.FOOD
            || line.category() == Category.CLOTHING && state.equals("NY") && line.unitCents() < 11000;
    }
}
