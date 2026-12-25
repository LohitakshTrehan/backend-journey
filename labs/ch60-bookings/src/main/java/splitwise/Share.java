package splitwise;

/** One person's part of an expense: cents for an exact split, whole percent for a percent split. */
public record Share(String user, long value) {
}
