package elevator;

/** What a car's display shows: its floor, the way it's heading, and whether its doors are open. */
public record CarStatus(int floor, Direction direction, boolean doorsOpen) {
}
