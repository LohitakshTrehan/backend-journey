package splitwise;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Shared expenses among a group, in whole cents, so no cent is ever lost or made up.
 *
 * <p><b>Expenses.</b> Each expense has the user who paid, a total in cents and the users who share
 * it, who may or may not include the payer. Each sharer owes the payer their share. There are
 * three ways to split:
 * <ul>
 *   <li><b>Equally</b> ({@link #addEqual}): each share is the total divided by the number of
 *       sharers, rounded down, and the cents left over go one each to the first sharers in the
 *       order listed. 1,000 among three is 334, 333 and 333.</li>
 *   <li><b>Exactly</b> ({@link #addExact}): the shares are given in cents and must add up to the
 *       total.</li>
 *   <li><b>By percent</b> ({@link #addPercent}): the shares are whole percents from 1 to 100 that
 *       must add up to 100. Each share is the total times its percent, divided by 100 and rounded
 *       down; the cents left over go one each to the shares that lost the most in rounding, and on
 *       a tie, to the first listed.</li>
 * </ul>
 *
 * <p><b>Balances and debts.</b> A user's {@link #balance} is what they're owed minus what they owe,
 * so every balance adds up to 0. {@link #debts} lists who owes whom: for each pair of users, what
 * one owes the other across every expense and payment, netted, so a pair appears at most once,
 * and never with 0 cents. The list is sorted by the debtor's name, then the creditor's.
 * {@link #settle} records a payment from one user to another, which reduces what the payer owes
 * (paying more than that leaves the other one owing the rest back).
 *
 * <p>An unknown user, a user added twice, a user listed twice in one expense, no sharers, a total
 * or a payment of 0 cents or less, an exact or percent share given as 0 or less (an equal split
 * may still give someone 0 cents, as 2 cents among three does), shares that don't add up, settling
 * with yourself, an expense or payment that would take a balance or a debt past what a
 * {@code long} holds, or any other bad argument throws {@link IllegalArgumentException}, and
 * changes nothing.
 */
public final class Splitwise {
    // learner: begin (Step 5)
    private final Ledger ledger = new Ledger();
    // learner: end

    /** Adds a user, with a balance of 0. */
    public void addUser(String user) {
        // learner: Step 5
        ledger.addUser(user);
    }

    /** {@code paidBy} paid {@code cents}, shared equally among {@code among}. */
    public void addEqual(String paidBy, long cents, List<String> among) {
        // learner: Step 5
        ledger.record(paidBy, cents, Splits.equal(cents, among));
    }

    /** {@code paidBy} paid {@code cents}, shared in exact amounts that add up to it. */
    public void addExact(String paidBy, long cents, List<Share> shares) {
        // learner: Step 5
        ledger.record(paidBy, cents, Splits.exact(cents, shares));
    }

    /** {@code paidBy} paid {@code cents}, shared by whole percents that add up to 100. */
    public void addPercent(String paidBy, long cents, List<Share> percents) {
        // learner: Step 5
        ledger.record(paidBy, cents, Splits.percent(cents, percents));
    }

    /** {@code from} paid {@code to} back {@code cents}. */
    public void settle(String from, String to, long cents) {
        // learner: Step 5
        if (cents <= 0) throw new IllegalArgumentException("a payment is more than 0 cents: " + cents);
        if (from != null && from.equals(to)) throw new IllegalArgumentException("settling with yourself");
        ledger.record(from, cents, List.of(new Share(to, cents)));
    }

    /** What {@code user} is owed (positive) or owes (negative), in cents. */
    public long balance(String user) {
        // learner: Step 5
        return ledger.balance(user);
    }

    /** Who owes whom, netted per pair, sorted by debtor then creditor. */
    public List<Debt> debts() {
        // learner: Step 5
        List<Debt> debts = new ArrayList<>();
        for (Map.Entry<String, Map<String, Long>> from : new TreeMap<>(ledger.owed()).entrySet()) {
            for (Map.Entry<String, Long> to : new TreeMap<>(from.getValue()).entrySet()) {
                if (to.getValue() > 0) debts.add(new Debt(from.getKey(), to.getKey(), to.getValue()));
            }
        }
        return debts;
    }
    // learner: hidden (Step 6)

    /**
     * Payments that would settle every balance, made greedily: while anyone owes, the user who owes
     * the most pays the user who is owed the most the smaller of the two amounts; on a tie, the
     * name that sorts first. With n users whose balance isn't 0, that's at most n - 1 payments. It
     * changes nothing: it's a plan, not a record.
     */
    public List<Debt> simplify() {
        return Simplifier.greedy(ledger.balances());
    }
    // learner: end
}
