// learner: new file (Step 1)
package notifications;

/** Shortening text for small screens. */
final class Text {

    private Text() {
    }

    /**
     * The text itself when it fits, else its first max - 3 characters and "...": one fewer when
     * the cut would split a character such as an emoji, which Java stores as two chars.
     */
    static String cut(String text, int max) {
        if (text.length() <= max) {
            return text;
        }
        int keep = max - 3;
        if (Character.isHighSurrogate(text.charAt(keep - 1))) {
            keep--;
        }
        return text.substring(0, keep) + "...";
    }
}
