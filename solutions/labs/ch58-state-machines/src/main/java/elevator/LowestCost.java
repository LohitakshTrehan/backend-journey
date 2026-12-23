// learner: new file (Step 1)
package elevator;

import java.util.Comparator;
import java.util.List;

/** The spec's rule: the car with the lowest cost in floors, the lowest number on a tie. */
final class LowestCost implements Dispatcher {
    @Override
    public Car choose(List<Car> cars, HallCall call) {
        return cars.stream()
                .min(Comparator.comparingInt((Car car) -> cost(car, call)).thenComparingInt(Car::number))
                .orElseThrow();
    }

    static int cost(Car car, HallCall call) {
        int p = car.floor(), f = call.floor();
        Direction d = car.direction();
        if (d == Direction.IDLE) return Math.abs(p - f);
        int sign = d == Direction.UP ? 1 : -1;
        if (d == call.direction() && (f - p) * sign >= 0) return Math.abs(p - f);
        int end = car.farthestStopBeyond(d).orElse(p);
        if ((f - p) * sign > 0 && (f - end) * sign > 0) end = f;
        return Math.abs(p - end) + Math.abs(end - f);
    }
}
