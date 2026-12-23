// learner: new file (Step 5)
package splitwise;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Balances and pairwise debts. Each recorded share moves cents from a sharer to the payer. */
final class Ledger {
    private final Map<String, Long> balances = new LinkedHashMap<>();
    private final Map<String, Map<String, Long>> owed = new HashMap<>(); // owed.get(a).get(b): what a owes b, net

    void addUser(String user) {
        if (user == null || user.isBlank()) throw new IllegalArgumentException("no user");
        if (balances.putIfAbsent(user, 0L) != null) throw new IllegalArgumentException(user + " already exists");
    }

    /** Every check first, then every change, so a refused call changes nothing. */
    void record(String payer, long cents, List<Share> shares) {
        known(payer);
        for (Share s : shares) known(s.user());
        Map<String, Long> next = new HashMap<>();
        long own = 0; // the payer's own share, which the payer doesn't owe anyone
        for (Share s : shares) {
            if (s.user().equals(payer)) own = s.value();
        }
        try {
            // Only final balances must fit: the payer gains the total less their own share, once.
            next.put(payer, Math.addExact(balances.get(payer), cents - own));
            for (Share s : shares) {
                if (s.user().equals(payer)) continue;
                next.put(s.user(), Math.subtractExact(balances.get(s.user()), s.value()));
                net(s.user(), payer, s.value());
            }
        } catch (ArithmeticException e) {
            throw new IllegalArgumentException("that would take a balance or a debt past what a long holds", e);
        }
        balances.putAll(next);
        for (Share s : shares) {
            if (!s.user().equals(payer)) owe(s.user(), payer, s.value());
        }
    }

    long balance(String user) {
        known(user);
        return balances.get(user);
    }

    Map<String, Map<String, Long>> owed() {
        return owed;
    }

    Map<String, Long> balances() {
        return balances;
    }

    /** What {@code from} would owe {@code to} after owing it {@code cents} more; negative: the other way. */
    private long net(String from, String to, long cents) {
        long fromOwes = owed.getOrDefault(from, Map.of()).getOrDefault(to, 0L);
        long toOwes = owed.getOrDefault(to, Map.of()).getOrDefault(from, 0L);
        return Math.addExact(fromOwes - toOwes, cents); // one of the two is 0, so the subtraction can't overflow
    }

    private void owe(String from, String to, long cents) {
        long net = net(from, to, cents);
        Map<String, Long> fromOwes = owed.computeIfAbsent(from, k -> new HashMap<>());
        Map<String, Long> toOwes = owed.computeIfAbsent(to, k -> new HashMap<>());
        fromOwes.remove(to);
        toOwes.remove(from);
        if (net > 0) fromOwes.put(to, net);
        if (net < 0) toOwes.put(from, -net);
    }

    private void known(String user) {
        if (user == null || !balances.containsKey(user)) throw new IllegalArgumentException("no user " + user);
    }
}
