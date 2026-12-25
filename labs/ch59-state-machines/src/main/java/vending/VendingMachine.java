package vending;

/**
 * A vending machine that takes coins and gives change, for one customer at a time.
 *
 * <p><b>Products and coins.</b> The operator stocks products under codes such as "A1", each with a
 * name, a price in cents (a positive multiple of 5) and a quantity, and loads coins the machine can
 * give as change. Stocking a code again adds to its quantity, and its name and price must match.
 * The operator can do both at any time.
 *
 * <p><b>A sale.</b> The customer selects a code, then inserts coins. The machine holds the coins
 * inserted for the sale apart, so it can hand back exactly those. When they reach the price, it
 * sells: the held coins join its own, it takes the change (what was paid minus the price) from
 * all its coins, and it drops the product and the change into the tray. If no set of its coins
 * makes the change exactly, it sells nothing: it drops the held coins into the tray and goes back
 * to IDLE. Change uses the fewest coins it can (with these four coins, only one set ever has the
 * fewest).
 *
 * <p><b>States.</b> In IDLE, {@link #select} chooses a product (SELECTED), {@link #insert} drops
 * the coin straight into the tray, and {@link #cancel} does nothing. In SELECTED, select chooses
 * another product, insert starts paying (PAYING, or a sale at once), and cancel goes back to IDLE.
 * In PAYING, select throws {@link IllegalStateException} for any code, insert adds to the
 * credit (and may make a sale), and cancel drops the held coins into the tray and goes back to
 * IDLE. In DISPENSING, select and cancel throw IllegalStateException and insert drops the coin into
 * the tray. In every state, {@link #take} empties the tray, and in DISPENSING it also goes back to
 * IDLE.
 *
 * <p>In IDLE and SELECTED, selecting a code the machine doesn't know throws
 * {@link IllegalArgumentException}, and a sold-out one {@link IllegalStateException}; either leaves
 * the machine as it was. {@link #quantity} of a code it doesn't know throws
 * IllegalArgumentException too. Any other bad argument (null, blank, zero or negative, or a restock
 * whose name or price doesn't match) throws IllegalArgumentException and changes nothing. A null or
 * blank argument is refused that way first, in every state, before anything else is checked.
 */
public final class VendingMachine {
    // Step 3: add your own fields here.

    /** An empty machine: no products, no coins, IDLE. */
    public VendingMachine() {
        throw new UnsupportedOperationException("VendingMachine: not written yet (Step 3)");
    }

    /** Adds {@code quantity} of a product under {@code code}, creating the code if it's new. */
    public void stock(String code, String name, int priceCents, int quantity) {
        throw new UnsupportedOperationException("stock: not written yet (Step 3)");
    }

    /** Loads {@code count} coins the machine can give as change. */
    public void loadCoins(Coin coin, int count) {
        throw new UnsupportedOperationException("loadCoins: not written yet (Step 3)");
    }

    /** The customer chooses the product under {@code code}. */
    public void select(String code) {
        throw new UnsupportedOperationException("select: not written yet (Step 3)");
    }

    /** The customer inserts a coin. */
    public void insert(Coin coin) {
        throw new UnsupportedOperationException("insert: not written yet (Step 3)");
    }

    /** The customer presses cancel. */
    public void cancel() {
        throw new UnsupportedOperationException("cancel: not written yet (Step 3)");
    }

    /** The customer empties the tray: products in the order they dropped, coins largest first. */
    public Tray take() {
        throw new UnsupportedOperationException("take: not written yet (Step 3)");
    }

    /** What the machine is doing. */
    public State state() {
        throw new UnsupportedOperationException("state: not written yet (Step 3)");
    }

    /** The cents inserted for the sale in progress (0 outside PAYING). */
    public int credit() {
        throw new UnsupportedOperationException("credit: not written yet (Step 3)");
    }

    /** How many of the product under {@code code} are left. */
    public int quantity(String code) {
        throw new UnsupportedOperationException("quantity: not written yet (Step 3)");
    }

    /** How many of {@code coin} the machine holds as change, not counting coins held for a sale. */
    public int coins(Coin coin) {
        throw new UnsupportedOperationException("coins: not written yet (Step 3)");
    }
    // Step 3: add your own methods and classes as you need them.
}
