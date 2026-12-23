package splitwise;

/** {@code from} owes {@code to} this many cents. */
public record Debt(String from, String to, long cents) {
}
