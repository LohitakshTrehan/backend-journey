// learner: new file (Step 3)
package vending;

/** One code's product: its name, price and how many are left. */
final class Product {
    private final String name;
    private final int price;
    private int quantity;

    Product(String name, int price) {
        this.name = name;
        this.price = price;
    }

    String name() {
        return name;
    }

    int price() {
        return price;
    }

    int quantity() {
        return quantity;
    }

    void add(int more) {
        quantity += more;
    }

    void take() {
        quantity--;
    }
}
