package shop.model;

/** A named amount added to an order, such as a tax, shown on its own receipt line. */
public record Charge(String name, long cents) {
}
