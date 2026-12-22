// learner: new file (Step 1)
package notifications;

final class SmsChannel extends GatewayChannel {

    SmsChannel(Gateway gateway) {
        super(gateway);
    }

    @Override
    public String name() {
        return "sms";
    }

    @Override
    String address(Recipient to) {
        return to.phone();
    }

    @Override
    String subject(Message message) {
        return "";
    }

    @Override
    String body(Message message) {
        return Text.cut(message.title() + ": " + message.body(), 160);
    }
}
