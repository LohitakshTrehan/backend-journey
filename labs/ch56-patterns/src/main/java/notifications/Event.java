package notifications;

import java.util.List;

/** Something that happened in the app. Sealed: these three are all the kinds there are. */
public sealed interface Event {

    /** Unique per event. */
    String id();

    /** Someone commented on a note; everyone watching it may want to know. */
    record CommentAdded(String id, String noteTitle, String authorId, List<String> watcherIds) implements Event {
        public CommentAdded {
            watcherIds = List.copyOf(watcherIds);
        }
    }

    /** A user's password changed: a security alert. */
    record PasswordChanged(String id, String userId) implements Event {
    }

    /** A user's payment was declined. */
    record PaymentFailed(String id, String userId, long amountCents) implements Event {
    }
}
