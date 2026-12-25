// learner: new file (Step 3)
package vending;

import java.util.List;

/** A product is chosen and no money is in yet. */
record Selected(Product product) implements Mode {
    static Selected of(Product product) {
        if (product.quantity() == 0) throw new IllegalStateException(product.name() + " is sold out");
        return new Selected(product);
    }

    @Override
    public State state() {
        return State.SELECTED;
    }

    @Override
    public Mode select(VendingMachine machine, String code) {
        return of(machine.product(code));
    }

    @Override
    public Mode insert(VendingMachine machine, Coin coin) {
        return new Paying(product, List.of()).insert(machine, coin);
    }

    @Override
    public Mode tap(VendingMachine machine, String card) {
        return machine.sellByCard(product, card, this);
    }

    @Override
    public Mode cancel(VendingMachine machine) {
        return new Idle();
    }
}
