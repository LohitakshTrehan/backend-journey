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

    // learner: begin (Step 3) add your own fields and constructor here.
    private final List<DiscountRule> discounts;
    private final List<TaxRule> taxes;
    private final ShippingPolicy shipping;
    private final OrderRepository orders;
    private final Notifier notifier;
    private final Clock clock;

    public Checkout(List<DiscountRule> discounts, List<TaxRule> taxes, ShippingPolicy shipping,
                    OrderRepository orders, Notifier notifier, Clock clock) {
        this.discounts = List.copyOf(discounts);
        this.taxes = List.copyOf(taxes);
        this.shipping = shipping;
        this.orders = orders;
        this.notifier = notifier;
        this.clock = clock;
    }
    // learner: end

    /**
     * Places one order and returns its receipt. Throws {@link IllegalArgumentException}, with the
     * legacy code's message, for an order with no lines, a quantity outside 1 to 99, or a state
     * the shop doesn't ship to; such an order takes no id and saves and sends nothing. Saves the
     * order before telling the customer, so a failed save sends nothing.
     */
    public Receipt place(Order order) {
        // learner: Step 3
        if (order.lines() == null || order.lines().isEmpty()) {
            throw new IllegalArgumentException("order has no lines");
        }
        long subtotal = 0;
        for (Line line : order.lines()) {
            if (line.quantity() < 1 || line.quantity() > 99) {
                throw new IllegalArgumentException("bad quantity for " + line.sku());
            }
            subtotal += line.amountCents();
        }
        LocalDate today = LocalDate.now(clock);
        long discount = 0;
        for (DiscountRule rule : discounts) {
            discount += rule.discountCents(order, subtotal, subtotal - discount, today);
        }
        List<Charge> charges = new ArrayList<>();
        for (TaxRule rule : taxes) {
            Optional<Charge> charge = rule.charge(order, today);
            charge.ifPresent(charges::add);
        }
        long shippingCents = shipping.shippingCents(order, subtotal - discount);
        Receipt receipt = new Receipt(orders.nextId(), order.lines(), subtotal, discount, charges, shippingCents);
        PlacedOrder placed = new PlacedOrder(receipt.orderId(), order.customerId(), order.email(),
            receipt.totalCents(), receipt.render());
        orders.save(placed);
        notifier.orderPlaced(placed);
        return receipt;
    }
}
