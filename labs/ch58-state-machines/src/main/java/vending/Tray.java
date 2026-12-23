package vending;

import java.util.List;

/**
 * What a customer takes out of the tray: the product that dropped, if any (a sale waits until the
 * tray is taken, so there's at most one), and coins, largest first.
 */
public record Tray(List<String> products, List<Coin> coins) {
    public Tray {
        products = List.copyOf(products);
        coins = List.copyOf(coins);
    }
}
