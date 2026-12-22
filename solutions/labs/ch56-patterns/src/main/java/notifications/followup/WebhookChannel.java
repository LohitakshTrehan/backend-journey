// learner: new file (Step 5)
package notifications.followup;

import notifications.Channel;
import notifications.Gateway;
import notifications.GatewayException;
import notifications.Message;
import notifications.Result;

/**
 * Posts every message to one URL as JSON: {"user":...,"title":...,"body":...}, no subject.
 * Strings are escaped as JSON requires: quote, backslash, and every control character.
 */
public final class WebhookChannel implements Channel {

    private final String url;
    private final Gateway gateway;

    public WebhookChannel(String url, Gateway gateway) {
        this.url = url;
        this.gateway = gateway;
    }

    @Override
    public String name() {
        return "webhook";
    }

    @Override
    public Result send(Message message) {
        String json = "{\"user\":" + quote(message.to().userId()) + ",\"title\":" + quote(message.title())
            + ",\"body\":" + quote(message.body()) + "}";
        try {
            return new Result.Sent(name(), gateway.deliver(url, "", json));
        } catch (GatewayException e) {
            return new Result.Failed(e.getMessage(), e.retryable());
        }
    }

    static String quote(String text) {
        StringBuilder out = new StringBuilder("\"");
        for (char c : text.toCharArray()) {
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
                }
            }
        }
        return out.append('"').toString();
    }
}
