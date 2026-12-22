package notifications;

import java.time.ZoneId;

/** Who a message goes to, and how to reach them. Any address may be null: not every user has every channel. */
public record Recipient(String userId, String email, String phone, String deviceToken, ZoneId zone) {
}
