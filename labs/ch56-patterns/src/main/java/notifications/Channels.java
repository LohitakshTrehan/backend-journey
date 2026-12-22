package notifications;

/**
 * A factory: the one place that knows which class implements each channel. Callers get a
 * {@link Channel} and never name the class behind it.
 */
public final class Channels {

    private Channels() {
    }

    /** Email to the recipient's address: the subject is the title, the body is the body. */
    public static Channel email(Gateway gateway) {
        throw new UnsupportedOperationException("email: not written yet (Step 1)");
    }

    /**
     * SMS to the recipient's phone: no subject, and a body of "title: body", cut to 160
     * characters, the last three of them "...", when it's longer.
     */
    public static Channel sms(Gateway gateway) {
        throw new UnsupportedOperationException("sms: not written yet (Step 1)");
    }

    /** Push to the recipient's device: the title cut to 50 characters, as SMS cuts, and the body. */
    public static Channel push(Gateway gateway) {
        throw new UnsupportedOperationException("push: not written yet (Step 1)");
    }
}
