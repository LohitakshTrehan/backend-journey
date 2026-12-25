# The interviewer's follow-up: cards beside coins

Open this only when your 90 minutes on the vending machine are up.

"Customers want to pay by card. Keep coins working." Add this interface to the `vending` package:

```java
package vending;

/** Charges cards for the machine. */
public interface CardReader {
    /** Charges cents to card: true if approved, false if declined. It may also throw. */
    boolean charge(String card, int cents);
}
```

And add a constructor and a method to `VendingMachine`:

```java
/** A machine that also takes cards, through reader (null throws IllegalArgumentException). */
public VendingMachine(CardReader reader)

/**
 * Pays for the selected product with card, only in SELECTED (no coins in); in any other state,
 * or on a machine with no card reader, it throws IllegalStateException. It charges the price
 * once. Approved: the product drops into the tray (DISPENSING) and it returns true. Declined, or
 * the reader throws: nothing changes (still SELECTED) and it returns false. A card sale never
 * touches the coins. A null or blank card throws IllegalArgumentException, checked first, in any
 * state.
 */
public boolean tap(String card)
```

Commit your core build first. Then copy the test in and run it:

```bash
cp followup/VendingFollowUpTest.java src/test/java/vending/
mvn test
```

You have 30 minutes. When the tests pass, run `git add -A` and then
`git diff --stat HEAD`, which lists what changed since your core commit, new files included.
