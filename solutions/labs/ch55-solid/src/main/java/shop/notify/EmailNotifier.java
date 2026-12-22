// learner: new file (Step 2)
package shop.notify;

import shop.checkout.Notifier;
import shop.checkout.PlacedOrder;

/** Emails the receipt, with the subject the legacy code used. */
public final class EmailNotifier implements Notifier {

    private final Mailer mailer;

    public EmailNotifier(Mailer mailer) {
        this.mailer = mailer;
    }

    @Override
    public void orderPlaced(PlacedOrder order) {
        mailer.send(order.email(), "Order " + order.id() + " confirmed", order.receipt());
    }
}
