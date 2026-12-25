package shop.checkout;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import shop.model.Charge;
import shop.model.Line;
import shop.model.Order;
import shop.model.Receipt;
import shop.pricing.DiscountRule;
import shop.shipping.ShippingPolicy;
import shop.tax.TaxRule;

/**
 * Places an order: checks it, prices it, saves it, then tells the customer. It knows the
 * rules only through their interfaces; {@link shop.Shop} decides which rules it gets.
 */
public final class Checkout {

    // Step 3: add your own fields and constructor here.

    /**
     * Places one order and returns its receipt. Throws {@link IllegalArgumentException}, with the
     * legacy code's message, for an order with no lines, a quantity outside 1 to 99, or a state
     * the shop doesn't ship to; such an order takes no id and saves and sends nothing. Saves the
     * order before telling the customer, so a failed save sends nothing.
     */
    public Receipt place(Order order) {
        throw new UnsupportedOperationException("place: not written yet (Step 3)");
    }
}
