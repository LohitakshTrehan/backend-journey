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
        // learner: Step 1
        return new EmailChannel(gateway);
    }

    /**
     * SMS to the recipient's phone: no subject, and a body of "title: body", cut to 160
     * characters, the last three of them "...", when it's longer.
     */
    public static Channel sms(Gateway gateway) {
        // learner: Step 1
        return new SmsChannel(gateway);
    }

    /** Push to the recipient's device: the title cut to 50 characters, as SMS cuts, and the body. */
    public static Channel push(Gateway gateway) {
        // learner: Step 1
        return new PushChannel(gateway);
    }
}
