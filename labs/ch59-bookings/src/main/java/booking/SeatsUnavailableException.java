package booking;

import java.util.List;

/** Thrown when some of the seats asked for are held or booked; names those seats. */
public class SeatsUnavailableException extends RuntimeException {
    private final List<String> seats;

    public SeatsUnavailableException(List<String> seats) {
        super("not available: " + seats);
        this.seats = List.copyOf(seats);
    }

    /** The seats that were held or booked, in the order they were asked for. */
    public List<String> seats() {
        return seats;
    }
}
