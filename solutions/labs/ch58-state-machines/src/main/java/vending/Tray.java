package vending;

import java.util.List;

/**
 * What a customer takes out of the tray: product names in the order they dropped, and coins,
 * largest first.
 */
public record Tray(List<String> products, List<Coin> coins) {
    public Tray {
        products = List.copyOf(products);
        coins = List.copyOf(coins);
    }
}
