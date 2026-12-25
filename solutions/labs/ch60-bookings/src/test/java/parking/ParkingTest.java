package parking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static parking.VehicleType.CAR;
import static parking.VehicleType.MOTORCYCLE;
import static parking.VehicleType.TRUCK;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(10)
class ParkingTest {

    /** A clock the test moves by hand. */
    static final class TestClock implements InstantSource {
        Instant now = Instant.parse("2027-07-12T08:00:00Z");

        @Override
        public Instant instant() {
            return now;
        }

        void advance(Duration d) {
            now = now.plus(d);
        }
    }

    final TestClock clock = new TestClock();

    static void at(Ticket ticket, int level, int spot, String why) {
        assertEquals(List.of(level, spot), List.of(ticket.level(), ticket.spot()), ticket + ": " + why);
    }

    @Test
    void aNewLotHasEverySpotFree() {
        ParkingLot lot = new ParkingLot(clock, "MCCL", "CCLL");
        assertEquals(1, lot.freeSpots(SpotSize.MOTORCYCLE));
        assertEquals(4, lot.freeSpots(SpotSize.COMPACT));
        assertEquals(3, lot.freeSpots(SpotSize.LARGE));
    }

    @Test
    void badArgumentsAreRefused() {
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(clock));
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(clock, "MC", ""));
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(clock, "MC", null), "a null level");
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(clock, "MCX"));
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(clock, "m"));
        assertThrows(IllegalArgumentException.class, () -> new ParkingLot(null, "MC"));
        ParkingLot lot = new ParkingLot(clock, "MCL");
        assertThrows(IllegalArgumentException.class, () -> lot.park(" ", CAR));
        assertThrows(IllegalArgumentException.class, () -> lot.park(null, CAR));
        assertThrows(IllegalArgumentException.class, () -> lot.park("KA01", null));
        assertThrows(IllegalArgumentException.class, () -> lot.exit("T1"), "nothing parked yet");
        assertThrows(IllegalArgumentException.class, () -> lot.exit(null));
        assertThrows(IllegalArgumentException.class, () -> lot.freeSpots(null));
        assertEquals(1, lot.freeSpots(SpotSize.COMPACT), "a refusal changes nothing");
        assertEquals("T1", lot.park("KA01", CAR).id(), "and uses no ticket number");
    }

    @Test
    void aVehicleGetsTheSmallestKindOfSpotItFitsThenTheLowestLevelAndSpot() {
        ParkingLot lot = new ParkingLot(clock, "LCMC", "LMCL");
        at(lot.park("BIKE-1", MOTORCYCLE), 0, 2, "the smallest kind first: M");
        at(lot.park("BIKE-2", MOTORCYCLE), 1, 1, "an M spot on level 1 beats a C spot on level 0");
        at(lot.park("BIKE-3", MOTORCYCLE), 0, 1, "no M left: the first C");
        at(lot.park("CAR-1", CAR), 0, 3, "a car never takes M; the next C");
        at(lot.park("CAR-2", CAR), 1, 2, "the last C");
        at(lot.park("CAR-3", CAR), 0, 0, "no C left: the first L");
        at(lot.park("TRUCK-1", TRUCK), 1, 0, "a truck takes only L");
        at(lot.park("BIKE-4", MOTORCYCLE), 1, 3, "a motorcycle takes L when nothing smaller is free");
        assertEquals(0, lot.freeSpots(SpotSize.LARGE));
        assertThrows(IllegalStateException.class, () -> lot.park("TRUCK-2", TRUCK));
    }

    @Test
    void aFullLotRefusesAndChangesNothing() {
        ParkingLot lot = new ParkingLot(clock, "MCL");
        lot.park("TRUCK-1", TRUCK);
        assertThrows(IllegalStateException.class, () -> lot.park("TRUCK-2", TRUCK), "only one L");
        lot.park("CAR-1", CAR);
        assertThrows(IllegalStateException.class, () -> lot.park("CAR-2", CAR), "no C or L left; a car never takes M");
        assertEquals(1, lot.freeSpots(SpotSize.MOTORCYCLE));
        assertEquals(0, lot.freeSpots(SpotSize.COMPACT));
        assertEquals("T3", lot.park("BIKE-1", MOTORCYCLE).id());
        assertThrows(IllegalStateException.class, () -> lot.park("BIKE-2", MOTORCYCLE));
    }

    @Test
    void ticketsAreNumberedInOrderAndCarryTheClocksTime() {
        ParkingLot lot = new ParkingLot(clock, "CL");
        assertEquals("T1", lot.park("KA01", CAR).id());
        clock.advance(Duration.ofMinutes(5));
        Ticket second = lot.park("KA02", TRUCK);
        assertEquals(new Ticket("T2", "KA02", TRUCK, 0, 1, clock.now), second);
        assertThrows(IllegalStateException.class, () -> lot.park("KA03", CAR), "full");
        lot.exit("T1");
        assertEquals("T3", lot.park("KA03", CAR).id());
    }

    @Test
    void aPlateParksOnceUntilItLeaves() {
        ParkingLot lot = new ParkingLot(clock, "CCL");
        Ticket first = lot.park("KA01", CAR);
        assertThrows(IllegalStateException.class, () -> lot.park("KA01", CAR));
        assertThrows(IllegalStateException.class, () -> lot.park("KA01", MOTORCYCLE));
        assertEquals(1, lot.freeSpots(SpotSize.COMPACT));
        assertEquals("T2", lot.park("ka01", CAR).id(), "plates are compared exactly: ka01 isn't KA01");
        lot.exit(first.id());
        assertEquals("T3", lot.park("KA01", CAR).id());
    }

    @Test
    void exitFreesTheSpotOnceAndTheNextVehicleTakesIt() {
        ParkingLot lot = new ParkingLot(clock, "CC");
        Ticket a = lot.park("KA01", CAR);
        Ticket b = lot.park("KA02", CAR);
        at(b, 0, 1, "the second C");
        lot.exit(a.id());
        assertEquals(1, lot.freeSpots(SpotSize.COMPACT));
        assertThrows(IllegalArgumentException.class, () -> lot.exit(a.id()), "the ticket was already used");
        at(lot.park("KA03", CAR), 0, 0, "the freed spot");
        lot.exit(b.id());
        at(lot.park("KA04", CAR), 0, 1, "the other freed spot");
        assertThrows(IllegalArgumentException.class, () -> lot.exit("T9"));
    }

    @Test
    void feesFollowTheRates() {
        assertEquals(0, stay(CAR, Duration.ofMinutes(15)), "15 minutes are free");
        assertEquals(250, stay(CAR, Duration.ofMinutes(15).plusSeconds(1)), "then the whole stay counts");
        assertEquals(250, stay(CAR, Duration.ofMinutes(15).plusNanos(1)), "even a nanosecond past 15 minutes");
        assertEquals(250, stay(CAR, Duration.ofHours(1)));
        assertEquals(500, stay(CAR, Duration.ofHours(1).plusNanos(1)), "each started hour");
        assertEquals(2_000, stay(CAR, Duration.ofHours(8)));
        assertEquals(2_000, stay(CAR, Duration.ofHours(9)), "capped at 2,000 a day");
        assertEquals(2_000, stay(CAR, Duration.ofHours(24)), "a full day is the cap");
        assertEquals(2_250, stay(CAR, Duration.ofHours(24).plusMinutes(1)), "a day, then a started hour");
        assertEquals(4_250, stay(CAR, Duration.ofHours(49)));
        assertEquals(4_000, stay(CAR, Duration.ofHours(47).plusMinutes(59)), "a day, then 24 started hours, capped");
        assertEquals(300, stay(MOTORCYCLE, Duration.ofHours(3)));
        assertEquals(1_000, stay(MOTORCYCLE, Duration.ofHours(23)));
        assertEquals(1_000, stay(TRUCK, Duration.ofHours(2)));
        assertEquals(7_000, stay(TRUCK, Duration.ofHours(30)), "4,000 for the day, then 6 hours at 500");
    }

    long stay(VehicleType type, Duration d) {
        ParkingLot lot = new ParkingLot(clock, "L");
        Ticket ticket = lot.park("P", type);
        clock.advance(d);
        return lot.exit(ticket.id());
    }

    @Test
    void aClockThatStepsBackChargesNothing() {
        ParkingLot lot = new ParkingLot(clock, "C");
        Ticket ticket = lot.park("KA01", CAR);
        clock.advance(Duration.ofHours(-3));
        assertEquals(0, lot.exit(ticket.id()));
    }

    @Test
    void randomTrafficKeepsEveryRule() {
        String letters = "MCL";
        for (long seed = 1; seed <= 100; seed++) {
            Random random = new Random(seed);
            List<String> levels = new ArrayList<>();
            for (int l = 0, n = 1 + random.nextInt(3); l < n; l++) {
                StringBuilder level = new StringBuilder();
                for (int s = 0, m = 1 + random.nextInt(6); s < m; s++) level.append(letters.charAt(random.nextInt(3)));
                levels.add(level.toString());
            }
            ParkingLot lot = new ParkingLot(clock, levels.toArray(String[]::new));
            Map<String, Ticket> parked = new HashMap<>();
            int nextNumber = 1;
            for (int i = 0; i < 80; i++) {
                String where = "seed " + seed + " " + levels + " step " + i + ": ";
                if (parked.isEmpty() || random.nextInt(3) > 0) {
                    VehicleType type = List.of(VehicleType.MOTORCYCLE, VehicleType.CAR, VehicleType.TRUCK).get(random.nextInt(3));
                    String plate = "P" + random.nextInt(12);
                    int[] expected = expectedSpot(levels, parked, type);
                    if (parked.values().stream().anyMatch(t -> t.plate().equals(plate)) || expected == null) {
                        assertThrows(IllegalStateException.class, () -> lot.park(plate, type), where + plate);
                        continue;
                    }
                    Ticket ticket = lot.park(plate, type);
                    assertEquals("T" + nextNumber++, ticket.id(), where);
                    at(ticket, expected[0], expected[1], where + "the first free spot by the rule");
                    parked.put(ticket.id(), ticket);
                } else {
                    List<String> ids = new ArrayList<>(parked.keySet());
                    String id = ids.get(random.nextInt(ids.size()));
                    clock.advance(Duration.ofMinutes(random.nextInt(200)));
                    assertTrue(lot.exit(id) >= 0, where);
                    parked.remove(id);
                }
                for (SpotSize size : List.of(SpotSize.MOTORCYCLE, SpotSize.COMPACT, SpotSize.LARGE)) {
                    // Each size's letter by name, not by its place in the enum, which a later change may reorder.
                    char letter = size == SpotSize.MOTORCYCLE ? 'M' : size == SpotSize.COMPACT ? 'C' : 'L';
                    long total = String.join("", levels).chars().filter(c -> c == letter).count();
                    long used = parked.values().stream()
                            .filter(t -> levels.get(t.level()).charAt(t.spot()) == letter).count();
                    assertEquals(total - used, lot.freeSpots(size), where + "free " + size);
                }
            }
        }
    }

    /** The test's own reading of the rule: the level and spot a vehicle should get, or null. */
    static int[] expectedSpot(List<String> levels, Map<String, Ticket> parked, VehicleType type) {
        String order = switch (type) {
            case MOTORCYCLE -> "MCL";
            case CAR -> "CL";
            default -> "L"; // a truck (and the follow-up's new vehicle never comes here)
        };
        for (char size : order.toCharArray()) {
            for (int l = 0; l < levels.size(); l++) {
                for (int s = 0; s < levels.get(l).length(); s++) {
                    final int level = l, spot = s;
                    boolean taken = parked.values().stream().anyMatch(t -> t.level() == level && t.spot() == spot);
                    if (levels.get(l).charAt(s) == size && !taken) return new int[] {l, s};
                }
            }
        }
        return null;
    }

}
