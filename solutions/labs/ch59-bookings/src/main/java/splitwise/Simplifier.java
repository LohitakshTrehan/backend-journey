// learner: new file (Step 5)
package splitwise;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Settles balances with few payments. Finding the fewest possible is NP-hard; this is the usual greedy. */
final class Simplifier {
    private Simplifier() {
    }

    static List<Debt> greedy(Map<String, Long> balances) {
        Map<String, Long> left = new TreeMap<>(balances);
        left.values().removeIf(b -> b == 0);
        List<Debt> payments = new ArrayList<>();
        while (!left.isEmpty()) {
            String debtor = most(left, -1), creditor = most(left, 1);
            long amount = Math.min(-left.get(debtor), left.get(creditor));
            payments.add(new Debt(debtor, creditor, amount));
            left.merge(debtor, amount, Long::sum);
            left.merge(creditor, -amount, Long::sum);
            left.values().removeIf(b -> b == 0);
        }
        return payments;
    }

    /** The name, sorting first on a tie, with the largest balance times {@code sign}. */
    private static String most(Map<String, Long> left, int sign) {
        return left.entrySet().stream()
                .filter(e -> Long.signum(e.getValue()) == sign)
                .max(Comparator.<Map.Entry<String, Long>>comparingLong(e -> sign * e.getValue())
                        .thenComparing(Map.Entry::getKey, Comparator.reverseOrder()))
                .orElseThrow().getKey();
    }
}
