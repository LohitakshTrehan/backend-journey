package vending;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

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
    // learner: begin (Step 3)
    private final Catalog catalog = new Catalog();
    private final CoinBox coinBox = new CoinBox();
    private final List<String> trayProducts = new ArrayList<>();
    private final List<Coin> trayCoins = new ArrayList<>();
    private Mode mode = new Idle();
    private CardReader reader; // null: this machine takes no cards
    // learner: end

    /** An empty machine: no products, no coins, IDLE. */
    public VendingMachine() {
        // learner: Step 3
    }

    // learner: hidden (Step 4)

    /** A machine that also takes cards, through {@code reader}. */
    public VendingMachine(CardReader reader) {
        if (reader == null) throw new IllegalArgumentException("no card reader");
        this.reader = reader;
    }
    // learner: end

    /** Adds {@code quantity} of a product under {@code code}, creating the code if it's new. */
    public void stock(String code, String name, int priceCents, int quantity) {
        // learner: Step 3
        catalog.stock(code, name, priceCents, quantity);
    }

    /** Loads {@code count} coins the machine can give as change. */
    public void loadCoins(Coin coin, int count) {
        // learner: Step 3
        if (coin == null) throw new IllegalArgumentException("no coin");
        if (count <= 0) throw new IllegalArgumentException("load at least one coin: " + count);
        coinBox.add(coin, count);
    }

    /** The customer chooses the product under {@code code}. */
    public void select(String code) {
        // learner: Step 3
        if (code == null || code.isBlank()) throw new IllegalArgumentException("no code");
        mode = mode.select(this, code);
    }

    /** The customer inserts a coin. */
    public void insert(Coin coin) {
        // learner: Step 3
        if (coin == null) throw new IllegalArgumentException("no coin");
        mode = mode.insert(this, coin);
    }

    /** The customer presses cancel. */
    public void cancel() {
        // learner: Step 3
        mode = mode.cancel(this);
    }

    /** The customer empties the tray: products in the order they dropped, coins largest first. */
    public Tray take() {
        // learner: Step 3
        List<Coin> coins = new ArrayList<>(trayCoins);
        coins.sort(Comparator.comparingInt(Coin::cents).reversed());
        Tray tray = new Tray(trayProducts, coins);
        trayProducts.clear();
        trayCoins.clear();
        mode = mode.take();
        return tray;
    }

    // learner: hidden (Step 4)

    /**
     * Pays for the selected product with {@code card}, only in SELECTED (no coins in); in any other
     * state, or on a machine with no card reader, it throws {@link IllegalStateException}. It
     * charges the price once. Approved: the product drops into the tray (DISPENSING) and it returns
     * true. Declined, or the reader throws: nothing changes (still SELECTED) and it returns false.
     * A card sale never touches the coins. A null or blank card throws
     * {@link IllegalArgumentException}, checked first, in any state.
     */
    public boolean tap(String card) {
        if (card == null || card.isBlank()) throw new IllegalArgumentException("no card");
        if (reader == null) throw new IllegalStateException("this machine takes no cards");
        mode = mode.tap(this, card);
        return mode.state() == State.DISPENSING;
    }
    // learner: end

    /** What the machine is doing. */
    public State state() {
        // learner: Step 3
        return mode.state();
    }

    /** The cents inserted for the sale in progress (0 outside PAYING). */
    public int credit() {
        // learner: Step 3
        return mode.credit();
    }

    /** How many of the product under {@code code} are left. */
    public int quantity(String code) {
        // learner: Step 3
        return catalog.find(code).quantity();
    }

    /** How many of {@code coin} the machine holds as change, not counting coins held for a sale. */
    public int coins(Coin coin) {
        // learner: Step 3
        if (coin == null) throw new IllegalArgumentException("no coin");
        return coinBox.count(coin);
    }
    // learner: begin (Step 3) add your own methods and classes as you need them.

    Product product(String code) {
        return catalog.find(code);
    }

    void drop(List<Coin> coins) {
        trayCoins.addAll(coins);
    }

    /** Sells {@code product} for {@code held}, or hands the coins back when it can't make change. */
    Mode sell(Product product, List<Coin> held) {
        int paid = held.stream().mapToInt(Coin::cents).sum();
        coinBox.add(held);
        List<Coin> change = coinBox.change(paid - product.price()).orElse(null);
        if (change == null) {
            coinBox.remove(held);
            drop(held);
            return new Idle();
        }
        coinBox.remove(change);
        product.take();
        trayProducts.add(product.name());
        drop(change);
        return new Dispensing();
    }

    /** Sells {@code product} by card, or stays as it was when the card is declined. */
    Mode sellByCard(Product product, String card, Mode unchanged) {
        boolean approved;
        try {
            approved = reader.charge(card, product.price());
        } catch (RuntimeException e) {
            approved = false;
        }
        if (!approved) return unchanged;
        product.take();
        trayProducts.add(product.name());
        return new Dispensing();
    }
    // learner: end
}
