package parking;

import java.time.Instant;

/** What park hands back: the ticket's number, the vehicle, where it parked and when. */
public record Ticket(String id, String plate, VehicleType type, int level, int spot, Instant entered) {
}
