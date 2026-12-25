package vending;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static vending.Coin.DIME;
import static vending.Coin.DOLLAR;
import static vending.Coin.NICKEL;
import static vending.Coin.QUARTER;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(10)
class VendingTest {

    static VendingMachine stocked() {
        VendingMachine machine = new VendingMachine();
        machine.stock("A1", "Chips", 65, 5);
        machine.stock("B2", "Water", 100, 5);
        machine.stock("C3", "Gum", 40, 1);
        return machine;
    }

    static Tray tray(List<String> products, Coin... coins) {
        return new Tray(products, List.of(coins));
    }

    static Map<Coin, Integer> coins(VendingMachine machine) {
        Map<Coin, Integer> counts = new EnumMap<>(Coin.class);
        for (Coin coin : Coin.values()) counts.put(coin, machine.coins(coin));
        return counts;
    }

    static Map<Coin, Integer> counts(int dollars, int quarters, int dimes, int nickels) {
        return new EnumMap<>(Map.of(DOLLAR, dollars, QUARTER, quarters, DIME, dimes, NICKEL, nickels));
    }

    @Test
    void aNewMachineIsIdleAndEmpty() {
        VendingMachine machine = new VendingMachine();
        assertEquals(State.IDLE, machine.state());
        assertEquals(0, machine.credit());
        assertEquals(tray(List.of()), machine.take());
        assertEquals(counts(0, 0, 0, 0), coins(machine));
    }

    @Test
    void stockingAndLoadingCheckWhatTheyAreGiven() {
        VendingMachine machine = stocked();
        assertEquals(5, machine.quantity("A1"));
        machine.stock("A1", "Chips", 65, 3);
        assertEquals(8, machine.quantity("A1"), "stocking a code again adds to it");
        assertThrows(IllegalArgumentException.class, () -> machine.stock("A1", "Crisps", 65, 1), "another name");
        assertThrows(IllegalArgumentException.class, () -> machine.stock("A1", "Chips", 70, 1), "another price");
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "Mints", 0, 1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "Mints", -5, 1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "Mints", 42, 1), "not a multiple of 5");
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "Mints", 50, 0));
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "Mints", 50, -1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", null, 50, 1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock(" ", "Mints", 50, 1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock(null, "Mints", 50, 1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "", 50, 1));
        assertThrows(IllegalArgumentException.class, () -> machine.stock("D4", "  ", 50, 1), "a blank name");
        assertThrows(IllegalArgumentException.class, () -> machine.stock("A1", "chips", 65, 1), "a name in another case is another name");
        assertThrows(IllegalArgumentException.class, () -> machine.quantity("D4"), "D4 was never stocked");
        assertEquals(8, machine.quantity("A1"), "a refused restock changes nothing");
        machine.stock("A1", new String("Chips"), 65, 1);
        assertEquals(9, machine.quantity("A1"), "the same name in another String object matches: compare names with equals");
        machine.loadCoins(QUARTER, 4);
        machine.loadCoins(QUARTER, 2);
        assertEquals(counts(0, 6, 0, 0), coins(machine));
        assertThrows(IllegalArgumentException.class, () -> machine.loadCoins(DIME, 0));
        assertThrows(IllegalArgumentException.class, () -> machine.loadCoins(DIME, -1));
        assertEquals(counts(0, 6, 0, 0), coins(machine), "refused loads change nothing");
        assertThrows(IllegalArgumentException.class, () -> machine.loadCoins(null, 3));
        assertThrows(IllegalArgumentException.class, () -> machine.insert(null));
        assertThrows(IllegalArgumentException.class, () -> machine.coins(null));
    }

    @Test
    void anUnknownOrSoldOutCodeLeavesTheMachineAsItWas() {
        VendingMachine machine = stocked();
        assertThrows(IllegalArgumentException.class, () -> machine.select("Z9"));
        assertThrows(IllegalArgumentException.class, () -> machine.select(null));
        assertThrows(IllegalArgumentException.class, () -> machine.select(" A1 "), "a code is matched exactly, spaces included");
        assertThrows(IllegalArgumentException.class, () -> machine.quantity(null));
        assertThrows(IllegalArgumentException.class, () -> machine.quantity(" A1 "));
        assertEquals(State.IDLE, machine.state());
        machine.select("C3");
        machine.insert(QUARTER);
        machine.insert(DIME);
        machine.insert(NICKEL);
        machine.take();
        assertEquals(0, machine.quantity("C3"));
        assertThrows(IllegalStateException.class, () -> machine.select("C3"), "sold out");
        assertEquals(State.IDLE, machine.state());
        machine.select("A1");
        assertThrows(IllegalArgumentException.class, () -> machine.select("Z9"));
        assertThrows(IllegalStateException.class, () -> machine.select("C3"));
        assertEquals(State.SELECTED, machine.state(), "still SELECTED, still Chips");
        machine.insert(DOLLAR);
        assertEquals(List.of("Chips"), machine.take().products());
        machine.stock("C3", "Gum", 40, 2);
        machine.select("C3");
        assertEquals(State.SELECTED, machine.state(), "restocked, so it sells again");
    }

    @Test
    void aCoinInsertedBeforeSelectingFallsIntoTheTray() {
        VendingMachine machine = stocked();
        machine.insert(QUARTER);
        machine.insert(DIME);
        assertEquals(State.IDLE, machine.state());
        assertEquals(0, machine.credit());
        assertEquals(counts(0, 0, 0, 0), coins(machine), "the machine kept nothing");
        assertEquals(tray(List.of(), QUARTER, DIME), machine.take());
        assertEquals(tray(List.of()), machine.take(), "taking empties the tray");
    }

    @Test
    void exactMoneySellsTheProduct() {
        VendingMachine machine = stocked();
        machine.select("A1");
        assertEquals(State.SELECTED, machine.state());
        machine.insert(QUARTER);
        assertEquals(State.PAYING, machine.state());
        assertEquals(25, machine.credit());
        machine.insert(QUARTER);
        machine.insert(DIME);
        assertEquals(60, machine.credit());
        assertEquals(counts(0, 0, 0, 0), coins(machine), "coins held for a sale aren't the machine's yet");
        machine.insert(NICKEL);
        assertEquals(State.DISPENSING, machine.state());
        assertEquals(0, machine.credit());
        assertEquals(counts(0, 2, 1, 1), coins(machine));
        assertEquals(4, machine.quantity("A1"));
        assertEquals(tray(List.of("Chips")), machine.take());
        assertEquals(State.IDLE, machine.state());
    }

    @Test
    void paymentOverThePriceGetsChangeInTheFewestCoins() {
        VendingMachine machine = stocked();
        machine.loadCoins(QUARTER, 5);
        machine.loadCoins(DIME, 5);
        machine.loadCoins(NICKEL, 5);
        machine.select("A1");
        machine.insert(DOLLAR);
        assertEquals(State.DISPENSING, machine.state(), "a dollar covers 65 at once");
        assertEquals(tray(List.of("Chips"), QUARTER, DIME), machine.take(), "35 cents: a quarter and a dime");
        assertEquals(counts(1, 4, 4, 5), coins(machine));
    }

    @Test
    void changeIsFoundWhereTakingTheLargestCoinFirstFails() {
        VendingMachine machine = new VendingMachine();
        machine.stock("A1", "Tea", 70, 2);
        machine.loadCoins(QUARTER, 1);
        machine.loadCoins(DIME, 3);
        machine.select("A1");
        machine.insert(DOLLAR);
        assertEquals(tray(List.of("Tea"), DIME, DIME, DIME), machine.take(),
                "30 cents: a quarter leaves 5, and there are no nickels; three dimes work");
        assertEquals(counts(1, 1, 0, 0), coins(machine));
    }

    @Test
    void changeCanBeACoinTheCustomerJustInserted() {
        VendingMachine machine = new VendingMachine();
        machine.stock("C3", "Gum", 40, 2);
        machine.select("C3");
        machine.insert(NICKEL);
        machine.insert(NICKEL);
        machine.insert(DIME);
        machine.insert(QUARTER);
        assertEquals(tray(List.of("Gum"), NICKEL), machine.take(), "45 paid for 40: one of the customer's nickels");
        assertEquals(counts(0, 1, 1, 1), coins(machine));
    }

    @Test
    void withNoWayToMakeTheChangeTheMachineHandsBackTheCoinsInserted() {
        VendingMachine machine = stocked();
        machine.loadCoins(DIME, 1);
        machine.loadCoins(NICKEL, 1);
        machine.select("A1");
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        machine.insert(DOLLAR);
        assertEquals(State.IDLE, machine.state(), "85 cents of change can't be made: no sale");
        assertEquals(0, machine.credit());
        assertEquals(tray(List.of(), DOLLAR, QUARTER, QUARTER), machine.take(), "exactly the coins inserted");
        assertEquals(5, machine.quantity("A1"));
        assertEquals(counts(0, 0, 1, 1), coins(machine), "the machine's own coins are untouched");

        VendingMachine dimes = stocked();
        dimes.loadCoins(QUARTER, 2);
        dimes.select("A1");
        for (int i = 0; i < 7; i++) dimes.insert(DIME);
        assertEquals(State.IDLE, dimes.state(), "5 cents of change, and no nickel: no sale");
        assertEquals(tray(List.of(), DIME, DIME, DIME, DIME, DIME, DIME, DIME), dimes.take(),
                "the seven dimes inserted, not fewer coins worth the same");
        assertEquals(counts(0, 2, 0, 0), coins(dimes));
    }

    @Test
    void cancelHandsBackTheCoinsHeldForTheSale() {
        VendingMachine machine = stocked();
        machine.loadCoins(QUARTER, 2);
        machine.cancel();
        assertEquals(State.IDLE, machine.state(), "cancel in IDLE does nothing");
        machine.select("A1");
        machine.cancel();
        assertEquals(State.IDLE, machine.state());
        assertEquals(tray(List.of()), machine.take());
        machine.select("B2");
        machine.insert(QUARTER);
        machine.insert(DIME);
        machine.cancel();
        assertEquals(State.IDLE, machine.state());
        assertEquals(0, machine.credit());
        assertEquals(tray(List.of(), QUARTER, DIME), machine.take());
        assertEquals(counts(0, 2, 0, 0), coins(machine));
        assertEquals(5, machine.quantity("B2"));
        machine.select("B2");
        machine.insert(DIME);
        machine.insert(DIME);
        machine.insert(NICKEL);
        machine.cancel();
        assertEquals(tray(List.of(), DIME, DIME, NICKEL), machine.take(), "the coins inserted, not a quarter");
        assertEquals(counts(0, 2, 0, 0), coins(machine), "the machine's quarters stay in it");
    }

    @Test
    void theSelectionCanChangeUntilMoneyIsIn() {
        VendingMachine machine = stocked();
        machine.select("A1");
        machine.take();
        assertEquals(State.SELECTED, machine.state(), "taking from the tray doesn't end a selection");
        machine.select("B2");
        assertThrows(IllegalArgumentException.class, () -> machine.insert(null), "a null coin, in SELECTED");
        assertEquals(State.SELECTED, machine.state());
        machine.insert(QUARTER);
        assertThrows(IllegalStateException.class, () -> machine.select("A1"), "money is in for B2");
        assertThrows(IllegalArgumentException.class, () -> machine.select(null), "a null code is refused first, in every state");
        assertThrows(IllegalArgumentException.class, () -> machine.select(" "), "a blank code too");
        assertThrows(IllegalArgumentException.class, () -> machine.insert(null), "a null coin, in PAYING");
        assertThrows(IllegalStateException.class, () -> machine.select("Z9"), "PAYING refuses before it looks");
        assertEquals(State.PAYING, machine.state());
        assertEquals(25, machine.credit());
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        assertEquals(tray(List.of("Water")), machine.take());
        assertEquals(4, machine.quantity("B2"));
        assertEquals(5, machine.quantity("A1"));
    }

    @Test
    void whileDispensingOnlyTakingMovesTheMachineOn() {
        VendingMachine machine = stocked();
        machine.select("C3");
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        assertEquals(State.IDLE, machine.state(), "no change for 10 cents: refunded");
        machine.take();
        machine.loadCoins(DIME, 1);
        machine.select("C3");
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        assertEquals(State.DISPENSING, machine.state());
        assertThrows(IllegalStateException.class, () -> machine.select("A1"));
        assertThrows(IllegalArgumentException.class, () -> machine.select(null), "a null code is refused first, in every state");
        assertThrows(IllegalArgumentException.class, () -> machine.insert(null), "a null coin, in DISPENSING");
        assertThrows(IllegalStateException.class, machine::cancel);
        machine.insert(NICKEL);
        assertEquals(State.DISPENSING, machine.state(), "a coin now falls straight through");
        assertEquals(0, machine.credit());
        assertEquals(tray(List.of("Gum"), DIME, NICKEL), machine.take());
        assertEquals(State.IDLE, machine.state());
        assertEquals(counts(0, 2, 0, 0), coins(machine));
    }

    @Test
    void theTrayFillsUntilItIsEmptied() {
        VendingMachine machine = stocked();
        machine.insert(DIME);
        machine.select("A1");
        machine.insert(QUARTER);
        machine.cancel();
        machine.select("B2");
        machine.insert(DOLLAR);
        machine.insert(NICKEL);
        assertEquals(tray(List.of("Water"), QUARTER, DIME, NICKEL), machine.take(), "largest coins first");
        assertEquals(tray(List.of()), machine.take());
    }

    @Test
    void moneyAndProductsAddUpWhateverTheCustomerDoes() {
        String[] codes = {"A1", "B2", "C3", "D4"};
        int[] prices = {65, 100, 40, 15};
        for (long seed = 1; seed <= 200; seed++) {
            Random random = new Random(seed);
            VendingMachine machine = new VendingMachine();
            int stocked = 0;
            for (int i = 0; i < codes.length; i++) {
                int n = 1 + random.nextInt(3);
                machine.stock(codes[i], "P" + i, prices[i], n);
                stocked += n;
            }
            int loaded = 0;
            for (Coin coin : Coin.values()) {
                int n = random.nextInt(4);
                if (n > 0) machine.loadCoins(coin, n);
                loaded += n * coin.cents();
            }
            int inserted = 0, taken = 0, keptForSales = 0, productsTaken = 0;
            List<String> log = new ArrayList<>();
            for (int step = 0; step < 60; step++) {
                int op = random.nextInt(10);
                State before = machine.state();
                int creditBefore = machine.credit();
                int[] left = new int[codes.length];
                for (int i = 0; i < codes.length; i++) left[i] = machine.quantity(codes[i]);
                try {
                    if (op < 3) {
                        String code = codes[random.nextInt(codes.length)];
                        log.add("select " + code);
                        machine.select(code);
                    } else if (op < 8) {
                        Coin coin = Coin.values()[random.nextInt(4)];
                        log.add("insert " + coin);
                        inserted += coin.cents();
                        machine.insert(coin);
                    } else if (op < 9) {
                        log.add("cancel");
                        machine.cancel();
                    } else {
                        log.add("take");
                        Tray tray = machine.take();
                        taken += tray.coins().stream().mapToInt(Coin::cents).sum();
                        productsTaken += tray.products().size();
                        assertTrue(isLargestFirst(tray.coins()), "seed " + seed + ": coins not largest first");
                    }
                } catch (IllegalStateException | IllegalArgumentException refused) {
                    assertEquals(before, machine.state(), "seed " + seed + " " + log + ": a refusal changed the state");
                    assertEquals(creditBefore, machine.credit(), "seed " + seed + " " + log);
                }
                for (int i = 0; i < codes.length; i++) {
                    int sold = left[i] - machine.quantity(codes[i]);
                    assertTrue(sold == 0 || sold == 1, "seed " + seed + ": sold " + sold + " at once");
                    keptForSales += sold * prices[i];
                }
                String at = "seed " + seed + " after " + log + ": ";
                for (Coin coin : Coin.values()) assertTrue(machine.coins(coin) >= 0, at + "negative " + coin);
                assertEquals(machine.state() == State.PAYING, machine.credit() > 0, at + "credit outside PAYING");
                assertEquals(loaded + keptForSales, value(machine),
                        at + "the machine must keep exactly the price of each sale");
            }
            if (machine.state() == State.PAYING) machine.cancel();
            Tray rest = machine.take();
            taken += rest.coins().stream().mapToInt(Coin::cents).sum();
            productsTaken += rest.products().size();
            assertEquals(loaded + inserted, value(machine) + taken, "seed " + seed + ": money appeared or vanished");
            assertEquals(stocked, quantities(machine, codes) + productsTaken, "seed " + seed + ": products");
        }
    }

    static int quantities(VendingMachine machine, String[] codes) {
        int total = 0;
        for (String code : codes) total += machine.quantity(code);
        return total;
    }

    static int value(VendingMachine machine) {
        int total = 0;
        for (Coin coin : Coin.values()) total += machine.coins(coin) * coin.cents();
        return total;
    }

    static boolean isLargestFirst(List<Coin> coins) {
        for (int i = 1; i < coins.size(); i++) {
            if (coins.get(i).cents() > coins.get(i - 1).cents()) return false;
        }
        return true;
    }
}
