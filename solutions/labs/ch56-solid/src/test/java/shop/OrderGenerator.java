package shop;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import shop.model.Category;
import shop.model.Line;
import shop.model.Order;
import shop.model.Tier;

/** Seeded orders for the golden master and the contract tests: mostly valid, a few not. */
final class OrderGenerator {

    /** An order and the day it is placed. */
    record Dated(Order order, LocalDate day) {
    }

    static final List<String> LEGACY_STATES = List.of("CA", "NY", "TX", "WA", "OR");
    private static final LocalDate FIRST_DAY = LocalDate.of(2027, 1, 4);
    private static final long[] EDGES = {2499, 2500, 4999, 5000, 5556, 10999, 11000, 1010, 1999};
    private static final String[] COUPONS = {null, null, null, "SAVE10", " save10 ", "FLAT5", "flat5", "SAVE20", ""};

    private OrderGenerator() {
    }

    /** Valid and invalid orders, as the golden master needs. */
    static List<Dated> orders(long seed, int count, List<String> states) {
        return generate(seed, count, states, true);
    }

    /**
     * Orders on each rule's edge, which random orders rarely hit: a coupon's minimum, free
     * shipping's threshold, New York's $110, the largest and smallest quantities.
     */
    static List<Dated> edges() {
        List<Dated> orders = new ArrayList<>();
        for (long cents : new long[] {2499, 2500, 2501}) {
            orders.add(edge("TX", Tier.REGULAR, "FLAT5", false, new Line("TO-1", Category.TOY, cents, 1)));
        }
        for (long cents : new long[] {4999, 5000, 5001, 5555, 5556}) {
            orders.add(edge("CA", Tier.REGULAR, null, false, new Line("TO-2", Category.TOY, cents, 1)));
            orders.add(edge("CA", Tier.REGULAR, "SAVE10", false, new Line("TO-3", Category.TOY, cents, 1)));
            orders.add(edge("CA", Tier.REGULAR, null, true, new Line("TO-4", Category.TOY, cents, 1)));
        }
        for (long cents : new long[] {10999, 11000, 11001}) {
            orders.add(edge("NY", Tier.REGULAR, null, false, new Line("CL-1", Category.CLOTHING, cents, 2)));
            orders.add(edge("CA", Tier.REGULAR, null, false, new Line("CL-2", Category.CLOTHING, cents, 1)));
        }
        for (int quantity : new int[] {-1, 0, 1, 98, 99, 100}) {
            orders.add(edge("WA", Tier.GOLD, null, false, new Line("BO-1", Category.BOOK, 1999, quantity)));
        }
        orders.add(edge("OR", Tier.GOLD, null, false, new Line("TO-5", Category.TOY, 1010, 1)));
        orders.add(edge("OR", Tier.GOLD, "SAVE10", false, new Line("FO-1", Category.FOOD, 1, 1)));
        orders.add(edge("ZZ", Tier.REGULAR, null, false, new Line("TO-6", Category.TOY, 1000, 1)));
        // Two problems at once: the legacy code reports the quantity before the state.
        orders.add(edge("ZZ", Tier.REGULAR, null, false, new Line("TO-7", Category.TOY, 1000, 0)));
        // An em space, which String.trim() keeps and String.strip() removes.
        orders.add(edge("CA", Tier.REGULAR, "\u2003SAVE10", false, new Line("TO-8", Category.TOY, 3000, 1)));
        return orders;
    }

    private static Dated edge(String state, Tier tier, String coupon, boolean express, Line line) {
        Order order = new Order("C1", "edge@example.com", tier, state, List.of(line), coupon, express);
        return new Dated(order, FIRST_DAY.plusDays(5));
    }

    /** Only orders checkout accepts, as the contract tests need. */
    static List<Dated> validOrders(long seed, int count, List<String> states) {
        return generate(seed, count, states, false);
    }

    private static List<Dated> generate(long seed, int count, List<String> states, boolean invalid) {
        Random random = new Random(seed);
        List<Dated> orders = new ArrayList<>();
        for (int n = 0; n < count; n++) {
            List<Line> lines = new ArrayList<>();
            int lineCount = 1 + random.nextInt(4);
            for (int i = 0; i < lineCount; i++) {
                Category category = Category.values()[random.nextInt(Category.values().length)];
                long unit = random.nextInt(10) == 0 ? EDGES[random.nextInt(EDGES.length)] : price(category, random);
                int quantity = random.nextInt(8) == 0 ? 1 + random.nextInt(12) : 1 + random.nextInt(3);
                lines.add(new Line(sku(category, random), category, unit, quantity));
            }
            String state = states.get(random.nextInt(states.size()));
            if (invalid) {
                switch (random.nextInt(60)) {
                    case 0 -> lines.clear();
                    case 1 -> lines.set(0, new Line(lines.get(0).sku(), lines.get(0).category(), 999, 0));
                    case 2 -> lines.set(0, new Line(lines.get(0).sku(), lines.get(0).category(), 999, 100));
                    case 3 -> state = "ZZ";
                    default -> { }
                }
            }
            Tier tier = random.nextInt(3) == 0 ? Tier.GOLD : Tier.REGULAR;
            String coupon = COUPONS[random.nextInt(COUPONS.length)];
            Order order = new Order("C" + (100 + random.nextInt(900)), "c" + n + "@example.com", tier, state,
                lines, coupon, random.nextInt(5) == 0);
            orders.add(new Dated(order, FIRST_DAY.plusDays(random.nextInt(14))));
        }
        return orders;
    }

    private static long price(Category category, Random random) {
        return switch (category) {
            case BOOK -> 499 + random.nextInt(4500);
            case FOOD -> 99 + random.nextInt(1900);
            case CLOTHING -> 1500 + random.nextInt(18500);
            case ELECTRONICS -> 1999 + random.nextInt(148000);
            case TOY -> 999 + random.nextInt(9000);
        };
    }

    private static String sku(Category category, Random random) {
        return category.name().substring(0, 2) + "-" + (100 + random.nextInt(900));
    }
}
