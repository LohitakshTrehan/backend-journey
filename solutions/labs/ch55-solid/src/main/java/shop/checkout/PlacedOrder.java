package shop.checkout;

/** An order once it has an id and a receipt: what checkout saves, and what it tells the customer. */
public record PlacedOrder(String id, String customerId, String email, long totalCents, String receipt) {
}
