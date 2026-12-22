package shop.model;

/** Money is a whole number of cents, never a double. */
public final class Money {

    private Money() {
    }

    /** 1234 becomes "$12.34". Cents are never negative here. */
    public static String format(long cents) {
        if (cents < 0) {
            throw new IllegalArgumentException("negative amount: " + cents);
        }
        return "$" + cents / 100 + "." + String.format(java.util.Locale.ROOT, "%02d", cents % 100);
    }
}
