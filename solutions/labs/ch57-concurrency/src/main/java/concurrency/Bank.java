package concurrency;

/**
 * Accounts that move money between them, from many threads at once. Each account is guarded by
 * its own lock (the account object's monitor), so transfers between different pairs of accounts
 * run in parallel.
 */
public final class Bank {

    /** One account. Its balance is read and written only while its monitor is held. */
    static final class Account {
        final int id;
        long balance;

        Account(int id, long balance) {
            this.id = id;
            this.balance = balance;
        }
    }

    private final Account[] accounts;

    public Bank(int count, long initialBalance) {
        accounts = new Account[count];
        for (int i = 0; i < count; i++) {
            accounts[i] = new Account(i, initialBalance);
        }
    }

    public long balance(int id) {
        Account account = accounts[id];
        synchronized (account) {
            return account.balance;
        }
    }

    /**
     * Every balance added up, read under every lock at once, in id order, so no transfer is half
     * seen. The recursion nests one {@code synchronized} block per account: fine for thousands of
     * accounts, a stack overflow for tens of thousands.
     */
    public long total() {
        return totalFrom(0);
    }

    private long totalFrom(int i) {
        if (i == accounts.length) {
            return 0;
        }
        synchronized (accounts[i]) {
            return accounts[i].balance + totalFrom(i + 1);
        }
    }

    /**
     * Moves money if the source has enough; returns whether it did. Locks the source, then the
     * destination: two transfers in opposite directions can each take their first lock and wait
     * forever for the other's. Kept to show that deadlock.
     */
    public boolean transferNaive(int from, int to, long amount) {
        Account source = accounts[from];
        Account target = accounts[to];
        synchronized (source) {
            synchronized (target) {
                return move(source, target, amount);
            }
        }
    }

    /**
     * Moves money if the source has enough; returns whether it did. Never deadlocks, whatever
     * other transfers run at the same time. A transfer from an account to itself changes nothing
     * and returns whether the balance covers the amount. Throws {@link IllegalArgumentException}
     * for an amount that isn't positive.
     */
    public boolean transfer(int from, int to, long amount) {
        // learner: Step 3
        if (amount <= 0) {
            throw new IllegalArgumentException("amount must be positive: " + amount);
        }
        Account source = accounts[from];
        Account target = accounts[to];
        Account first = source.id < target.id ? source : target;
        Account second = first == source ? target : source;
        synchronized (first) {
            synchronized (second) {
                return move(source, target, amount);
            }
        }
    }

    private static boolean move(Account source, Account target, long amount) {
        if (source.balance < amount) {
            return false;
        }
        source.balance -= amount;
        target.balance += amount;
        return true;
    }
}
