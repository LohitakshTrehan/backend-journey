package shop.notify;

/** Sends one email. In production an SMTP client; in tests, a list. */
public interface Mailer {

    void send(String to, String subject, String body);
}
