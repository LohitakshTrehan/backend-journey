package shop.legacy;

import java.util.ArrayList;
import java.util.List;

/**
 * The legacy code's mail client: static methods. In this lab it keeps each message in a list
 * instead of sending it.
 */
public final class Smtp {

    /** One email. */
    public record Mail(String to, String subject, String body) {
    }

    private static final List<Mail> OUTBOX = new ArrayList<>();

    private Smtp() {
    }

    public static void send(String to, String subject, String body) {
        OUTBOX.add(new Mail(to, subject, body));
    }

    public static List<Mail> outbox() {
        return List.copyOf(OUTBOX);
    }

    /** Added for tests. */
    public static void clear() {
        OUTBOX.clear();
    }
}
