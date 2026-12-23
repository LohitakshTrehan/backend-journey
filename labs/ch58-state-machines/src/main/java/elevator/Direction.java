package elevator;

/**
 * Which way a car is heading, or IDLE when it's heading nowhere: with no stops, or with a stop at its
 * own floor that it serves next. A hall call is UP or DOWN, never IDLE.
 */
public enum Direction {
    UP, DOWN, IDLE
}
