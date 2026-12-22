// learner: new file (Step 1)
package notifications;

/** Shortening text for small screens. */
final class Text {

    private Text() {
    }

    /** The text itself when it fits, else its first max - 3 characters and "...". */
    static String cut(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max - 3) + "...";
    }
}
