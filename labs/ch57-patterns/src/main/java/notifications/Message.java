package notifications;

/** One notification for one person. The id is unique per message, so a repeat can be spotted. */
public record Message(String id, Recipient to, String title, String body, Urgency urgency) {
}
