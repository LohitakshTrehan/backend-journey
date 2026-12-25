// learner: new file (Step 5)
package splitwise;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

/** The three ways to split a total into shares, each in whole cents that add up to the total. */
final class Splits {
    private Splits() {
    }

    static List<Share> equal(long cents, List<String> among) {
        positive(cents);
        if (among == null || among.isEmpty()) throw new IllegalArgumentException("no one shares it");
        distinct(among);
        long each = cents / among.size(), left = cents % among.size();
        List<Share> shares = new ArrayList<>();
        for (int i = 0; i < among.size(); i++) shares.add(new Share(among.get(i), each + (i < left ? 1 : 0)));
        return shares;
    }

    static List<Share> exact(long cents, List<Share> given) {
        positive(cents);
        checkShares(given);
        long sum = 0;
        for (Share s : given) {
            if (s.value() > cents - sum) throw new IllegalArgumentException("the shares add up to more than " + cents);
            sum += s.value(); // never past cents, so never past what a long holds
        }
        if (sum != cents) throw new IllegalArgumentException("the shares add up to " + sum + ", not " + cents);
        return List.copyOf(given);
    }

    static List<Share> percent(long cents, List<Share> percents) {
        positive(cents);
        checkShares(percents);
        long sum = 0;
        for (Share s : percents) {
            if (s.value() > 100) throw new IllegalArgumentException("a percent over 100: " + s);
            sum += s.value();
        }
        if (sum != 100) throw new IllegalArgumentException("the percents add up to " + sum + ", not 100");
        long[] amounts = new long[percents.size()];
        long[] lost = new long[percents.size()];
        long given = 0;
        long hundreds = cents / 100, rest = cents % 100;
        for (int i = 0; i < percents.size(); i++) {
            long p = percents.get(i).value();
            // cents * p / 100 without overflow: (100 * hundreds + rest) * p / 100
            amounts[i] = hundreds * p + rest * p / 100;
            lost[i] = rest * p % 100;
            given += amounts[i];
        }
        for (long left = cents - given; left > 0; left--) {
            int most = 0;
            for (int i = 1; i < lost.length; i++) if (lost[i] > lost[most]) most = i;
            amounts[most]++;
            lost[most] = -1; // one extra cent each at most
        }
        List<Share> shares = new ArrayList<>();
        for (int i = 0; i < percents.size(); i++) shares.add(new Share(percents.get(i).user(), amounts[i]));
        return shares;
    }

    private static void positive(long cents) {
        if (cents <= 0) throw new IllegalArgumentException("a total is more than 0 cents: " + cents);
    }

    private static void checkShares(List<Share> shares) {
        if (shares == null || shares.isEmpty()) throw new IllegalArgumentException("no one shares it");
        List<String> users = new ArrayList<>();
        for (Share s : shares) {
            if (s == null || s.value() <= 0) throw new IllegalArgumentException("a share is more than 0: " + s);
            users.add(s.user());
        }
        distinct(users);
    }

    private static void distinct(List<String> users) {
        if (new HashSet<>(users).size() != users.size()) throw new IllegalArgumentException("a user listed twice: " + users);
    }
}
