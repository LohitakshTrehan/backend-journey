package shop.model;

import java.util.List;

/**
 * What a placed order costs, line by line. {@link #render()} gives the same text the legacy
 * processor writes, character for character.
 */
public record Receipt(String orderId, List<Line> lines, long subtotalCents, long discountCents,
                      List<Charge> charges, long shippingCents) {

    public Receipt {
        lines = List.copyOf(lines);
        charges = List.copyOf(charges);
    }

    public long totalCents() {
        long total = subtotalCents - discountCents + shippingCents;
        for (Charge charge : charges) {
            total += charge.cents();
        }
        return total;
    }

    public String render() {
        StringBuilder text = new StringBuilder("Order " + orderId + "\n");
        for (Line line : lines) {
            text.append("  ").append(line.quantity()).append(" x ").append(line.sku())
                .append(" @ ").append(Money.format(line.unitCents()))
                .append(" = ").append(Money.format(line.amountCents())).append("\n");
        }
        text.append("Subtotal: ").append(Money.format(subtotalCents)).append("\n");
        if (discountCents > 0) {
            text.append("Discount: -").append(Money.format(discountCents)).append("\n");
        }
        for (Charge charge : charges) {
            text.append(charge.name()).append(": ").append(Money.format(charge.cents())).append("\n");
        }
        text.append("Shipping: ").append(Money.format(shippingCents)).append("\n");
        text.append("Total: ").append(Money.format(totalCents())).append("\n");
        return text.toString();
    }
}
