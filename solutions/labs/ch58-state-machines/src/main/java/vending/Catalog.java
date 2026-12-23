// learner: new file (Step 3)
package vending;

import java.util.HashMap;
import java.util.Map;

/** The products, by code. */
final class Catalog {
    private final Map<String, Product> products = new HashMap<>();

    void stock(String code, String name, int price, int quantity) {
        if (code == null || code.isBlank()) throw new IllegalArgumentException("no code");
        if (name == null || name.isBlank()) throw new IllegalArgumentException("no name");
        if (price <= 0 || price % 5 != 0) throw new IllegalArgumentException("a price is a positive multiple of 5: " + price);
        if (quantity <= 0) throw new IllegalArgumentException("stock at least one: " + quantity);
        Product product = products.get(code);
        if (product == null) {
            product = new Product(name, price);
            products.put(code, product);
        } else if (!product.name().equals(name) || product.price() != price) {
            throw new IllegalArgumentException(code + " holds " + product.name() + " at " + product.price());
        }
        product.add(quantity);
    }

    Product find(String code) {
        Product product = code == null ? null : products.get(code);
        if (product == null) throw new IllegalArgumentException("no product " + code);
        return product;
    }
}
