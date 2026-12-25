package shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Random;

import org.junit.jupiter.api.Test;

import shop.model.Charge;
import shop.model.Line;
import shop.model.Order;
import shop.pricing.DiscountRule;
import shop.tax.TaxRule;

/**
 * Step 2: every rule the shop wires in keeps its interface's contract, so checkout can use any of
 * them in any position. This is the Liskov substitution principle as a test: a rule added later
 * runs through the same checks without anyone editing this file.
 */
class ContractTest {

    private static final List<String> STATES = List.of("CA", "NY", "TX", "WA", "OR", "CO");

    @Test
    void everyDiscountRuleKeepsTheContract() {
        List<DiscountRule> rules = Shop.discountRules();
        assertFalse(rules.isEmpty(), "Shop.discountRules() is empty");
        Random random = new Random(55);
        for (DiscountRule rule : rules) {
            for (OrderGenerator.Dated dated : OrderGenerator.validOrders(55, 2000, STATES)) {
                Order order = dated.order();
                long subtotal = order.lines().stream().mapToLong(Line::amountCents).sum();
                long remaining = random.nextInt(3) == 0 ? subtotal : (long) (random.nextDouble() * (subtotal + 1));
                long off = rule.discountCents(order, subtotal, remaining, dated.day());
                if (off < 0 || off > remaining) {
                    fail(rule.getClass().getSimpleName() + " took " + off + " with " + remaining + " left of "
                        + subtotal + ", for " + order + " on " + dated.day());
                }
                assertEquals(off, rule.discountCents(order, subtotal, remaining, dated.day()),
                    rule.getClass().getSimpleName() + " gave two answers for one order");
            }
        }
    }

    @Test
    void everyTaxRuleKeepsTheContract() {
        List<TaxRule> rules = new ArrayList<>(Shop.taxRulesAsBefore());
        rules.addAll(Shop.taxRules());
        assertFalse(rules.isEmpty(), "no tax rules");
        for (TaxRule rule : rules) {
            Fakes.livesIn("shop.tax", rule);
            int charged = 0;
            for (OrderGenerator.Dated dated : OrderGenerator.validOrders(56, 2000, STATES)) {
                Optional<Charge> charge;
                try {
                    charge = rule.charge(dated.order(), dated.day());
                } catch (IllegalArgumentException e) {
                    assertTrue(e.getMessage().startsWith("we don't ship to "),
                        rule.getClass().getSimpleName() + " refused an order with: " + e.getMessage());
                    continue;
                }
                if (charge.isPresent()) {
                    charged++;
                    assertFalse(charge.get().name().isBlank(), rule.getClass().getSimpleName() + " has a blank name");
                    assertTrue(charge.get().cents() >= 0, rule.getClass().getSimpleName() + " charged " + charge.get());
                }
                assertEquals(charge, rule.charge(dated.order(), dated.day()),
                    rule.getClass().getSimpleName() + " gave two answers for one order");
            }
            assertTrue(charged > 0, rule.getClass().getSimpleName() + " never charged anything in 2,000 orders");
        }
    }

}
