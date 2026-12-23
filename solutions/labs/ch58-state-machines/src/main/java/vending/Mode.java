// learner: new file (Step 3)
package vending;

/**
 * One state of the machine, as an object (the State pattern). Each method returns the state the
 * machine moves to. The defaults refuse, so each state names only what it allows.
 */
interface Mode {
    State state();

    default Mode select(VendingMachine machine, String code) {
        throw new IllegalStateException("can't select while " + state());
    }

    default Mode insert(VendingMachine machine, Coin coin) {
        machine.drop(java.util.List.of(coin)); // a coin can't be refused: it falls through
        return this;
    }

    default Mode cancel(VendingMachine machine) {
        throw new IllegalStateException("can't cancel while " + state());
    }

    default Mode tap(VendingMachine machine, String card) {
        throw new IllegalStateException("a card pays only for a selected product with no coins in, not while " + state());
    }

    default Mode take() {
        return this;
    }

    default int credit() {
        return 0;
    }
}
