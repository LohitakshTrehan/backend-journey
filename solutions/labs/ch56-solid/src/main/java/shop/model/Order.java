package shop.model;

import java.util.List;

/**
 * An order as the cart sends it. The coupon may be null. The state is a US state's two-letter
 * code. Express orders ship faster, for a flat fee.
 */
public record Order(String customerId, String email, Tier tier, String state, List<Line> lines,
                    String coupon, boolean express) {

    public Order {
        lines = lines == null ? null : List.copyOf(lines);
    }
}
