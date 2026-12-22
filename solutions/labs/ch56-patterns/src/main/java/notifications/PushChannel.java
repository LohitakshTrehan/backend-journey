// learner: new file (Step 1)
package notifications;

final class PushChannel extends GatewayChannel {

    PushChannel(Gateway gateway) {
        super(gateway);
    }

    @Override
    public String name() {
        return "push";
    }

    @Override
    String address(Recipient to) {
        return to.deviceToken();
    }

    @Override
    String subject(Message message) {
        return Text.cut(message.title(), 50);
    }

    @Override
    String body(Message message) {
        return message.body();
    }
}
