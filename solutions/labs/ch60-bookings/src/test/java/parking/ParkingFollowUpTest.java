// learner: follow-up (Step 2)
package parking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static parking.ParkingTest.at;
import static parking.VehicleType.CAR;
import static parking.VehicleType.ELECTRIC_CAR;
import static parking.VehicleType.MOTORCYCLE;
import static parking.VehicleType.TRUCK;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** The interviewer's follow-up: some compact spots have chargers. */
@Timeout(10)
class ParkingFollowUpTest {

    final ParkingTest.TestClock clock = new ParkingTest.TestClock();

    @Test
    void anElectricCarTakesAChargingSpotFirst() {
        ParkingLot lot = new ParkingLot(clock, "CCE", "E");
        at(lot.park("EV-1", ELECTRIC_CAR), 0, 2, "an E spot, though a C comes first");
        at(lot.park("EV-2", ELECTRIC_CAR), 1, 0, "the next E spot, a level up");
        at(lot.park("EV-3", ELECTRIC_CAR), 0, 0, "no E left: it parks as a car");
        ParkingLot mixed = new ParkingLot(clock, "LEC");
        at(mixed.park("EV-4", ELECTRIC_CAR), 0, 1, "the E");
        at(mixed.park("EV-5", ELECTRIC_CAR), 0, 2, "then as a car does: the C before the L");
        assertThrows(IllegalStateException.class, () -> lot.park("EV-1", CAR), "a plate parks once");
    }

    @Test
    void otherVehiclesTakeAChargingSpotOnlyWhenNothingElseFits() {
        ParkingLot cars = new ParkingLot(clock, "EC", "L");
        at(cars.park("CAR-1", CAR), 0, 1, "the C");
        at(cars.park("CAR-2", CAR), 1, 0, "then the L");
        at(cars.park("CAR-3", CAR), 0, 0, "the E only last");
        ParkingLot bikes = new ParkingLot(clock, "EM");
        at(bikes.park("BIKE-1", MOTORCYCLE), 0, 1, "the M");
        at(bikes.park("BIKE-2", MOTORCYCLE), 0, 0, "then the E");
        ParkingLot large = new ParkingLot(clock, "EL");
        at(large.park("BIKE-3", MOTORCYCLE), 0, 1, "an L before the E, though the E is smaller");
        ParkingLot trucks = new ParkingLot(clock, "E");
        assertThrows(IllegalStateException.class, () -> trucks.park("TRUCK-1", TRUCK), "an E spot is compact");
    }

    @Test
    void chargingSpotsAreCountedApart() {
        ParkingLot lot = new ParkingLot(clock, "CEE", "LE");
        assertEquals(1, lot.freeSpots(SpotSize.COMPACT));
        assertEquals(3, lot.freeSpots(SpotSize.EV));
        lot.park("EV-1", ELECTRIC_CAR);
        assertEquals(2, lot.freeSpots(SpotSize.EV));
        assertEquals(1, lot.freeSpots(SpotSize.COMPACT));
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(clock, "Ce"));
    }

    @Test
    void anElectricCarPaysForChargingOnlyInAChargingSpot() {
        assertEquals(1_100, stay("E", ELECTRIC_CAR, Duration.ofHours(2)), "500 parking and 600 charging");
        assertEquals(0, stay("E", ELECTRIC_CAR, Duration.ofMinutes(15)), "15 minutes are free, charging too");
        assertEquals(550, stay("E", ELECTRIC_CAR, Duration.ofMinutes(16)), "250 and 300");
        assertEquals(1_100, stay("E", ELECTRIC_CAR, Duration.ofMinutes(70)), "two started hours of the whole stay, charging included");
        assertEquals(12_500, stay("E", ELECTRIC_CAR, Duration.ofHours(30)), "3,500 parking, capped; 9,000 charging, not");
        assertEquals(500, stay("C", ELECTRIC_CAR, Duration.ofHours(2)), "no charger: a car's fee");
        assertEquals(500, stay("E", CAR, Duration.ofHours(2)), "a car in an E spot doesn't charge");
        assertEquals(200, stay("E", MOTORCYCLE, Duration.ofHours(2)));
    }

    long stay(String level, VehicleType type, Duration d) {
        ParkingLot lot = new ParkingLot(clock, level);
        Ticket ticket = lot.park("P", type);
        clock.advance(d);
        return lot.exit(ticket.id());
    }
}
