package booking;

import java.util.List;

/** A confirmed hold: its seats are sold for good. Its id is the hold's. */
public record Booking(String id, String show, String user, List<String> seats) {
    public Booking {
        seats = List.copyOf(seats);
    }
}
