// learner: follow-up (Step 4)
package vending;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static vending.Coin.DIME;
import static vending.Coin.DOLLAR;
import static vending.Coin.QUARTER;
import static vending.VendingTest.coins;
import static vending.VendingTest.counts;
import static vending.VendingTest.tray;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** The interviewer's follow-up: the machine takes cards beside coins. */
@Timeout(10)
class VendingFollowUpTest {

    /** A card reader that answers from a script: "approve", "decline", or "fail" and "crash" (it throws). */
    static final class FakeReader implements CardReader {
        final Deque<String> answers = new ArrayDeque<>();
        final List<String> charges = new ArrayList<>();

        FakeReader(String... answers) {
            this.answers.addAll(List.of(answers));
        }

        @Override
        public boolean charge(String card, int cents) {
            charges.add(card + " " + cents);
            String answer = answers.isEmpty() ? "approve" : answers.poll();
            if (answer.equals("fail")) throw new IllegalStateException("the network is down");
            if (answer.equals("crash")) throw new UnsupportedOperationException("the reader's firmware crashed");
            return answer.equals("approve");
        }
    }

    static VendingMachine stocked(CardReader reader) {
        VendingMachine machine = new VendingMachine(reader);
        machine.stock("A1", "Chips", 65, 5);
        machine.stock("B2", "Water", 100, 5);
        return machine;
    }

    @Test
    void aCardPaysTheSelectedProductsPriceOnce() {
        FakeReader reader = new FakeReader("approve");
        VendingMachine machine = stocked(reader);
        machine.loadCoins(QUARTER, 2);
        machine.select("A1");
        assertTrue(machine.tap("card-1"));
        assertEquals(State.DISPENSING, machine.state());
        assertEquals(List.of("card-1 65"), reader.charges);
        assertEquals(tray(List.of("Chips")), machine.take());
        assertEquals(State.IDLE, machine.state());
        assertEquals(4, machine.quantity("A1"));
        assertEquals(counts(0, 2, 0, 0), coins(machine), "a card sale never touches the coins");
    }

    @Test
    void aDeclinedCardChangesNothingAndAnotherWayToPayStillWorks() {
        FakeReader reader = new FakeReader("decline", "approve");
        VendingMachine machine = stocked(reader);
        machine.select("B2");
        assertFalse(machine.tap("card-1"));
        assertEquals(State.SELECTED, machine.state());
        assertEquals(5, machine.quantity("B2"));
        assertEquals(tray(List.of()), machine.take());
        assertTrue(machine.tap("card-2"), "another card");
        assertEquals(List.of("card-1 100", "card-2 100"), reader.charges);
        assertEquals(tray(List.of("Water")), machine.take());
    }

    @Test
    void aReaderThatThrowsCountsAsADecline() {
        FakeReader reader = new FakeReader("fail");
        VendingMachine machine = stocked(reader);
        machine.select("A1");
        assertFalse(machine.tap("card-1"));
        assertEquals(State.SELECTED, machine.state());
        assertEquals(List.of("card-1 65"), reader.charges, "it tried once");
        machine.loadCoins(QUARTER, 1);
        machine.loadCoins(DIME, 1);
        machine.insert(DOLLAR);
        assertEquals(State.DISPENSING, machine.state(), "coins still work after a failed card");

        // Any exception from the reader counts, not only IllegalStateException.
        VendingMachine crashed = stocked(new FakeReader("crash"));
        crashed.select("A1");
        assertFalse(crashed.tap("card-2"), "the reader threw UnsupportedOperationException: a decline");
        assertEquals(State.SELECTED, crashed.state());
    }

    @Test
    void aCardIsTakenOnlyForASelectedProductWithNoCoinsIn() {
        FakeReader reader = new FakeReader();
        VendingMachine machine = stocked(reader);
        assertThrows(IllegalStateException.class, () -> machine.tap("card-1"), "nothing selected");
        assertEquals(State.IDLE, machine.state());
        machine.select("B2");
        machine.insert(QUARTER);
        assertThrows(IllegalStateException.class, () -> machine.tap("card-1"), "coins are in");
        assertEquals(State.PAYING, machine.state());
        assertEquals(25, machine.credit());
        machine.cancel();
        assertEquals(tray(List.of(), QUARTER), machine.take());
        machine.select("A1");
        machine.tap("card-1");
        assertThrows(IllegalStateException.class, () -> machine.tap("card-2"), "already dispensing");
        assertEquals(List.of("card-1 65"), reader.charges, "no refused tap reached the reader");
    }

    @Test
    void aMachineWithoutAReaderRefusesCards() {
        VendingMachine machine = new VendingMachine();
        machine.stock("A1", "Chips", 65, 1);
        machine.select("A1");
        assertThrows(IllegalStateException.class, () -> machine.tap("card-1"));
        assertThrows(IllegalArgumentException.class, () -> machine.tap(null), "the card is checked first");
        assertEquals(State.SELECTED, machine.state());
        assertThrows(IllegalArgumentException.class, () -> new VendingMachine(null));
        VendingMachine withReader = stocked(new FakeReader());
        withReader.select("A1");
        assertThrows(IllegalArgumentException.class, () -> withReader.tap(null));
        assertThrows(IllegalArgumentException.class, () -> withReader.tap(" "));
        assertEquals(State.SELECTED, withReader.state());
    }

    @Test
    void cashAndCardsWorkSideBySide() {
        FakeReader reader = new FakeReader();
        VendingMachine machine = stocked(reader);
        machine.loadCoins(DIME, 5);
        machine.select("A1");
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        machine.insert(QUARTER);
        assertEquals(tray(List.of("Chips"), DIME), machine.take());
        machine.select("A1");
        assertTrue(machine.tap("card-9"));
        assertEquals(tray(List.of("Chips")), machine.take());
        assertEquals(3, machine.quantity("A1"));
        assertEquals(counts(0, 3, 4, 0), coins(machine));
        assertEquals(List.of("card-9 65"), reader.charges);
    }
}
