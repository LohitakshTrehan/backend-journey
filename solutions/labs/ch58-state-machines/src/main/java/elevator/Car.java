// learner: new file (Step 1)
package elevator;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.OptionalInt;
import java.util.Set;
import java.util.TreeSet;

/**
 * One car: where it is, which way it's heading, its doors and its stops. Its {@link #step()} is the
 * state machine: doors open, deciding, stopping, moving.
 */
final class Car {
    private final int number;
    private int floor;
    private Direction direction = Direction.IDLE;
    private boolean doorsOpen;
    private final TreeSet<Integer> carCalls = new TreeSet<>();
    private final Set<HallCall> hallCalls = new LinkedHashSet<>(); // in the order they were given
    private boolean inService = true;

    Car(int number) {
        this.number = number;
    }

    int number() {
        return number;
    }

    int floor() {
        return floor;
    }

    Direction direction() {
        return direction;
    }

    CarStatus status() {
        return new CarStatus(floor, direction, doorsOpen);
    }

    boolean has(HallCall call) {
        return hallCalls.contains(call);
    }

    void assign(HallCall call) {
        hallCalls.add(call);
    }

    void press(int target) {
        carCalls.add(target);
    }

    boolean inService() {
        return inService;
    }

    void leaveService() {
        inService = false;
    }

    void returnToService() {
        inService = true;
    }

    /** Hands back its hall calls, in the order they were given, and forgets them. */
    List<HallCall> releaseHallCalls() {
        List<HallCall> released = List.copyOf(hallCalls);
        hallCalls.clear();
        return released;
    }

    void step() {
        if (doorsOpen) {
            doorsOpen = false;
            direction = decide();
            return;
        }
        direction = decide();
        if (stopsHere()) {
            serve();
        } else if (direction == Direction.UP) {
            floor++;
        } else if (direction == Direction.DOWN) {
            floor--;
        }
    }

    /** LOOK: keep going while there's a reason to, else turn, else idle. */
    private Direction decide() {
        if (carCalls.isEmpty() && hallCalls.isEmpty()) return Direction.IDLE;
        if (direction == Direction.IDLE) {
            if (hasStopAt(floor)) return Direction.IDLE;
            OptionalInt up = nearestBeyond(Direction.UP), down = nearestBeyond(Direction.DOWN);
            if (up.isEmpty()) return Direction.DOWN;
            if (down.isEmpty()) return Direction.UP;
            return up.getAsInt() - floor <= floor - down.getAsInt() ? Direction.UP : Direction.DOWN;
        }
        if (farthestStopBeyond(direction).isPresent() || servesHere(direction)) return direction;
        return opposite(direction);
    }

    private boolean stopsHere() {
        return direction == Direction.IDLE ? hasStopAt(floor) : servesHere(direction);
    }

    private void serve() {
        doorsOpen = true;
        carCalls.remove(floor);
        if (direction == Direction.IDLE) {
            hallCalls.removeIf(call -> call.floor() == floor);
            return;
        }
        hallCalls.remove(new HallCall(floor, direction));
        if (farthestStopBeyond(direction).isEmpty()) hallCalls.remove(new HallCall(floor, opposite(direction)));
    }

    private boolean servesHere(Direction d) {
        return carCalls.contains(floor) || hallCalls.contains(new HallCall(floor, d));
    }

    private boolean hasStopAt(int f) {
        return carCalls.contains(f) || hallCalls.stream().anyMatch(call -> call.floor() == f);
    }

    /** The farthest stop strictly beyond this car's floor in direction {@code d}, if any. */
    OptionalInt farthestStopBeyond(Direction d) {
        int sign = d == Direction.UP ? 1 : -1;
        OptionalInt best = OptionalInt.empty();
        for (int f : stopFloors()) {
            if ((f - floor) * sign > 0 && (best.isEmpty() || (f - best.getAsInt()) * sign > 0)) best = OptionalInt.of(f);
        }
        return best;
    }

    private OptionalInt nearestBeyond(Direction d) {
        int sign = d == Direction.UP ? 1 : -1;
        OptionalInt best = OptionalInt.empty();
        for (int f : stopFloors()) {
            if ((f - floor) * sign > 0 && (best.isEmpty() || (best.getAsInt() - f) * sign > 0)) best = OptionalInt.of(f);
        }
        return best;
    }

    private Set<Integer> stopFloors() {
        Set<Integer> floors = new TreeSet<>(carCalls);
        for (HallCall call : hallCalls) floors.add(call.floor());
        return floors;
    }

    private static Direction opposite(Direction d) {
        return d == Direction.UP ? Direction.DOWN : Direction.UP;
    }
}
