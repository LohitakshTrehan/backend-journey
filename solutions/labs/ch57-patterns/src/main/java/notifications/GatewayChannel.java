// learner: new file (Step 1)
package notifications;

/**
 * What every channel does the same way: pick the address, refuse a missing one, call the
 * gateway, and turn its checked exception into a result. A template method: subclasses fill
 * in the address and the text.
 */
abstract class GatewayChannel implements Channel {

    private final Gateway gateway;

    GatewayChannel(Gateway gateway) {
        this.gateway = gateway;
    }

    abstract String address(Recipient to);

    abstract String subject(Message message);

    abstract String body(Message message);

    @Override
    public final Result send(Message message) {
        String to = address(message.to());
        if (to == null || to.isBlank()) {
            return new Result.Dropped("no " + name() + " address");
        }
        try {
            return new Result.Sent(name(), gateway.deliver(to, subject(message), body(message)));
        } catch (GatewayException e) {
            return new Result.Failed(e.getMessage(), e.retryable());
        }
    }
}
