package notifications;

/** A provider's API, such as an email or SMS service. Returns the provider's id for the message. */
@FunctionalInterface
public interface Gateway {

    String deliver(String to, String subject, String body) throws GatewayException;
}
