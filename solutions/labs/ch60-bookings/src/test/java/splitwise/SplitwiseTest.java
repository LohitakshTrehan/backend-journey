package splitwise;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(10)
class SplitwiseTest {

    static Splitwise group(String... users) {
        Splitwise s = new Splitwise();
        for (String u : users) s.addUser(u);
        return s;
    }

    /** Sorted by name, so a failing test prints the same order every run (Map.of's order changes per JVM). */
    static Map<String, Long> sorted(Map<String, Long> m) {
        return new TreeMap<>(m);
    }

    static Map<String, Long> balances(Splitwise s, String... users) {
        Map<String, Long> b = new TreeMap<>();
        for (String u : users) b.put(u, s.balance(u));
        return b;
    }

    @Test
    void newUsersOweNothing() {
        Splitwise s = group("ana", "ben");
        assertEquals(sorted(Map.of("ana", 0L, "ben", 0L)), balances(s, "ana", "ben"));
        assertEquals(List.of(), s.debts());
        assertThrows(IllegalArgumentException.class, () -> s.addUser("ana"));
        assertThrows(IllegalArgumentException.class, () -> s.addUser(" "));
        assertThrows(IllegalArgumentException.class, () -> s.addUser(null));
        assertThrows(IllegalArgumentException.class, () -> s.balance("cal"));
    }

    @Test
    void anEqualSplitGivesTheLeftoverCentsToTheFirstListed() {
        Splitwise s = group("ana", "ben", "cal");
        s.addEqual("ana", 1_000, List.of("ana", "ben", "cal"));
        assertEquals(sorted(Map.of("ana", 666L, "ben", -333L, "cal", -333L)), balances(s, "ana", "ben", "cal"),
                "334, 333 and 333: ana's own 334 nets out");
        assertEquals(List.of(new Debt("ben", "ana", 333), new Debt("cal", "ana", 333)), s.debts());
        s.addEqual("ben", 1_001, List.of("cal", "ana"));
        assertEquals(sorted(Map.of("ana", 166L, "ben", 668L, "cal", -834L)), balances(s, "ana", "ben", "cal"),
                "cal 501, ana 500: the payer needn't share");
        assertEquals(List.of(new Debt("ana", "ben", 167), new Debt("cal", "ana", 333), new Debt("cal", "ben", 501)),
                s.debts(), "ben owed ana 333, and now ana owes ben 500: netted, ana owes ben 167");
    }

    @Test
    void anExactSplitMustAddUp() {
        Splitwise s = group("ana", "ben", "cal");
        s.addExact("ana", 900, List.of(new Share("ben", 600), new Share("cal", 300)));
        assertEquals(sorted(Map.of("ana", 900L, "ben", -600L, "cal", -300L)), balances(s, "ana", "ben", "cal"));
        assertThrows(IllegalArgumentException.class,
                () -> s.addExact("ana", 900, List.of(new Share("ben", 600), new Share("cal", 299))));
        assertThrows(IllegalArgumentException.class,
                () -> s.addExact("ana", 900, List.of(new Share("ben", 1_000), new Share("cal", -100))), "a negative share");
        assertEquals(sorted(Map.of("ana", 900L, "ben", -600L, "cal", -300L)), balances(s, "ana", "ben", "cal"), "nothing changed");
    }

    @Test
    void aPercentSplitGivesTheLeftoverCentsToTheLargestRoundingLosses() {
        Splitwise s = group("ana", "ben", "cal", "dev");
        s.addPercent("dev", 999, List.of(new Share("ana", 10), new Share("ben", 20), new Share("cal", 70)));
        assertEquals(sorted(Map.of("ana", -100L, "ben", -200L, "cal", -699L, "dev", 999L)), balances(s, "ana", "ben", "cal", "dev"),
                "99.9, 199.8 and 699.3: the two cents left go to 99.9 and 199.8");
        Splitwise t = group("ana", "ben");
        t.addPercent("ana", 1_001, List.of(new Share("ben", 50), new Share("ana", 50)));
        assertEquals(-501, t.balance("ben"), "500.5 each: on a tie, the first listed gets the cent");
        Splitwise u = group("ana", "ben", "cal");
        u.addPercent("ana", 100, List.of(new Share("ben", 33), new Share("cal", 34), new Share("ana", 33)));
        assertEquals(sorted(Map.of("ana", 67L, "ben", -33L, "cal", -34L)), balances(u, "ana", "ben", "cal"));
        Splitwise w = group("ana", "ben", "cal", "dev");
        w.addPercent("dev", 999, List.of(new Share("ana", 70), new Share("ben", 20), new Share("cal", 10)));
        assertEquals(sorted(Map.of("ana", -699L, "ben", -200L, "cal", -100L, "dev", 999L)), balances(w, "ana", "ben", "cal", "dev"),
                "699.3, 199.8 and 99.9: the two cents go to the largest losses, not to the first listed");
        Splitwise x = group("ana", "ben", "cal");
        x.addPercent("cal", 10, List.of(new Share("ana", 15), new Share("ben", 15), new Share("cal", 70)));
        assertEquals(sorted(Map.of("ana", -2L, "ben", -1L, "cal", 3L)), balances(x, "ana", "ben", "cal"),
                "1.5, 1.5 and 7: one cent left, for the first of the two that lost the most; nothing rounds up on its own");
    }

    @Test
    void badExpensesAreRefusedAndChangeNothing() {
        Splitwise s = group("ana", "ben");
        List<Runnable> bad = List.of(
                () -> s.addEqual("ana", 0, List.of("ben")),
                () -> s.addEqual("ana", -5, List.of("ben")),
                () -> s.addEqual("ana", 100, List.of()),
                () -> s.addEqual("ana", 100, List.of("ben", "ben")),
                () -> s.addEqual("zed", 100, List.of("ben")),
                () -> s.addEqual("ana", 100, List.of("ben", "zed")),
                () -> s.addPercent("ana", 100, List.of(new Share("ben", 60), new Share("ana", 30))),
                () -> s.addPercent("ana", 100, List.of(new Share("ben", 100), new Share("ana", 0))),
                () -> s.addPercent("ana", 100, List.of(new Share("ben", 101), new Share("ana", -1))),
                () -> s.addExact("ana", 100, List.of(new Share("ben", 100), new Share("zed", 0))),
                () -> s.addExact("ana", 100, List.of(new Share("ben", 100), new Share("ana", 0))),
                () -> s.settle("ana", "ana", 10),
                () -> s.settle("ana", "ben", 0),
                () -> s.settle("ana", "zed", 10));
        for (int i = 0; i < bad.size(); i++) {
            assertThrows(IllegalArgumentException.class, bad.get(i)::run, "bad call " + i);
        }
        assertEquals(sorted(Map.of("ana", 0L, "ben", 0L)), balances(s, "ana", "ben"));
        assertEquals(List.of(), s.debts());
        long most = Long.MAX_VALUE;
        assertThrows(IllegalArgumentException.class,
                () -> s.addExact("ana", most, List.of(new Share("ben", most), new Share("ana", most))), "shares past a long");
        s.addExact("ana", most, List.of(new Share("ben", most)));
        s.addPercent("ben", most, List.of(new Share("ana", 50), new Share("ben", 50)));
        assertEquals(sorted(Map.of("ana", most / 2, "ben", -most / 2)), balances(s, "ana", "ben"),
                "a percent split of the largest total, without overflow");
        assertThrows(IllegalArgumentException.class, () -> s.addEqual("ana", most, List.of("ben")),
                "a balance past what a long holds is refused, not wrapped");
        assertEquals(sorted(Map.of("ana", most / 2, "ben", -most / 2)), balances(s, "ana", "ben"), "and changes nothing");
        Splitwise three = group("ana", "ben", "cal");
        assertThrows(IllegalArgumentException.class, () -> three.addPercent("ana", 100, List.of(
                new Share("ana", 6_148_914_691_236_517_239L), new Share("ben", 6_148_914_691_236_517_239L),
                new Share("cal", 6_148_914_691_236_517_238L))), "percents whose sum wraps around a long to exactly 100");
        assertThrows(IllegalArgumentException.class, () -> three.addExact("ana", 100, List.of(
                new Share("ana", most), new Share("ben", most), new Share("cal", 102))),
                "exact shares whose sum wraps around a long to exactly the total");
        assertEquals(sorted(Map.of("ana", 0L, "ben", 0L, "cal", 0L)), balances(three, "ana", "ben", "cal"));
        three.addExact("ana", most, List.of(new Share("ben", most)));
        three.addExact("cal", 10, List.of(new Share("ana", 10)));
        three.addExact("ben", 10, List.of(new Share("cal", 10)));
        Map<String, Long> before = balances(three, "ana", "ben", "cal");
        List<Debt> owed = three.debts();
        assertThrows(IllegalArgumentException.class, () -> three.addExact("ana", 5, List.of(new Share("ben", 5))),
                "ben's debt to ana would pass a long, though no balance would");
        assertThrows(IllegalArgumentException.class, () -> three.addExact("ana", 11, List.of(new Share("cal", 11))),
                "ana's balance alone would pass a long");
        assertThrows(IllegalArgumentException.class, () -> three.addExact("cal", 20, List.of(new Share("ben", 20))),
                "ben's balance alone would pass a long, below");
        assertEquals(before, balances(three, "ana", "ben", "cal"), "and neither changes anything");
        assertEquals(owed, three.debts());
        // Only final balances must fit: the payer's own share never passes through a balance.
        Splitwise near = group("ana", "ben", "cal");
        near.addExact("ana", most - 5, List.of(new Share("ben", most - 5)));
        near.addExact("ana", 100, List.of(new Share("ana", 96), new Share("cal", 4)));
        assertEquals(most - 1, near.balance("ana"), "ana ends at the largest long but one, which fits");
        near.addEqual("ana", 10, List.of("ana"));
        assertEquals(most - 1, near.balance("ana"), "paying for herself alone changes no balance");
    }

    @Test
    void debtsAreNettedPerPairAndSorted() {
        Splitwise s = group("cal", "ben", "ana");
        s.addEqual("ana", 1_000, List.of("ana", "ben"));
        s.addEqual("ben", 300, List.of("ana", "ben"));
        assertEquals(List.of(new Debt("ben", "ana", 350)), s.debts(), "500 one way, 150 the other");
        s.addExact("cal", 50, List.of(new Share("ana", 20), new Share("ben", 30)));
        assertEquals(List.of(new Debt("ana", "cal", 20), new Debt("ben", "ana", 350), new Debt("ben", "cal", 30)), s.debts());
    }

    @Test
    void aPaymentSettlesDebtsAndOverpayingTurnsThemAround() {
        Splitwise s = group("ana", "ben");
        s.addEqual("ana", 700, List.of("ana", "ben"));
        s.settle("ben", "ana", 350);
        assertEquals(List.of(), s.debts());
        assertEquals(sorted(Map.of("ana", 0L, "ben", 0L)), balances(s, "ana", "ben"));
        s.settle("ben", "ana", 100);
        assertEquals(List.of(new Debt("ana", "ben", 100)), s.debts(), "ben paid 100 too much");
        assertEquals(100, s.balance("ben"));
    }

    @Test
    void randomExpensesNeverLoseACent() {
        String[] users = {"ana", "ben", "cal", "dev", "eve"};
        for (long seed = 1; seed <= 200; seed++) {
            Random random = new Random(seed);
            Splitwise s = group(users);
            for (int i = 0; i < 30; i++) {
                List<String> among = new ArrayList<>(List.of(users));
                Collections.shuffle(among, random);
                among = among.subList(0, 1 + random.nextInt(5));
                String payer = users[random.nextInt(5)];
                long cents = 1 + random.nextInt(100_000);
                Map<String, Long> before = balances(s, users);
                List<Long> shares = new ArrayList<>();
                switch (random.nextInt(4)) {
                    case 0 -> {
                        s.addEqual(payer, cents, among);
                        for (int k = 0; k < among.size(); k++) shares.add(cents / among.size() + (k < cents % among.size() ? 1 : 0));
                    }
                    case 1 -> {
                        List<Share> list = new ArrayList<>();
                        long left = cents;
                        for (int k = 0; k < among.size(); k++) {
                            long v = k == among.size() - 1 ? left : 1 + random.nextInt((int) Math.max(1, left - (among.size() - k - 1)));
                            if (k < among.size() - 1 && left - v < among.size() - k - 1) v = 1;
                            list.add(new Share(among.get(k), v));
                            shares.add(v);
                            left -= v;
                        }
                        if (left != 0 || list.stream().anyMatch(sh -> sh.value() <= 0)) continue;
                        s.addExact(payer, cents, list);
                    }
                    case 2 -> {
                        List<Share> list = new ArrayList<>();
                        int left = 100;
                        if (among.size() > 100) continue;
                        for (int k = 0; k < among.size(); k++) {
                            int v = k == among.size() - 1 ? left : 1 + random.nextInt(left - (among.size() - k - 1));
                            list.add(new Share(among.get(k), v));
                            left -= v;
                        }
                        s.addPercent(payer, cents, list);
                        long[] base = new long[list.size()], lostBy = new long[list.size()];
                        long sum = 0;
                        for (int k = 0; k < list.size(); k++) {
                            base[k] = cents * list.get(k).value() / 100;
                            lostBy[k] = cents * list.get(k).value() % 100;
                            sum += base[k];
                        }
                        for (long extra = cents - sum; extra > 0; extra--) { // the largest loss, then the first listed
                            int most = -1;
                            for (int k = 0; k < list.size(); k++) {
                                if (lostBy[k] >= 0 && (most < 0 || lostBy[k] > lostBy[most])) most = k;
                            }
                            base[most]++;
                            lostBy[most] = -1;
                        }
                        for (long b : base) shares.add(b);
                    }
                    default -> {
                        String to = users[random.nextInt(5)];
                        if (to.equals(payer)) continue;
                        s.settle(payer, to, cents);
                        among = List.of(to);
                        shares.add(cents);
                    }
                }
                long moved = 0;
                for (String u : users) {
                    long delta = s.balance(u) - before.get(u);
                    long expected = (u.equals(payer) ? cents : 0);
                    int k = among.indexOf(u);
                    if (k >= 0) expected -= shares.get(k);
                    assertEquals(expected, delta, "seed " + seed + " expense " + i + ": " + u);
                    moved += delta;
                }
                assertEquals(0, moved, "seed " + seed + ": balances must still add up to 0");
                Map<String, Long> fromDebts = new HashMap<>();
                for (Debt d : s.debts()) {
                    assertTrue(d.cents() > 0 && !d.from().equals(d.to()), "seed " + seed + ": " + d);
                    fromDebts.merge(d.to(), d.cents(), Long::sum);
                    fromDebts.merge(d.from(), -d.cents(), Long::sum);
                }
                for (String u : users) {
                    assertEquals(s.balance(u), fromDebts.getOrDefault(u, 0L), "seed " + seed + ": debts and balance of " + u);
                }
                List<Debt> debts = s.debts();
                for (int k = 1; k < debts.size(); k++) {
                    Debt a = debts.get(k - 1), b = debts.get(k);
                    int byFrom = a.from().compareTo(b.from());
                    assertTrue(byFrom < 0 || byFrom == 0 && a.to().compareTo(b.to()) < 0, "seed " + seed + ": sorted " + debts);
                    assertTrue(!(a.from().equals(b.to()) && a.to().equals(b.from())), "seed " + seed + ": a pair twice");
                }
            }
        }
    }
}
