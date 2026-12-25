package pubsub;

/** What subscribe returns. */
public interface Subscription {
    /** Ends the subscription: see {@link Broker} for exactly when its handler stops being called. */
    void cancel();
}
