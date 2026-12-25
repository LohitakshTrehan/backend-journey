// learner: new file (Step 2)
package shop.pricing;

import java.time.DayOfWeek;
import java.time.LocalDate;

import shop.model.Category;
import shop.model.Line;
import shop.model.Order;

/** 20% off books on Saturdays and Sundays, line by line, each rounded down. */
public final class WeekendBookSale implements DiscountRule {

    @Override
    public long discountCents(Order order, long subtotalCents, long remainingCents, LocalDate today) {
        DayOfWeek day = today.getDayOfWeek();
        if (day != DayOfWeek.SATURDAY && day != DayOfWeek.SUNDAY) {
            return 0;
        }
        long off = 0;
        for (Line line : order.lines()) {
            if (line.category() == Category.BOOK) {
                off += line.amountCents() * 20 / 100;
            }
        }
        return Math.min(off, remainingCents);
    }
}
