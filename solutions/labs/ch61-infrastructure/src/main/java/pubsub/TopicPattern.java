// learner: new file (Step 6)
package pubsub;

import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/** A topic or a pattern, split into parts: "*" matches one part, and "#" at the end matches the rest. */
record TopicPattern(List<String> parts) {
    private static final Pattern PART = Pattern.compile("[A-Za-z0-9_-]+|\\*|#");

    static TopicPattern of(String text) {
        if (text == null || text.isEmpty()) throw new IllegalArgumentException("not a topic or pattern: " + text);
        List<String> parts = Arrays.asList(text.split("\\.", -1));
        for (int i = 0; i < parts.size(); i++) {
            String p = parts.get(i);
            if (!PART.matcher(p).matches() || p.equals("#") && i != parts.size() - 1) {
                throw new IllegalArgumentException("not a topic or pattern: " + text);
            }
        }
        return new TopicPattern(List.copyOf(parts));
    }

    boolean isWildcard() {
        return parts.contains("*") || parts.contains("#");
    }

    boolean matches(String topic) {
        String[] t = topic.split("\\.");
        for (int i = 0; i < parts.size(); i++) {
            String p = parts.get(i);
            if (p.equals("#")) return true;
            if (i >= t.length || !p.equals("*") && !p.equals(t[i])) return false;
        }
        return t.length == parts.size();
    }
}
