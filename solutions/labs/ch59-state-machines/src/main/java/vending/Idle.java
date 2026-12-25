// learner: new file (Step 3)
package vending;

/** Waiting for a selection. */
record Idle() implements Mode {
    @Override
    public State state() {
        return State.IDLE;
    }

    @Override
    public Mode select(VendingMachine machine, String code) {
        return Selected.of(machine.product(code));
    }

    @Override
    public Mode cancel(VendingMachine machine) {
        return this;
    }
}
