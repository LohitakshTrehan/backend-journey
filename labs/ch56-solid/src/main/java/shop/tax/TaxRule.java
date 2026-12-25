package shop.tax;

import java.time.LocalDate;
import java.util.Optional;

import shop.model.Charge;
import shop.model.Order;

/**
 * One tax or fee on an order. A rule that applies returns its charge, which the receipt shows
 * on its own line, even when the amount is zero; a rule that doesn't apply returns empty.
 *
 * <p>The contract: the charge's name is not blank and its cents are never negative; the same
 * order and day always give the same result. A rule throws {@link IllegalArgumentException}
 * only for an order the shop can't take, such as one to a state it doesn't ship to.
 */
public interface TaxRule {

    Optional<Charge> charge(Order order, LocalDate today);
}
