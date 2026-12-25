// learner: follow-up (Step 6)
package splitwise;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static splitwise.SplitwiseTest.balances;
import static splitwise.SplitwiseTest.group;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** The interviewer's follow-up: settle up in as few payments as you reasonably can. */
@Timeout(10)
class SplitwiseFollowUpTest {

    @Test
    void aChainOfDebtsBecomesOnePayment() {
        Splitwise s = group("ana", "ben", "cal");
        s.addExact("ana", 1_000, List.of(new Share("ben", 1_000)));
        s.addExact("ben", 1_000, List.of(new Share("cal", 1_000)));
        assertEquals(List.of(new Debt("ben", "ana", 1_000), new Debt("cal", "ben", 1_000)), s.debts());
        assertEquals(List.of(new Debt("cal", "ana", 1_000)), s.simplify());
    }

    @Test
    void simplifyingChangesNothing() {
        Splitwise s = group("ana", "ben", "cal");
        s.addEqual("ana", 900, List.of("ana", "ben", "cal"));
        List<Debt> before = s.debts();
        Map<String, Long> balances = balances(s, "ana", "ben", "cal");
        assertEquals(s.simplify(), s.simplify());
        assertEquals(before, s.debts());
        assertEquals(balances, balances(s, "ana", "ben", "cal"));
        assertEquals(List.of(), group("ana").simplify(), "nobody owes anything");
    }

    @Test
    void theMostOwedIsPaidFirstAndTiesGoByName() {
        Splitwise s = group("ana", "ben", "cal");
        s.addExact("cal", 200, List.of(new Share("ben", 100), new Share("ana", 100)));
        assertEquals(List.of(new Debt("ana", "cal", 100), new Debt("ben", "cal", 100)), s.simplify());
        Splitwise t = group("ana", "ben", "cal");
        t.addExact("ana", 100, List.of(new Share("cal", 100)));
        t.addExact("ben", 100, List.of(new Share("cal", 100)));
        assertEquals(List.of(new Debt("cal", "ana", 100), new Debt("cal", "ben", 100)), t.simplify(),
                "two creditors tied: the name that sorts first is paid first");
    }

    @Test
    void theGreedyPlanIsNotAlwaysTheShortest() {
        Splitwise s = group("a", "b", "c", "d", "e");
        s.addExact("a", 400, List.of(new Share("e", 400)));
        s.addExact("b", 300, List.of(new Share("d", 300)));
        s.addExact("c", 200, List.of(new Share("d", 200)));
        assertEquals(3, s.debts().size(), "e owes a; d owes b and c");
        assertEquals(List.of(new Debt("d", "a", 400), new Debt("e", "b", 300), new Debt("d", "c", 100),
                new Debt("e", "c", 100)), s.simplify(), "d owes the most and a is owed the most: four payments");
    }

    @Test
    void thePlanSettlesEveryBalanceInAtMostNMinusOnePayments() {
        String[] users = {"ana", "ben", "cal", "dev", "eve", "fay"};
        for (long seed = 1; seed <= 300; seed++) {
            Random random = new Random(seed);
            Splitwise s = group(users);
            for (int i = 0; i < 1 + random.nextInt(8); i++) {
                String payer = users[random.nextInt(users.length)];
                String other = users[random.nextInt(users.length)];
                long cents = 1 + random.nextInt(10_000);
                if (!other.equals(payer)) s.addExact(payer, cents, List.of(new Share(other, cents)));
            }
            Map<String, Long> left = new HashMap<>(balances(s, users));
            long owing = left.values().stream().filter(b -> b != 0).count();
            List<Debt> plan = s.simplify();
            assertTrue(plan.size() <= Math.max(0, owing - 1), "seed " + seed + ": " + plan.size() + " payments for " + owing + " people");
            for (Debt d : plan) {
                assertTrue(d.cents() > 0 && left.get(d.from()) < 0 && left.get(d.to()) > 0, "seed " + seed + ": " + d);
                left.merge(d.from(), d.cents(), Long::sum);
                left.merge(d.to(), -d.cents(), Long::sum);
            }
            assertTrue(left.values().stream().allMatch(b -> b == 0), "seed " + seed + ": the plan leaves " + left);
        }
    }
}
