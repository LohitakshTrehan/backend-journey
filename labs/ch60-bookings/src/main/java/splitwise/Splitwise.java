package splitwise;

import java.util.List;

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
    // Step 5: add your own fields here.

    /** Adds a user, with a balance of 0. */
    public void addUser(String user) {
        throw new UnsupportedOperationException("addUser: not written yet (Step 5)");
    }

    /** {@code paidBy} paid {@code cents}, shared equally among {@code among}. */
    public void addEqual(String paidBy, long cents, List<String> among) {
        throw new UnsupportedOperationException("addEqual: not written yet (Step 5)");
    }

    /** {@code paidBy} paid {@code cents}, shared in exact amounts that add up to it. */
    public void addExact(String paidBy, long cents, List<Share> shares) {
        throw new UnsupportedOperationException("addExact: not written yet (Step 5)");
    }

    /** {@code paidBy} paid {@code cents}, shared by whole percents that add up to 100. */
    public void addPercent(String paidBy, long cents, List<Share> percents) {
        throw new UnsupportedOperationException("addPercent: not written yet (Step 5)");
    }

    /** {@code from} paid {@code to} back {@code cents}. */
    public void settle(String from, String to, long cents) {
        throw new UnsupportedOperationException("settle: not written yet (Step 5)");
    }

    /** What {@code user} is owed (positive) or owes (negative), in cents. */
    public long balance(String user) {
        throw new UnsupportedOperationException("balance: not written yet (Step 5)");
    }

    /** Who owes whom, netted per pair, sorted by debtor then creditor. */
    public List<Debt> debts() {
        throw new UnsupportedOperationException("debts: not written yet (Step 5)");
    }
}
