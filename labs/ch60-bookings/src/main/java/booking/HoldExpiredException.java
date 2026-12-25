package booking;

/** Thrown when a hold is confirmed at or after the moment it expires. */
public class HoldExpiredException extends RuntimeException {
    public HoldExpiredException(String holdId) {
        super(holdId + " expired");
    }
}
