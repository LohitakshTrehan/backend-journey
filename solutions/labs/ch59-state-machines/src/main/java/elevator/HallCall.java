// learner: new file (Step 1)
package elevator;

/** A button pressed on a floor: someone at {@code floor} wants to go {@code direction} (UP or DOWN). */
record HallCall(int floor, Direction direction) {
}
