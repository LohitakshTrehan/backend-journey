package booking;

import java.time.Instant;
import java.util.List;

/** Seats kept for one user until {@code expiresAt}: the id H1, H2 and so on, in the order made. */
public record Hold(String id, String show, String user, List<String> seats, Instant expiresAt) {
    public Hold {
        seats = List.copyOf(seats);
    }
}
