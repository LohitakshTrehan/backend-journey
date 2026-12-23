// learner: new file (Step 3)
package vending;

/** A product is in the tray, waiting to be taken. */
record Dispensing() implements Mode {
    @Override
    public State state() {
        return State.DISPENSING;
    }

    @Override
    public Mode take() {
        return new Idle();
    }
}
