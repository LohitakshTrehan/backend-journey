// learner: new file (Step 3)
package vending;

/** Charges cards for the machine. */
public interface CardReader {
    /** Charges {@code cents} to {@code card}: true if approved, false if declined. It may also throw. */
    boolean charge(String card, int cents);
}
