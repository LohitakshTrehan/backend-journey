// learner: new file (Step 3)
package vending;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** The coins the machine owns, and the change it can make from them. */
final class CoinBox {
    private final Map<Coin, Integer> counts = new EnumMap<>(Coin.class);

    int count(Coin coin) {
        return counts.getOrDefault(coin, 0);
    }

    void add(Coin coin, int n) {
        counts.merge(coin, n, Integer::sum);
    }

    void add(List<Coin> coins) {
        for (Coin coin : coins) add(coin, 1);
    }

    void remove(List<Coin> coins) {
        for (Coin coin : coins) counts.merge(coin, -1, Integer::sum);
    }

    /**
     * The fewest coins worth exactly {@code cents}, or empty when no set of these coins makes it.
     * Greedy isn't enough: 30 cents from one quarter and three dimes is three dimes.
     */
    Optional<List<Coin>> change(int cents) {
        int[] best = null;
        int bestCount = Integer.MAX_VALUE;
        for (int dollars = Math.min(count(Coin.DOLLAR), cents / 100); dollars >= 0; dollars--) {
            int afterDollars = cents - 100 * dollars;
            for (int quarters = Math.min(count(Coin.QUARTER), afterDollars / 25); quarters >= 0; quarters--) {
                int afterQuarters = afterDollars - 25 * quarters;
                for (int dimes = Math.min(count(Coin.DIME), afterQuarters / 10); dimes >= 0; dimes--) {
                    int rest = afterQuarters - 10 * dimes;
                    if (rest % 5 != 0 || rest / 5 > count(Coin.NICKEL)) continue;
                    int total = dollars + quarters + dimes + rest / 5;
                    if (total < bestCount) {
                        bestCount = total;
                        best = new int[] {dollars, quarters, dimes, rest / 5};
                    }
                }
            }
        }
        if (best == null) return Optional.empty();
        List<Coin> coins = new ArrayList<>();
        Coin[] order = {Coin.DOLLAR, Coin.QUARTER, Coin.DIME, Coin.NICKEL};
        for (int i = 0; i < order.length; i++) {
            for (int n = 0; n < best[i]; n++) coins.add(order[i]);
        }
        return Optional.of(coins);
    }
}
