package elevator;

import java.util.List;

/**
 * An elevator controller for one building, driven by a simulated clock.
 *
 * <p>The building has floors 0 to {@code floors - 1} and cars numbered 0 to {@code cars - 1}. Every
 * car starts at floor 0, idle, with its doors closed. Nothing moves until {@link #step()} is called.
 *
 * <p><b>Requests.</b> A hall call ({@link #requestElevator}) is a button on a floor: someone there
 * wants to go up or down. The controller gives it to one car at once and returns that car's number.
 * A car call ({@link #pressButton}) is a button inside a car. A car's stops are its car calls and
 * the hall calls given to it.
 *
 * <p><b>One step.</b> In each step, every car does one thing. If its doors are open, it closes them
 * and then decides its direction. Otherwise it decides its direction, and then: if it stops at its
 * floor, it opens its doors; else, if it's heading UP or DOWN, it moves one floor that way; else it
 * waits. So a car moves at most one floor a step, its doors stay open for exactly one step, and it
 * never moves with its doors open.
 *
 * <p><b>Direction (LOOK).</b> A car heading UP or DOWN keeps its direction while it has a stop
 * further on that way, or a car call at its floor, or a hall call there in its direction.
 * Otherwise it turns around if it has any stops left, and with none it's IDLE. An IDLE car with
 * a stop at its own floor stays IDLE; otherwise it heads for its nearest stop, and UP on a tie.
 *
 * <p><b>Stopping.</b> A car heading UP or DOWN stops at its floor for a car call there, or a hall
 * call there in its direction. Opening its doors serves both, and also the hall call there the
 * other way if the car has no stops further on in its direction (it will turn there). An IDLE car
 * stops for, and serves, every stop at its floor.
 *
 * <p><b>Which car gets a hall call.</b> The car with the lowest cost, and the lowest number on a
 * tie. For a car at floor p and a call at floor f: an IDLE car costs |p - f|; a car heading the
 * call's way, with f at or beyond p in that direction, costs |p - f|; any other car costs
 * |p - e| + |e - f|, where e is its farthest stop beyond p in its direction (e is p if there are
 * none). A hall call already waiting for a car isn't given again: the same car's number comes back.
 *
 * <p>Anything out of range throws {@link IllegalArgumentException}.
 */
public final class ElevatorSystem {
    // Step 1: add your own fields here.

    /**
     * A building with floors 0 to {@code floors - 1} and cars 0 to {@code cars - 1}, every car at
     * floor 0, idle, doors closed. Needs at least 2 floors and 1 car.
     */
    public ElevatorSystem(int floors, int cars) {
        throw new UnsupportedOperationException("ElevatorSystem: not written yet (Step 1)");
    }

    /**
     * Someone on {@code floor} pressed UP or DOWN. Gives the call to a car and returns its number.
     * There's no UP button on the top floor and no DOWN button on floor 0.
     */
    public int requestElevator(int floor, Direction direction) {
        throw new UnsupportedOperationException("requestElevator: not written yet (Step 1)");
    }

    /** Someone inside {@code car} pressed the button for {@code floor}. */
    public void pressButton(int car, int floor) {
        throw new UnsupportedOperationException("pressButton: not written yet (Step 1)");
    }

    /** Moves the clock on by one step: every car does one thing, in car order. */
    public void step() {
        throw new UnsupportedOperationException("step: not written yet (Step 1)");
    }

    /** One status per car, in car order. */
    public List<CarStatus> positions() {
        throw new UnsupportedOperationException("positions: not written yet (Step 1)");
    }
    // Step 1: add your own methods and classes as you need them.
}
