// learner: new file (Step 3)
package vending;

import java.util.ArrayList;
import java.util.List;

/** Some money is in, less than the price. */
record Paying(Product product, List<Coin> held) implements Mode {
    @Override
    public State state() {
        return State.PAYING;
    }

    @Override
    public Mode insert(VendingMachine machine, Coin coin) {
        List<Coin> more = new ArrayList<>(held);
        more.add(coin);
        Paying next = new Paying(product, List.copyOf(more));
        return next.credit() >= product.price() ? machine.sell(product, next.held()) : next;
    }

    @Override
    public Mode cancel(VendingMachine machine) {
        machine.drop(held);
        return new Idle();
    }

    @Override
    public int credit() {
        return held.stream().mapToInt(Coin::cents).sum();
    }
}
