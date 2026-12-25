package notifications;

/** A way to reach a person, such as email or SMS: the innermost sender, which talks to a gateway. */
public interface Channel extends Sender {

    /** The channel's name, as users' preferences refer to it, such as "email". */
    String name();
}
