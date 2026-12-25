package shop.legacy;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Locale;

import shop.model.Category;
import shop.model.Line;
import shop.model.Order;
import shop.model.Tier;

/**
 * Takes an order from the cart to a confirmation email. Written in 2019 and changed by many
 * hands since. Every rule of the shop lives here: prices, coupons, sales, tiers, tax, shipping,
 * the database and the email. Don't edit this class in the lab: it is the behavior the new
 * design must match.
 */
public class OrderProcessor {

    /** Prices the order, saves it, emails the customer, and returns the receipt's text. */
    public String process(Order order) {
        if (order.lines() == null || order.lines().isEmpty()) {
            throw new IllegalArgumentException("order has no lines");
        }
        long subtotal = 0;
        for (Line l : order.lines()) {
            if (l.quantity() < 1 || l.quantity() > 99) {
                throw new IllegalArgumentException("bad quantity for " + l.sku());
            }
            subtotal += l.unitCents() * l.quantity();
        }

        // Coupons. Marketing asked for SAVE10 in 2019 and FLAT5 in 2021.
        long discount = 0;
        String coupon = order.coupon() == null ? "" : order.coupon().trim().toUpperCase(Locale.ROOT);
        if (coupon.equals("SAVE10")) {
            discount += subtotal / 10;
        } else if (coupon.equals("FLAT5") && subtotal >= 2500) {
            discount += 500;
        }

        // Weekend sale: 20% off books on Saturdays and Sundays (added 2022).
        DayOfWeek day = today().getDayOfWeek();
        if (day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY) {
            for (Line l : order.lines()) {
                if (l.category() == Category.BOOK) {
                    discount += l.unitCents() * l.quantity() * 20 / 100;
                }
            }
        }

        // Gold members get 5% off whatever is left.
        if (order.tier() == Tier.GOLD) {
            discount += Math.round((subtotal - discount) * 0.05);
        }
        if (discount > subtotal) {
            discount = subtotal;
        }
        long afterDiscount = subtotal - discount;

        // Tax, line by line, on the price before discounts. Food is never taxed; in New York,
        // clothing under $110 an item isn't either.
        int rate = rateFor(order.state());
        long tax = 0;
        for (Line l : order.lines()) {
            if (l.category() == Category.FOOD) {
                continue;
            }
            if (l.category() == Category.CLOTHING && order.state().equals("NY") && l.unitCents() < 11000) {
                continue;
            }
            tax += (l.unitCents() * l.quantity() * rate + 5000) / 10000;
        }

        long shipping = shippingCents(afterDiscount);
        long total = afterDiscount + tax + shipping;

        String id = LegacyDb.INSTANCE.nextOrderId();
        StringBuilder receipt = new StringBuilder("Order " + id + "\n");
        for (Line l : order.lines()) {
            receipt.append("  " + l.quantity() + " x " + l.sku() + " @ " + dollars(l.unitCents())
                + " = " + dollars(l.unitCents() * l.quantity()) + "\n");
        }
        receipt.append("Subtotal: " + dollars(subtotal) + "\n");
        if (discount > 0) {
            receipt.append("Discount: -" + dollars(discount) + "\n");
        }
        receipt.append("Tax: " + dollars(tax) + "\n");
        receipt.append("Shipping: " + dollars(shipping) + "\n");
        receipt.append("Total: " + dollars(total) + "\n");

        Smtp.send(order.email(), "Order " + id + " confirmed", receipt.toString());
        LegacyDb.INSTANCE.save(id, order.customerId(), total, receipt.toString());
        return receipt.toString();
    }

    /** Free over $50 after discounts; ExpressOrderProcessor overrides this. */
    protected long shippingCents(long afterDiscount) {
        return afterDiscount >= 5000 ? 0 : 599;
    }

    /** The day the order is placed. Tests override this. */
    protected LocalDate today() {
        return LocalDate.now();
    }

    /** State sales tax in basis points (725 is 7.25%). */
    private static int rateFor(String state) {
        switch (state) {
            case "CA": return 725;
            case "NY": return 400;
            case "TX": return 625;
            case "WA": return 650;
            case "OR": return 0;
            default: throw new IllegalArgumentException("we don't ship to " + state);
        }
    }

    private static String dollars(long cents) {
        return String.format(Locale.ROOT, "$%d.%02d", cents / 100, cents % 100);
    }
}
