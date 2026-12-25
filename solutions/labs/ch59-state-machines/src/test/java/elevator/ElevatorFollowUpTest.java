// learner: follow-up (Step 2)
package elevator;

import static elevator.Direction.DOWN;
import static elevator.Direction.IDLE;
import static elevator.Direction.UP;
import static elevator.ElevatorTest.at;
import static elevator.ElevatorTest.floors;
import static elevator.ElevatorTest.runUntilIdle;
import static elevator.ElevatorTest.steps;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** The interviewer's follow-up: a car can be taken out of service, and put back. */
@Timeout(10)
class ElevatorFollowUpTest {

    @Test
    void aCarOutOfServiceTakesNoHallCalls() {
        ElevatorSystem building = new ElevatorSystem(10, 2);
        assertTrue(building.inService(0));
        building.takeOutOfService(0);
        assertFalse(building.inService(0));
        assertTrue(building.inService(1));
        assertEquals(1, building.requestElevator(5, UP), "car 0 would win the tie, but it's out of service");
        assertEquals(1, building.requestElevator(0, UP));
        List<List<CarStatus>> stops = runUntilIdle(building);
        assertEquals(List.of(), stops.get(0));
        assertEquals(List.of(0, 5), floors(stops.get(1)), "the stop at its own floor first");
    }

    @Test
    void itsWaitingHallCallsGoToTheOtherCarsOneAtATimeInTheOrderItWasGivenThem() {
        ElevatorSystem building = new ElevatorSystem(10, 3);
        building.pressButton(0, 7);
        runUntilIdle(building);
        building.pressButton(1, 3);
        steps(building, 2);
        assertEquals(List.of(at(7, IDLE, false), at(2, UP, false), at(0, IDLE, false)), building.positions());
        assertEquals(0, building.requestElevator(9, DOWN), "costs: car 0 2, car 1 7, car 2 9");
        assertEquals(0, building.requestElevator(5, DOWN), "costs: car 0 2, car 1 3, car 2 5");
        building.takeOutOfService(0);
        assertEquals(1, building.requestElevator(9, DOWN), "9 went first: car 1 7, car 2 9");
        assertEquals(2, building.requestElevator(5, DOWN),
                "then 5: car 1's sweep now runs to 9, so 7 + 4 = 11; car 2 5 (in the other order, both go to car 1)");
        List<List<CarStatus>> stops = runUntilIdle(building);
        assertEquals(List.of(), stops.get(0));
        assertEquals(List.of(3, 9), floors(stops.get(1)));
        assertEquals(List.of(5), floors(stops.get(2)));

        ElevatorSystem other = new ElevatorSystem(10, 3);
        other.pressButton(0, 7);
        runUntilIdle(other);
        other.pressButton(1, 3);
        steps(other, 2);
        assertEquals(0, other.requestElevator(5, DOWN), "the same calls, given the other way round");
        assertEquals(0, other.requestElevator(9, DOWN));
        other.takeOutOfService(0);
        List<List<CarStatus>> moved = runUntilIdle(other);
        assertEquals(List.of(), moved.get(0));
        assertEquals(List.of(3, 9, 5), floors(moved.get(1)), "5 first: car 1 costs 3; then 9: car 1 7, car 2 9");
        assertEquals(List.of(), moved.get(2));
    }

    @Test
    void itStillTakesItsPassengersWhereTheyAreGoingAndThenWaits() {
        ElevatorSystem building = new ElevatorSystem(10, 2);
        building.pressButton(0, 4);
        building.pressButton(0, 6);
        assertEquals(0, building.requestElevator(8, DOWN));
        steps(building, 2);
        building.takeOutOfService(0);
        List<List<CarStatus>> stops = runUntilIdle(building); // nobody presses 8 DOWN again: it moved on its own
        assertEquals(List.of(4, 6), floors(stops.get(0)), "car 0 serves its car calls, not the hall call");
        assertEquals(List.of(at(8, DOWN, true)), stops.get(1));
        steps(building, 5);
        assertEquals(at(6, IDLE, false), building.positions().get(0), "then it waits, doors closed");
    }

    @Test
    void theButtonsOfACarOutOfServiceAreLocked() {
        ElevatorSystem building = new ElevatorSystem(10, 2);
        building.takeOutOfService(1);
        assertThrows(IllegalStateException.class, () -> building.pressButton(1, 3));
        assertThrows(IllegalArgumentException.class, () -> building.takeOutOfService(2));
        assertThrows(IllegalArgumentException.class, () -> building.inService(-1));
        assertThrows(IllegalArgumentException.class, () -> building.returnToService(5));
        building.pressButton(0, 3);
        steps(building, 10);
        assertEquals(List.of(at(3, IDLE, false), at(0, IDLE, false)), building.positions());
    }

    @Test
    void theLastCarInServiceCanNotBeTakenOut() {
        ElevatorSystem building = new ElevatorSystem(10, 2);
        building.takeOutOfService(0);
        building.takeOutOfService(0);
        assertFalse(building.inService(0), "taking out a car already out changes nothing");
        assertThrows(IllegalStateException.class, () -> building.takeOutOfService(1));
        assertTrue(building.inService(1));
        assertEquals(1, building.requestElevator(4, UP));
    }

    @Test
    void aCarBackInServiceTakesCallsAgain() {
        ElevatorSystem building = new ElevatorSystem(10, 2);
        building.takeOutOfService(0);
        building.returnToService(0);
        building.returnToService(0);
        assertTrue(building.inService(0));
        assertEquals(0, building.requestElevator(5, UP), "the tie goes to car 0 again");
        building.pressButton(0, 2);
        assertEquals(List.of(2, 5), floors(runUntilIdle(building).get(0)));
    }

    @Test
    void randomTrafficWithCarsGoingInAndOutOfServiceIsServed() {
        for (long seed = 1; seed <= 200; seed++) {
            Random random = new Random(seed);
            int floorCount = 3 + random.nextInt(13), carCount = 2 + random.nextInt(3);
            ElevatorSystem building = new ElevatorSystem(floorCount, carCount);
            ElevatorTest.Tracker tracker = new ElevatorTest.Tracker(floorCount, carCount, building.positions(), seed);
            boolean[] out = new boolean[carCount];
            // Nobody presses a moved call again: the tracker moves it where the spec says, and checks it's served there.
            for (int t = 0; t < 300 + 20 * floorCount; t++) {
                boolean calm = t >= 300;
                int roll = random.nextInt(12);
                if (!calm && roll < 4) {
                    int floor = random.nextInt(floorCount);
                    if (roll < 2) {
                        Direction d = floor == 0 ? UP : floor == floorCount - 1 ? DOWN : random.nextBoolean() ? UP : DOWN;
                        int car = building.requestElevator(floor, d);
                        assertFalse(out[car], "seed " + seed + ": a hall call went to car " + car + ", out of service");
                        tracker.hallCall(floor, d, car);
                    } else {
                        int car = random.nextInt(carCount);
                        if (out[car]) {
                            assertThrows(IllegalStateException.class, () -> building.pressButton(car, floor));
                        } else {
                            building.pressButton(car, floor);
                            tracker.carCall(car, floor);
                        }
                    }
                } else if (!calm && roll == 4) {
                    int car = random.nextInt(carCount);
                    if (out[car]) {
                        building.returnToService(car);
                        out[car] = false;
                        tracker.out.remove(car);
                    } else if (countIn(out) > 1) {
                        List<List<Object>> calls = new ArrayList<>(tracker.hallCalls.get(car));
                        building.takeOutOfService(car);
                        out[car] = true;
                        tracker.out.add(car);
                        tracker.hallCalls.get(car).clear();
                        for (List<Object> call : calls) { // in the order the car was given them
                            int to = tracker.choose((int) call.get(0), (Direction) call.get(1));
                            tracker.hallCall((int) call.get(0), (Direction) call.get(1), to);
                        }
                    }
                }
                tracker.beforeStep();
                building.step();
                tracker.check(building.positions(), t);
                for (int car = 0; car < carCount; car++) assertEquals(!out[car], building.inService(car));
            }
            tracker.allServed();
        }
    }

    static int countIn(boolean[] out) {
        int n = 0;
        for (boolean b : out) if (!b) n++;
        return n;
    }
}
