// learner: new file (Step 3)
package booking;

/**
 * A hold and where it stands. Its state changes only under its show's lock.
 */
final class Claim {
    enum Status { HELD, CONFIRMED, RELEASED }

    private final Show show;
    private final Hold hold;
    private Status status = Status.HELD;

    Claim(Show show, Hold hold) {
        this.show = show;
        this.hold = hold;
    }

    Show show() {
        return show;
    }

    Hold hold() {
        return hold;
    }

    Status status() {
        return status;
    }

    void become(Status next) {
        status = next;
    }

    Booking booking() {
        return new Booking(hold.id(), hold.show(), hold.user(), hold.seats());
    }
}
