package elevator;

import static elevator.Direction.DOWN;
import static elevator.Direction.IDLE;
import static elevator.Direction.UP;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(10)
class ElevatorTest {

    static CarStatus at(int floor, Direction direction, boolean doorsOpen) {
        return new CarStatus(floor, direction, doorsOpen);
    }

    /** Steps until every car is idle with its doors closed, and returns the doors' openings per car. */
    static List<List<CarStatus>> runUntilIdle(ElevatorSystem building) {
        List<List<CarStatus>> stops = new ArrayList<>();
        for (int i = 0; i < building.positions().size(); i++) stops.add(new ArrayList<>());
        for (int t = 0; t < 1000; t++) {
            building.step();
            List<CarStatus> now = building.positions();
            for (int i = 0; i < now.size(); i++) {
                if (now.get(i).doorsOpen()) stops.get(i).add(now.get(i));
            }
            if (now.stream().allMatch(s -> s.direction() == IDLE && !s.doorsOpen())) return stops;
        }
        throw new AssertionError("still busy after 1,000 steps: " + building.positions());
    }

    static List<Integer> floors(List<CarStatus> stops) {
        return stops.stream().map(CarStatus::floor).toList();
    }

    static void steps(ElevatorSystem building, int n) {
        for (int i = 0; i < n; i++) building.step();
    }

    @Test
    void everyCarStartsAtFloorZeroIdleWithItsDoorsClosed() {
        ElevatorSystem building = new ElevatorSystem(10, 3);
        assertEquals(List.of(at(0, IDLE, false), at(0, IDLE, false), at(0, IDLE, false)), building.positions());
        steps(building, 5);
        assertEquals(List.of(at(0, IDLE, false), at(0, IDLE, false), at(0, IDLE, false)), building.positions(),
                "with no requests, nothing moves");
    }

    @Test
    void anythingOutOfRangeIsRefused() {
        assertThrows(IllegalArgumentException.class, () -> new ElevatorSystem(1, 1));
        assertThrows(IllegalArgumentException.class, () -> new ElevatorSystem(10, 0));
        ElevatorSystem building = new ElevatorSystem(10, 2);
        assertThrows(IllegalArgumentException.class, () -> building.requestElevator(-1, UP));
        assertThrows(IllegalArgumentException.class, () -> building.requestElevator(10, DOWN));
        assertThrows(IllegalArgumentException.class, () -> building.requestElevator(9, UP), "no UP at the top");
        assertThrows(IllegalArgumentException.class, () -> building.requestElevator(0, DOWN), "no DOWN at floor 0");
        assertThrows(IllegalArgumentException.class, () -> building.requestElevator(4, IDLE));
        assertThrows(IllegalArgumentException.class, () -> building.requestElevator(4, null));
        assertThrows(IllegalArgumentException.class, () -> building.pressButton(2, 3));
        assertThrows(IllegalArgumentException.class, () -> building.pressButton(-1, 3));
        assertThrows(IllegalArgumentException.class, () -> building.pressButton(0, 10));
        assertThrows(IllegalArgumentException.class, () -> building.pressButton(0, -1));
        assertEquals(List.of(at(0, IDLE, false), at(0, IDLE, false)), building.positions(),
                "a refused request changes nothing");
        steps(building, 3);
        assertEquals(List.of(at(0, IDLE, false), at(0, IDLE, false)), building.positions());
    }

    @Test
    void aCarMovesOneFloorAStepAndHoldsItsDoorsOpenForOneStep() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 3);
        List<CarStatus> seen = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            building.step();
            seen.add(building.positions().get(0));
        }
        assertEquals(List.of(at(1, UP, false), at(2, UP, false), at(3, UP, false), at(3, UP, true),
                at(3, IDLE, false), at(3, IDLE, false)), seen,
                "move, move, move, open, then close and decide (no stops left: IDLE)");
    }

    @Test
    void aStopAtTheCarsOwnFloorOpensTheDoorsAtTheNextStep() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 0);
        building.step();
        assertEquals(at(0, IDLE, true), building.positions().get(0));
        building.step();
        assertEquals(at(0, IDLE, false), building.positions().get(0));
    }

    @Test
    void aCallAtAFloorWhereTheDoorsAreOpenClosesThemFirstThenOpensThemAgain() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 3);
        steps(building, 4);
        assertEquals(at(3, UP, true), building.positions().get(0));
        assertEquals(0, building.requestElevator(3, UP));
        List<CarStatus> seen = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            building.step();
            seen.add(building.positions().get(0));
        }
        assertEquals(List.of(at(3, UP, false), at(3, UP, true), at(3, IDLE, false)), seen,
                "doors open for exactly one step, so they close, then reopen for the new call");
    }

    @Test
    void stopsComeInLookOrderNotInTheOrderTheButtonsWerePressed() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 5);
        building.pressButton(0, 2);
        building.pressButton(0, 8);
        assertEquals(List.of(2, 5, 8), floors(runUntilIdle(building).get(0)));
    }

    @Test
    void aStopBehindTheCarWaitsUntilTheSweepIsOver() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 8);
        steps(building, 5);
        assertEquals(at(5, UP, false), building.positions().get(0));
        building.pressButton(0, 3);
        List<CarStatus> stops = runUntilIdle(building).get(0);
        assertEquals(List.of(at(8, UP, true), at(3, DOWN, true)), stops, "up to 8 first, then back down to 3");
    }

    @Test
    void aDownCallIsPassedOnTheWayUpAndServedOnTheWayDown() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 9);
        assertEquals(0, building.requestElevator(5, DOWN));
        assertEquals(List.of(at(9, UP, true), at(5, DOWN, true)), runUntilIdle(building).get(0));
    }

    @Test
    void aCarTurnsAtTheTopOfItsSweepForADownCall() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        assertEquals(0, building.requestElevator(7, DOWN));
        steps(building, 7);
        assertEquals(at(7, UP, false), building.positions().get(0), "it heads UP to reach floor 7");
        building.step();
        assertEquals(at(7, DOWN, true), building.positions().get(0), "it turns there and opens heading DOWN");
        building.step();
        assertEquals(at(7, IDLE, false), building.positions().get(0));
    }

    @Test
    void aCarServesTheCallTheOtherWayOnlyWhereItTurns() {
        ElevatorSystem turning = new ElevatorSystem(10, 1);
        turning.pressButton(0, 6);
        turning.requestElevator(6, DOWN);
        assertEquals(List.of(at(6, UP, true)), runUntilIdle(turning).get(0),
                "nothing above 6: one opening serves the car call and the DOWN call");

        ElevatorSystem passing = new ElevatorSystem(10, 1);
        passing.pressButton(0, 6);
        passing.requestElevator(6, DOWN);
        passing.pressButton(0, 8);
        assertEquals(List.of(at(6, UP, true), at(8, UP, true), at(6, DOWN, true)), runUntilIdle(passing).get(0),
                "with 8 still to go, the DOWN call at 6 waits for the way back");
    }

    @Test
    void anIdleCarHeadsForItsNearestStopAndGoesUpOnATie() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 5);
        runUntilIdle(building);
        building.pressButton(0, 3);
        building.pressButton(0, 7);
        assertEquals(List.of(7, 3), floors(runUntilIdle(building).get(0)), "3 and 7 are both 2 away: UP wins");
        building.pressButton(0, 2);
        building.pressButton(0, 5);
        assertEquals(List.of(2, 5), floors(runUntilIdle(building).get(0)), "2 is 1 away, 5 is 2 away");
        building.pressButton(0, 2);
        building.pressButton(0, 4);
        building.pressButton(0, 7);
        assertEquals(List.of(4, 2, 7), floors(runUntilIdle(building).get(0)),
                "the nearest stop is 4, 1 below; that 7 is nearer than 2 doesn't matter");
    }

    @Test
    void anIdleCarServesEveryStopAtItsFloorInOneOpening() {
        ElevatorSystem building = new ElevatorSystem(10, 1);
        building.pressButton(0, 4);
        runUntilIdle(building);
        building.requestElevator(4, UP);
        building.requestElevator(4, DOWN);
        building.pressButton(0, 4);
        assertEquals(List.of(at(4, IDLE, true)), runUntilIdle(building).get(0));
    }

    @Test
    void aHallCallGoesToTheNearestIdleCarAndToTheLowestNumberOnATie() {
        ElevatorSystem building = new ElevatorSystem(10, 3);
        building.pressButton(1, 6);
        building.pressButton(2, 9);
        runUntilIdle(building);
        assertEquals(1, building.requestElevator(7, DOWN), "costs: car 0 7, car 1 1, car 2 2");
        assertEquals(2, building.requestElevator(8, UP), "costs: car 0 8, car 1 2, car 2 1");
        assertEquals(0, building.requestElevator(3, UP), "costs: car 0 3, car 1 3, car 2 6: the tie goes to car 0");
        assertEquals(1, building.requestElevator(7, DOWN), "a call already waiting keeps its car");
        List<List<CarStatus>> stops = runUntilIdle(building);
        assertEquals(List.of(3), floors(stops.get(0)));
        assertEquals(List.of(7), floors(stops.get(1)));
        assertEquals(List.of(8), floors(stops.get(2)));
    }

    @Test
    void aCarHeadingTheCallsWayBeatsANearerCarHeadingAway() {
        ElevatorSystem building = new ElevatorSystem(10, 2);
        building.pressButton(1, 9);
        runUntilIdle(building);
        building.pressButton(0, 9);
        building.pressButton(1, 0);
        steps(building, 3);
        assertEquals(List.of(at(3, UP, false), at(6, DOWN, false)), building.positions());
        assertEquals(0, building.requestElevator(7, UP),
                "car 0 is heading UP toward 7 (cost 4); car 1 is 1 floor away but heading DOWN to 0 (cost 6 + 7)");
        steps(building, 2);
        assertEquals(List.of(at(5, UP, false), at(4, DOWN, false)), building.positions());
        assertEquals(0, building.requestElevator(7, UP), "still waiting for car 0");
        assertEquals(0, building.requestElevator(5, UP), "car 0 is at 5 heading UP: cost 0; car 1: 4 + 5 = 9");
        assertEquals(1, building.requestElevator(4, DOWN), "car 1 is at 4 heading DOWN: cost 0; car 0: 4 + 5 = 9");
        List<List<CarStatus>> stops = runUntilIdle(building);
        assertEquals(List.of(5, 7, 9), floors(stops.get(0)));
        assertEquals(List.of(4, 0), floors(stops.get(1)));

        ElevatorSystem atTheFloor = new ElevatorSystem(10, 2);
        atTheFloor.pressButton(1, 5);
        runUntilIdle(atTheFloor);
        atTheFloor.pressButton(0, 9);
        steps(atTheFloor, 3);
        assertEquals(List.of(at(3, UP, false), at(5, IDLE, false)), atTheFloor.positions());
        assertEquals(0, atTheFloor.requestElevator(3, UP), "car 0 is at 3 heading UP: cost 0, not 6 + 6; car 1: 2");
        atTheFloor.step();
        assertEquals(at(3, UP, true), atTheFloor.positions().get(0));
    }

    @Test
    void anyOtherCarCostsTheRestOfItsSweepAndTheWayBack() {
        ElevatorSystem far = new ElevatorSystem(10, 2);
        far.pressButton(0, 8);
        steps(far, 2);
        assertEquals(List.of(at(2, UP, false), at(0, IDLE, false)), far.positions());
        assertEquals(1, far.requestElevator(5, DOWN), "car 0: up to 8, back to 5: 6 + 3 = 9; car 1: 5");

        ElevatorSystem near = new ElevatorSystem(10, 2);
        near.pressButton(0, 4);
        steps(near, 2);
        assertEquals(0, near.requestElevator(5, DOWN), "car 0: up to 4, then on to 5: 2 + 1 = 3; car 1: 5");
        assertEquals(List.of(at(4, UP, true), at(5, DOWN, true)), runUntilIdle(near).get(0));

        ElevatorSystem behind = new ElevatorSystem(10, 2);
        behind.pressButton(1, 9);
        runUntilIdle(behind);
        behind.pressButton(0, 8);
        steps(behind, 6);
        assertEquals(List.of(at(6, UP, false), at(9, IDLE, false)), behind.positions());
        assertEquals(1, behind.requestElevator(3, UP), "car 0: up to 8, back to 3: 2 + 5 = 7, not 3; car 1: 6");
        assertEquals(1, behind.requestElevator(2, DOWN), "car 0: 2 + 6 = 8; car 1: 7");
        behind.step();
        assertEquals(List.of(at(7, UP, false), at(8, DOWN, false)), behind.positions());
        assertEquals(1, behind.requestElevator(1, UP),
                "car 1 heads DOWN, down to 2, then on to 1: 6 + 1 = 7; car 0: up to 8, back to 1: 1 + 7 = 8");
    }

    @Test
    void randomTrafficIsServedAndKeepsEveryRule() {
        for (long seed = 1; seed <= 200; seed++) {
            Random random = new Random(seed);
            int floorCount = 3 + random.nextInt(13), carCount = 1 + random.nextInt(4);
            ElevatorSystem building = new ElevatorSystem(floorCount, carCount);
            Tracker tracker = new Tracker(floorCount, carCount, building.positions(), seed);
            for (int t = 0; t < 300 + 20 * floorCount; t++) {
                boolean calm = t >= 300;
                for (int burst = random.nextInt(3) == 0 ? 1 + random.nextInt(3) : 0; !calm && burst > 0; burst--) {
                    int floor = random.nextInt(floorCount);
                    if (random.nextBoolean()) {
                        Direction d = floor == 0 ? UP : floor == floorCount - 1 ? DOWN : random.nextBoolean() ? UP : DOWN;
                        tracker.hallCall(floor, d, building.requestElevator(floor, d));
                    } else {
                        int car = random.nextInt(carCount);
                        building.pressButton(car, floor);
                        tracker.carCall(car, floor);
                    }
                }
                tracker.beforeStep();
                building.step();
                tracker.check(building.positions(), t);
            }
            tracker.allServed();
        }
    }

    /** The test's own copy of every car's stops, checked against what the cars show. */
    static final class Tracker {
        final int floors;
        final long seed;
        final List<Set<Integer>> carCalls = new ArrayList<>();
        final List<Set<List<Object>>> hallCalls = new ArrayList<>();
        /** Cars out of service (the follow-up): the cost rule leaves them out. */
        final Set<Integer> out = new HashSet<>();
        List<CarStatus> last;

        Tracker(int floors, int cars, List<CarStatus> start, long seed) {
            this.floors = floors;
            this.seed = seed;
            this.last = start;
            for (int i = 0; i < cars; i++) {
                carCalls.add(new HashSet<>());
                hallCalls.add(new LinkedHashSet<>()); // in the order the car was given them
            }
        }

        void carCall(int car, int floor) {
            carCalls.get(car).add(floor);
        }

        void hallCall(int floor, Direction d, int car) {
            for (int i = 0; i < hallCalls.size(); i++) {
                if (i != car && hallCalls.get(i).contains(List.of(floor, d))) {
                    fail(where(car) + "the call " + floor + " " + d + " is already waiting for car " + i);
                }
            }
            if (!hallCalls.get(car).contains(List.of(floor, d))) {
                int best = choose(floor, d);
                assertEquals(best, car, where(car) + "the call " + floor + " " + d + " should go to car " + best
                        + " (cost " + cost(best, floor, d) + ", against " + cost(car, floor, d) + ")");
            }
            hallCalls.get(car).add(List.of(floor, d));
        }

        /** The car the spec's cost rule picks for a new hall call: the cheapest in service, the lowest number on a tie. */
        int choose(int floor, Direction d) {
            int best = -1, bestCost = Integer.MAX_VALUE;
            for (int i = 0; i < hallCalls.size(); i++) {
                if (out.contains(i)) continue;
                int c = cost(i, floor, d);
                if (c < bestCost) {
                    best = i;
                    bestCost = c;
                }
            }
            return best;
        }

        /** The spec's cost of a hall call at f, heading call, for car, from where it was after the last step. */
        int cost(int car, int f, Direction call) {
            int p = last.get(car).floor();
            Direction d = last.get(car).direction();
            if (d == IDLE) return Math.abs(p - f);
            int sign = d == UP ? 1 : -1;
            if (d == call && (f - p) * sign >= 0) return Math.abs(p - f);
            int e = p;
            for (int g : carCalls.get(car)) if ((g - e) * sign > 0) e = g;
            for (List<Object> h : hallCalls.get(car)) if (((int) h.get(0) - e) * sign > 0) e = (int) h.get(0);
            return Math.abs(p - e) + Math.abs(e - f);
        }

        String where(int car) {
            return "seed " + seed + ", car " + car + ": ";
        }

        boolean beyond(int car, int floor, Direction d) {
            int sign = d == UP ? 1 : -1;
            for (int f : carCalls.get(car)) if ((f - floor) * sign > 0) return true;
            for (List<Object> call : hallCalls.get(car)) if (((int) call.get(0) - floor) * sign > 0) return true;
            return false;
        }

        boolean stopAt(int car, int floor) {
            return carCalls.get(car).contains(floor) || hallCalls.get(car).contains(List.of(floor, UP))
                    || hallCalls.get(car).contains(List.of(floor, DOWN));
        }

        boolean any(int car) {
            return !carCalls.get(car).isEmpty() || !hallCalls.get(car).isEmpty();
        }

        final List<Boolean> pendingAtStart = new ArrayList<>();

        /** Called just before each step, after that step's requests. */
        void beforeStep() {
            pendingAtStart.clear();
            for (int car = 0; car < carCalls.size(); car++) pendingAtStart.add(any(car));
        }

        void check(List<CarStatus> now, int t) {
            for (int car = 0; car < now.size(); car++) {
                CarStatus before = last.get(car), after = now.get(car);
                String at = where(car) + "step " + t + ", " + before + " -> " + after + ": ";
                assertTrue(after.floor() >= 0 && after.floor() < floors, at + "off the building");
                assertTrue(Math.abs(after.floor() - before.floor()) <= 1, at + "moved more than one floor");
                if (before.doorsOpen()) {
                    assertFalse(after.doorsOpen(), at + "doors stayed open for a second step");
                    assertEquals(before.floor(), after.floor(), at + "moved with its doors open");
                }
                if (after.floor() != before.floor()) {
                    assertFalse(after.doorsOpen(), at + "moved and opened in one step");
                    assertFalse(carCalls.get(car).contains(before.floor()),
                            at + "left a floor where one of its car calls was waiting");
                }
                if (before.direction() != IDLE && after.direction() != IDLE && before.direction() != after.direction()) {
                    assertFalse(beyond(car, before.floor(), before.direction()),
                            at + "turned around with stops still ahead");
                }
                if (after.floor() != before.floor()) {
                    Direction moved = after.floor() > before.floor() ? UP : DOWN;
                    assertTrue(beyond(car, before.floor(), moved), at + "moved " + moved + " with no stop that way (LOOK turns, or idles, instead)");
                }
                if (!before.doorsOpen() && before.direction() == IDLE && stopAt(car, before.floor())) {
                    assertEquals(new CarStatus(before.floor(), IDLE, true), after, at + "an IDLE car with a stop at its own floor opens there, still IDLE");
                }
                if (before.direction() == IDLE && after.direction() != IDLE) {
                    int up = Integer.MAX_VALUE, down = Integer.MAX_VALUE;
                    for (int f = 0; f < floors; f++) if (stopAt(car, f)) {
                        if (f > before.floor()) up = Math.min(up, f - before.floor());
                        if (f < before.floor()) down = Math.min(down, before.floor() - f);
                    }
                    assertEquals(up <= down ? UP : DOWN, after.direction(), at + "an IDLE car heads for its nearest stop, UP on a tie");
                }
                if (after.doorsOpen() && !before.doorsOpen()) serve(car, after, at);
                if (!after.doorsOpen() && after.direction() != IDLE) {
                    assertTrue(any(car), at + "heading somewhere with no stops");
                }
                if (!after.doorsOpen() && after.direction() == IDLE && !stopAt(car, after.floor())) {
                    // With a stop at its own floor, an IDLE car stays IDLE (it opens next), whatever else it has.
                    assertFalse(beyond(car, after.floor(), UP) || beyond(car, after.floor(), DOWN),
                            at + "IDLE with its doors closed while it has stops elsewhere");
                }
                if (!before.doorsOpen() && !after.doorsOpen() && before.direction() == IDLE && after.direction() == IDLE
                        && after.floor() == before.floor() && any(car) && pendingAtStart.get(car)) {
                    fail(at + "an IDLE car with a stop at its own floor waited instead of opening");
                }
            }
            last = now;
        }

        void serve(int car, CarStatus status, String at) {
            int floor = status.floor();
            Direction d = status.direction();
            Set<Integer> calls = carCalls.get(car);
            Set<List<Object>> halls = hallCalls.get(car);
            boolean had = calls.contains(floor) || halls.contains(List.of(floor, UP)) || halls.contains(List.of(floor, DOWN));
            assertTrue(had, at + "opened its doors at a floor where it had no stop");
            boolean carCall = calls.remove(floor);
            if (d == IDLE) {
                halls.remove(List.of(floor, UP));
                halls.remove(List.of(floor, DOWN));
                return;
            }
            Direction other = d == UP ? DOWN : UP;
            boolean sameWay = halls.remove(List.of(floor, d));
            if (!carCall && !sameWay) {
                fail(at + "opened heading " + d + " with no stop there that way (it should have turned first)");
            }
            if (!beyond(car, floor, d)) halls.remove(List.of(floor, other));
        }

        void allServed() {
            for (int car = 0; car < carCalls.size(); car++) {
                assertTrue(carCalls.get(car).isEmpty(), where(car) + "car calls never served: " + carCalls.get(car));
                assertTrue(hallCalls.get(car).isEmpty(), where(car) + "hall calls never served: " + hallCalls.get(car));
            }
        }
    }
}
