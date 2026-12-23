// learner: new file (Step 1)
package parking;

/** One spot: where it is and how big. */
record Spot(int level, int number, SpotSize size) {
    static SpotSize sizeOf(char letter) {
        return switch (letter) {
            case 'M' -> SpotSize.MOTORCYCLE;
            case 'C' -> SpotSize.COMPACT;
            case 'L' -> SpotSize.LARGE;
            case 'E' -> SpotSize.EV;
            default -> throw new IllegalArgumentException("no spot is called " + letter);
        };
    }
}
