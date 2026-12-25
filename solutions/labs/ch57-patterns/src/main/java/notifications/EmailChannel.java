// learner: new file (Step 1)
package notifications;

final class EmailChannel extends GatewayChannel {

    EmailChannel(Gateway gateway) {
        super(gateway);
    }

    @Override
    public String name() {
        return "email";
    }

    @Override
    String address(Recipient to) {
        return to.email();
    }

    @Override
    String subject(Message message) {
        return message.title();
    }

    @Override
    String body(Message message) {
        return message.body();
    }
}
