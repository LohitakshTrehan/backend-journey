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
        balances.merge(payer, cents, Long::sum);
        for (Share s : shares) {
            balances.merge(s.user(), -s.value(), Long::sum);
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

    private void owe(String from, String to, long cents) {
        Map<String, Long> fromOwes = owed.computeIfAbsent(from, k -> new HashMap<>());
        Map<String, Long> toOwes = owed.computeIfAbsent(to, k -> new HashMap<>());
        long net = fromOwes.getOrDefault(to, 0L) - toOwes.getOrDefault(from, 0L) + cents; // what from owes to now
        fromOwes.remove(to);
        toOwes.remove(from);
        if (net > 0) fromOwes.put(to, net);
        if (net < 0) toOwes.put(from, -net);
    }

    private void known(String user) {
        if (user == null || !balances.containsKey(user)) throw new IllegalArgumentException("no user " + user);
    }
}
