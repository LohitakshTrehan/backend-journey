# 59 · Machine coding: state machines

A machine-coding round hands you a short spec and 90 minutes to make it work, and most of its problems are state machines in disguise. You'll build an elevator controller and a vending machine against a timer, then absorb each interviewer's twist, and measure how much of your code the twist forced you to change.

## The round you're practicing

This chapter takes week 81, 6 to 8 hours. Chapters 56 to 58 taught the parts: objects behind interfaces, the patterns that pay, and threads. This chapter and the next two put the parts under a clock. A **machine-coding round** is an interview in which you write working code for a small system, usually in 60 to 120 minutes, and then run it. It differs from an **object-oriented design (OOD) round**, where you talk through classes on a whiteboard and nothing runs. Machine coding checks both at once: is the design sound, and does the code work?

Each build in Part VII has the same shape:

1. **A spec and a facade.** The spec is the Javadoc of one class, the facade, whose few public methods are the system's whole interface. You design everything behind it.
2. **90 minutes.** Start a timer. The tests drive only the facade, so any design that meets the spec passes.
3. **The follow-up.** When the timer ends, you open a sealed file with the interviewer's twist and a second test file. You get 30 minutes. Commit your core build before you start, so `git diff --stat` can show what the twist made you change.
4. **The rubric.** You score your design on eight rows, then read the reference design and compare.

You've worked this way before. A React component's props are a facade: the parent sees `<NoteEditor note={...} onSave={...} />`, never the hooks inside. React Testing Library tests what a user sees, not the component's state, so you can rewrite the inside without touching a test. These builds work the same way: the tests are the user, the facade is the props, and the inside is yours.

### Ninety minutes, spent well

The first instinct is to start typing. It's a common mistake, because the code then grows in whatever shape the first method happened to take. A better split of the 90 minutes:

| Phase | Minutes | What you produce |
| --- | --- | --- |
| Clarify | 5 | The rules in your own words, as a short list in a comment, and what's out of scope |
| Entities | 5 | The nouns (car, request, coin, product) and the verbs (step, insert, select) |
| Sketch | 10 | A class list with one line of responsibility each, and the state diagram |
| Core | 45 | The main path working: one car moving, one sale with exact money |
| Edges | 15 | Refusals, rare paths, a test of your own |
| Tidy | 10 | Names, a read-through, nothing half-done |

In a real interview, clarifying means asking. Here the spec is fixed, so clarifying means reading the Javadoc twice and writing down every rule before you code. The rubric's first row scores exactly that.

## State machines you already use

A **state machine** is a system that is always in one of a fixed set of states, and moves between them only in response to events, by rules called transitions. You write them all the time without the name. Here is a fetch's status in TypeScript:

```ts
type Fetch =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; notes: Note[] }
  | { status: 'error'; message: string };
```

That type is a state machine's states, with the data each one carries. The reducer you'd write for it, `(state, event) => state`, holds the transitions. The alternative, three booleans called `isLoading`, `hasError` and `hasData`, allows eight combinations, and four of them are nonsense. A state machine makes those impossible states impossible to write. Libraries such as XState take the idea further, with statecharts that nest states and run regions side by side.

The vocabulary, which interviewers use:

| Term | Meaning | In a vending machine |
| --- | --- | --- |
| State | Where the system is now; it decides how the next event is handled | PAYING |
| Event | Something that happens to the system | A coin is inserted |
| Transition | A rule: in this state, on this event, go to that state | PAYING + coin that reaches the price → DISPENSING |
| Guard | A condition a transition needs | "the credit reaches the price" |
| Action | What happens during a transition | Drop the product and the change into the tray |

Draw the states as boxes and the transitions as arrows labeled with events, and you have a **state diagram**. It's the most useful 3 minutes of a machine-coding round, because each arrow becomes a test and each missing arrow becomes a question: what happens if someone presses cancel while the product is dropping?

## Four ways to write one in Java

Take the smallest state machine there is, a coin-operated turnstile. It's LOCKED or UNLOCKED. A coin unlocks it; a push while unlocked lets one person through and locks it again. Java gives you four ways to write it, and Java 21 makes the third safer.

**An enum and a switch.** The states are an enum, and one method switches on the state:

```java
enum Gate { LOCKED, UNLOCKED }

static Gate next(Gate gate, Event event) {
    return switch (gate) {
        case LOCKED -> event == Event.COIN ? Gate.UNLOCKED : Gate.LOCKED;
        case UNLOCKED -> event == Event.PUSH ? Gate.LOCKED : Gate.UNLOCKED;
    };
}
```

**An enum whose constants carry behavior.** Each constant overrides the methods it needs, so each state's rules sit together, in what Java calls constant-specific class bodies:

```java
enum Turnstile {
    LOCKED {
        Turnstile coin() { return UNLOCKED; }
        Turnstile push() { return LOCKED; }
    },
    UNLOCKED {
        Turnstile coin() { return UNLOCKED; }
        Turnstile push() { return LOCKED; }
    };

    abstract Turnstile coin();
    abstract Turnstile push();
}
```

**The State pattern.** Each state is a class, every method returns the next state, and a state can carry data of its own, such as the money paid so far, which an enum constant, one instance shared by everyone, can't. Here a fare gate remembers how much has been paid:

```java
sealed interface Fare permits Waiting, Paid {
    Fare coin(int cents);
    Fare push();
}

record Waiting(int paid, int price) implements Fare {
    public Fare coin(int cents) {
        return paid + cents >= price ? new Paid(price) : new Waiting(paid + cents, price);
    }

    public Fare push() {
        return this; // still locked
    }
}

record Paid(int price) implements Fare {
    public Fare coin(int cents) {
        return this; // the coin is returned
    }

    public Fare push() {
        return new Waiting(0, price);
    }
}
```

Drawn, the fare gate looks like this. Read the blue arrow aloud: in Waiting, on a coin, if it reaches the price, go to Paid. Each arrow is one branch of a method above.

![A fare gate: two states, two events, five arrows](../images/ch59-fare-gate.png)

**A transition table.** The rules become data: a map from each state and event to the next state. A table can be printed, checked for missing arrows, drawn, or loaded from a file:

```java
static final Map<Gate, Map<Event, Gate>> TABLE = new EnumMap<>(Map.of(
        Gate.LOCKED, new EnumMap<>(Map.of(Event.COIN, Gate.UNLOCKED, Event.PUSH, Gate.LOCKED)),
        Gate.UNLOCKED, new EnumMap<>(Map.of(Event.COIN, Gate.UNLOCKED, Event.PUSH, Gate.LOCKED))));
```

Back to the State pattern: because `Fare` is a sealed interface, Java 21 lets other code switch over its states with no `default`, and the compiler fails the build if a new state is ever left out (JEP 441):

```java
static String describe(Fare fare) {
    return switch (fare) {
        case Waiting w -> "insert " + (w.price() - w.paid()) + " more cents";
        case Paid p -> "push to go through";
    };
}
```

How to choose:

| Way | Pros | Cons | Pick it when |
| --- | --- | --- | --- |
| Enum and a switch | Short; the whole machine is in one method | Every new state edits every switch; states can't carry their own data | A few states, a few events, simple rules |
| Enum with behavior | Each state's rules sit together; the compiler makes every state answer every event | Still no data per state; a big enum grows long | Fixed states whose behavior differs, like a door or a traffic light |
| State pattern | States carry data (the coins paid so far); a new state is a new class; each class is small and testable | More classes; the whole machine is spread across files, so the diagram matters more | States that hold different data and behave differently, like a vending machine |
| Transition table | The machine is data you can print, check and draw; easy to change without code | Guards and actions fit awkwardly; a missing arrow or a key put twice is a runtime error, not a compile error | Many states driven by configuration, like an order workflow |

Not every state machine needs a pattern. An elevator car's state has two parts that change on their own: its doors are open or closed, and it's heading up, down or nowhere. Two fields hold that, and one method decides what happens next. A State pattern there would need a class for every combination. Statecharts call such parts orthogonal regions; in code, they're just two fields.

## The two hard parts

Each build has one part that's an algorithm, not just bookkeeping. Know them before you start the timer.

### Scheduling an elevator: LOOK

An elevator controller answers two questions, and good designs keep them apart. **Dispatch** is which car answers a button pressed on a floor. **Scheduling** is the order in which one car visits its stops. The common scheduling rules:

| Rule | How it moves | Stops 5, 2 and 8 pressed, car at 0 | Weakness |
| --- | --- | --- | --- |
| First come, first served | To each stop in the order pressed | 0 → 5 → 2 → 8: 14 floors | Back and forth; someone waits while the car passes their floor |
| SCAN | Sweeps to the end of the building, then back | 0 → 2 → 5 → 8 → top | Travels to the top and bottom even with nobody there |
| LOOK | Sweeps only as far as the last stop that way, then turns | 0 → 2 → 5 → 8: 8 floors | A stop just behind the car waits for the whole sweep |

LOOK is what most real elevators do, and what the lab asks for. Its rule in one sentence: keep going while you have a reason to, and turn around when you don't. A car heading up stops for people who want to go up, and passes people who want to go down unless it's about to turn anyway.

The picture follows one car for a whole trip. Floors 5, 2 and 8 were pressed inside it, then someone on floor 4 pressed DOWN. A button pressed on a floor is a **call**, here a DOWN call. Each stop takes two steps, one to open the doors and one to close them. Find where **LOOK** passes floor 4 with its doors closed. Then compare **SCAN** and **First come, first served**, with **DOWN pressed on floor 4** on and off. SCAN's floors include the ride on to the end of the building, after its last stop.

![LOOK goes no further than its last stop, and picks up a DOWN call on the way back](../images/ch59-one-trip.png)

*[Click here to play with this interaction](../assets/ch59-one-trip/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5bfeb1aa-2066).*

Dispatch needs a cost for each car, and the lab's is in floors. An idle car costs its distance to the call, and so does a car already heading the call's way with the call at its floor or further on that way. Any other car must finish its sweep first, so it costs the floors to the end of its sweep and back. That's an estimate, not a simulation, and that's fine: an interviewer wants a reasoned rule behind an interface, so a better rule can replace it.

Here are three cars and one call. Move **The call's floor**, then switch between **UP** and **DOWN**: at floor 5, the direction alone changes which car wins. A tie goes to the car with the lower number.

![A car past the call, or going the other way, pays for the rest of its sweep](../images/ch59-car-costs.png)

*[Click here to play with this interaction](../assets/ch59-car-costs/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#5bfeb1aa-2066).*

### Making change: greedy isn't enough

Making change looks easy: give as many of the largest coin as you can, then the next. That **greedy** rule finds the fewest coins for US coins whenever the machine has every coin it needs: the US coins form what's called a canonical coin system, one where greedy is always best. A vending machine's coins run out, though. Owe 30 cents with one quarter and three dimes in the machine, and greedy takes the quarter, then needs a nickel it doesn't have, and gives up. Three dimes would have worked.

The fix is to **backtrack**: if a choice leads nowhere, try one fewer of that coin. The change is always less than the last coin inserted, and no coin is worth more than a dollar, so the search is tiny. Search every combination, keep the one with the fewest coins, and you're done. With these four coins, searching largest-first and stopping at the first combination that works also gives the fewest coins. A brute-force check run while writing this chapter tried every change from 5 to 95 cents against every stock of up to 4 quarters, 7 dimes and 9 nickels, and found no exception. Change other coins and that stops being true: with coins of 1, 3 and 4, largest-first pays 6 as 4 + 1 + 1, while 3 + 3 takes two coins. The general problem needs dynamic programming.

## What the lab builds

Two builds, each with its follow-up:

- **The elevator.** Several cars in one building, hall calls from the floors and car calls from inside the cars, LOOK scheduling, dispatch by cost, doors that stay open for a step, all on a simulated clock that moves only when the tests call `step()`. Nothing runs on threads, so every run is the same. **The follow-up** is sealed in `followup/`.
- **The vending machine.** Products under codes, coins in, change out from a limited supply of coins, a full refund when change can't be made, and four states: IDLE, SELECTED, PAYING and DISPENSING. **The follow-up** is sealed in `followup/`.

## Read alongside

**Core, this week:**

- **AlgoMaster** Low Level Design: [How to Approach Machine Coding Interviews](https://algomaster.io/learn/low-level-design/machine-coding-approach), [State Design Pattern](https://algomaster.io/learn/low-level-design/state), [UML State Machine Diagram, Step by Step](https://algomaster.io/learn/low-level-design/state-machine-diagram), [Design Elevator System](https://algomaster.io/learn/low-level-design/design-elevator-system) and [Design Vending Machine](https://algomaster.io/learn/low-level-design/design-vending-machine). Read the two designs after your builds, not before.
- **Jordan has no life** (YouTube): [Elevator System](https://www.youtube.com/watch?v=4OjHA-BcJhw), episode 3 of the Low Level Design series. Watch it after your elevator build.
- **Free:** Refactoring.Guru's [State](https://refactoring.guru/design-patterns/state) pattern, with its comparison to Strategy.

**Go deeper:**

- **AlgoMaster** Low Level Design: [How to Approach OOD Interviews](https://algomaster.io/learn/low-level-design/ood-approach), [How to Identify Entities and Model Relationships in LLD Interviews](https://algomaster.io/learn/low-level-design/identifying-entities), [UML Class Diagram Explained with Examples](https://algomaster.io/learn/low-level-design/class-diagram) and [Design Coffee Vending Machine](https://algomaster.io/learn/low-level-design/design-coffee-vending-machine). Practice: [Design a Traffic Light](https://algomaster.io/practice/low-level-design/design-state-traffic-light).
- **Free:** Stately's [What are state machines?](https://stately.ai/docs/state-machines-and-statecharts), from the makers of XState, and [statecharts.dev](https://statecharts.dev/), on nested and parallel states. Wikipedia's [Elevator algorithm](https://en.wikipedia.org/wiki/Elevator_algorithm), [LOOK algorithm](https://en.wikipedia.org/wiki/LOOK_algorithm) and [Change-making problem](https://en.wikipedia.org/wiki/Change-making_problem), which explains when greedy is enough. Oracle's tutorial on [Enum Types](https://docs.oracle.com/javase/tutorial/java/javaOO/enum.html), [JEP 409: Sealed Classes](https://openjdk.org/jeps/409) and [JEP 441: Pattern Matching for switch](https://openjdk.org/jeps/441).

## Lab

This lab stands alone. From the repo root:

```bash
cd labs/ch59-state-machines
mvn test
```

All 30 tests fail: 16 for the elevator, 14 for the vending machine. The folder holds two packages. `elevator` has the facade `ElevatorSystem` and two given types, `Direction` and `CarStatus`. `vending` has the facade `VendingMachine` and three given types, `Coin`, `State` and `Tray`. Each facade's methods throw until you write them, and you add whatever classes you like beside them. The follow-ups wait in `followup/`, outside the build, with a sealed spec for each: open one only when its build's timer is up. `rubric.md` holds the rubric. The starter's messages number the work in steps: Step 1 is the elevator, Step 2 its follow-up, Step 3 the vending machine and Step 4 its follow-up.

Work on a branch, and commit before each follow-up:

```bash
git switch -c ch59
```

### The rubric

Score each row from 1 to 4 right after a build, before you read the reference design. The full descriptions are in `rubric.md`:

| Row | What a 4 looks like |
| --- | --- |
| Clarifying | You listed the rules and edge cases before coding, and wrote down what's out of scope |
| Entities and responsibilities | Each class owns one thing, the facade only delegates, and each class could be tested alone |
| State and behavior | Each state's behavior lives in one clear place, in a form you chose for a reason |
| Extensibility | The follow-up mostly added code, and its edits were the ones you predicted |
| Correctness and tests | Every test passes, and you added one for a case you found |
| Naming and readability | Someone else could read it without you there |
| Concurrency | Every shared field is guarded, and a test shows it (not in this chapter: nothing here runs on threads) |
| Time | Both the build and the follow-up finished in time, with minutes to tidy |

An average of 3 a row is a rough pass mark: a rule of thumb, not a published bar.

### Step 1: the elevator (90 minutes)

Here is the whole spec, the facade you start from:

```java
package elevator;

import java.util.List;

/**
 * An elevator controller for one building, driven by a simulated clock.
 *
 * <p>The building has floors 0 to {@code floors - 1} and cars numbered 0 to {@code cars - 1}. Every
 * car starts at floor 0, idle, with its doors closed. Nothing moves until {@link #step()} is called.
 *
 * <p><b>Requests.</b> A hall call ({@link #requestElevator}) is a button on a floor: someone there
 * wants to go up or down. The controller gives it to one car at once and returns that car's number.
 * A car call ({@link #pressButton}) is a button inside a car. A car's stops are its car calls and
 * the hall calls given to it.
 *
 * <p><b>One step.</b> In each step, every car does one thing. If its doors are open, it closes them
 * and then decides its direction. Otherwise it decides its direction, and then: if it stops at its
 * floor, it opens its doors; else, if it's heading UP or DOWN, it moves one floor that way; else it
 * waits. So a car moves at most one floor a step, its doors stay open for exactly one step, and it
 * never moves with its doors open.
 *
 * <p><b>Direction (LOOK).</b> A car heading UP or DOWN keeps its direction while it has a stop
 * further on that way, or a car call at its floor, or a hall call there in its direction.
 * Otherwise it turns around if it has any stops left, and with none it's IDLE. An IDLE car with
 * a stop at its own floor stays IDLE; otherwise it heads for its nearest stop, and UP on a tie.
 *
 * <p><b>Stopping.</b> A car heading UP or DOWN stops at its floor for a car call there, or a hall
 * call there in its direction. Opening its doors serves both, and also the hall call there the
 * other way if the car has no stops further on in its direction (it will turn there). An IDLE car
 * stops for, and serves, every stop at its floor.
 *
 * <p><b>Which car gets a hall call.</b> The car with the lowest cost, and the lowest number on a
 * tie. For a car at floor p and a call at floor f: an IDLE car costs |p - f|; a car heading the
 * call's way, with f at or beyond p in that direction, costs |p - f|; any other car costs
 * |p - e| + |e - f|, where e is its farthest stop beyond p in its direction (e is p if there are
 * none). A hall call already waiting for a car isn't given again: the same car's number comes back.
 *
 * <p>Anything out of range throws {@link IllegalArgumentException}.
 */
public final class ElevatorSystem {
    // Step 1: add your own fields here.

    /**
     * A building with floors 0 to {@code floors - 1} and cars 0 to {@code cars - 1}, every car at
     * floor 0, idle, doors closed. Needs at least 2 floors and 1 car.
     */
    public ElevatorSystem(int floors, int cars) {
        throw new UnsupportedOperationException("ElevatorSystem: not written yet (Step 1)");
    }

    /**
     * Someone on {@code floor} pressed UP or DOWN. Gives the call to a car and returns its number.
     * There's no UP button on the top floor and no DOWN button on floor 0.
     */
    public int requestElevator(int floor, Direction direction) {
        throw new UnsupportedOperationException("requestElevator: not written yet (Step 1)");
    }

    /** Someone inside {@code car} pressed the button for {@code floor}. */
    public void pressButton(int car, int floor) {
        throw new UnsupportedOperationException("pressButton: not written yet (Step 1)");
    }

    /** Moves the clock on by one step: every car does one thing, in car order. */
    public void step() {
        throw new UnsupportedOperationException("step: not written yet (Step 1)");
    }

    /** One status per car, in car order. */
    public List<CarStatus> positions() {
        throw new UnsupportedOperationException("positions: not written yet (Step 1)");
    }
    // Step 1: add your own methods and classes as you need them.
}
```

And the two given types:

```java
package elevator;

/**
 * Which way a car is heading, or IDLE when it's heading nowhere: with no stops, or with a stop at its
 * own floor that it serves next. A hall call is UP or DOWN, never IDLE.
 */
public enum Direction {
    UP, DOWN, IDLE
}
```

```java
package elevator;

/** What a car's display shows: its floor, the way it's heading, and whether its doors are open. */
public record CarStatus(int floor, Direction direction, boolean doorsOpen) {
}
```

Start the timer, then run only the elevator's tests while you work:

```bash
mvn test -Dtest='elevator/*'
```

Each test's name says what it checks. A fair pace: by minute 30, one car moves, opens and closes its doors on time (`aCarMovesOneFloorAStepAndHoldsItsDoorsOpenForOneStep`); by minute 60, it serves stops in LOOK order and turns for a DOWN call at the top; by minute 90, dispatch picks the right car and `randomTrafficIsServedAndKeepsEveryRule` passes. That last test runs 200 random buildings, sometimes with several requests in one step. At every step it checks where each car may move, turn, wait or open, and which stops it serves, and it checks every dispatch against the cost rule. Its message names the seed, the car, the step and the rule broken. When all 16 pass, `mvn test` shows 16 passing and 14 failing.

<details><summary>Hint 1: one step, two halves</summary>

Write a car's step as the spec says it: if the doors are open, close them and decide; otherwise decide, then stop or move. Most timing bugs come from deciding at the wrong moment, or from moving and opening in one step.

</details>

<details><summary>Hint 2: what "decide" needs</summary>

Two questions answer it: does the car have a stop beyond its floor in its direction, and does it have a stop at its floor that it would serve heading that way? A car call counts either way; a hall call counts only in its own direction.

</details>

<details><summary>Hint 3: where dispatch goes</summary>

Behind an interface that takes the cars and the call and returns one car. The cost needs each car's floor, direction and farthest stop ahead, so give the car methods that answer those, and keep the cost itself out of the car.

</details>

### Step 2: the elevator's follow-up (30 minutes)

Commit, then open the sealed spec:

```bash
git add -A
git commit -m "elevator core"
cat followup/elevator.md
```

It asks for three new methods and gives you `ElevatorFollowUpTest.java` to copy in. Until the methods exist, `mvn test` stops with compile errors: expected. When it passes, 23 of the 37 tests pass. Then see what the twist cost you:

```bash
git add -A
git diff --stat HEAD
```

Note which files you edited and which you only added to, then score the rubric's Extensibility row.

### Step 3: the vending machine (90 minutes)

Start a new timer. The spec:

```java
package vending;

/**
 * A vending machine that takes coins and gives change, for one customer at a time.
 *
 * <p><b>Products and coins.</b> The operator stocks products under codes such as "A1", each with a
 * name, a price in cents (a positive multiple of 5) and a quantity, and loads coins the machine can
 * give as change. Stocking a code again adds to its quantity, and its name and price must match.
 * The operator can do both at any time.
 *
 * <p><b>A sale.</b> The customer selects a code, then inserts coins. The machine holds the coins
 * inserted for the sale apart, so it can hand back exactly those. When they reach the price, it
 * sells: the held coins join its own, it takes the change (what was paid minus the price) from
 * all its coins, and it drops the product and the change into the tray. If no set of its coins
 * makes the change exactly, it sells nothing: it drops the held coins into the tray and goes back
 * to IDLE. Change uses the fewest coins it can (with these four coins, only one set ever has the
 * fewest).
 *
 * <p><b>States.</b> In IDLE, {@link #select} chooses a product (SELECTED), {@link #insert} drops
 * the coin straight into the tray, and {@link #cancel} does nothing. In SELECTED, select chooses
 * another product, insert starts paying (PAYING, or a sale at once), and cancel goes back to IDLE.
 * In PAYING, select throws {@link IllegalStateException} for any code, insert adds to the
 * credit (and may make a sale), and cancel drops the held coins into the tray and goes back to
 * IDLE. In DISPENSING, select and cancel throw IllegalStateException and insert drops the coin into
 * the tray. In every state, {@link #take} empties the tray, and in DISPENSING it also goes back to
 * IDLE.
 *
 * <p>In IDLE and SELECTED, selecting a code the machine doesn't know throws
 * {@link IllegalArgumentException}, and a sold-out one {@link IllegalStateException}; either leaves
 * the machine as it was. {@link #quantity} of a code it doesn't know throws
 * IllegalArgumentException too. Any other bad argument (null, blank, zero or negative, or a restock
 * whose name or price doesn't match) throws IllegalArgumentException and changes nothing. A null or
 * blank argument is refused that way first, in every state, before anything else is checked.
 */
public final class VendingMachine {
    // Step 3: add your own fields here.

    /** An empty machine: no products, no coins, IDLE. */
    public VendingMachine() {
        throw new UnsupportedOperationException("VendingMachine: not written yet (Step 3)");
    }

    /** Adds {@code quantity} of a product under {@code code}, creating the code if it's new. */
    public void stock(String code, String name, int priceCents, int quantity) {
        throw new UnsupportedOperationException("stock: not written yet (Step 3)");
    }

    /** Loads {@code count} coins the machine can give as change. */
    public void loadCoins(Coin coin, int count) {
        throw new UnsupportedOperationException("loadCoins: not written yet (Step 3)");
    }

    /** The customer chooses the product under {@code code}. */
    public void select(String code) {
        throw new UnsupportedOperationException("select: not written yet (Step 3)");
    }

    /** The customer inserts a coin. */
    public void insert(Coin coin) {
        throw new UnsupportedOperationException("insert: not written yet (Step 3)");
    }

    /** The customer presses cancel. */
    public void cancel() {
        throw new UnsupportedOperationException("cancel: not written yet (Step 3)");
    }

    /** The customer empties the tray: products in the order they dropped, coins largest first. */
    public Tray take() {
        throw new UnsupportedOperationException("take: not written yet (Step 3)");
    }

    /** What the machine is doing. */
    public State state() {
        throw new UnsupportedOperationException("state: not written yet (Step 3)");
    }

    /** The cents inserted for the sale in progress (0 outside PAYING). */
    public int credit() {
        throw new UnsupportedOperationException("credit: not written yet (Step 3)");
    }

    /** How many of the product under {@code code} are left. */
    public int quantity(String code) {
        throw new UnsupportedOperationException("quantity: not written yet (Step 3)");
    }

    /** How many of {@code coin} the machine holds as change, not counting coins held for a sale. */
    public int coins(Coin coin) {
        throw new UnsupportedOperationException("coins: not written yet (Step 3)");
    }
    // Step 3: add your own methods and classes as you need them.
}
```

And the given types:

```java
package vending;

/** The coins the machine takes, worth whole cents. */
public enum Coin {
    NICKEL(5), DIME(10), QUARTER(25), DOLLAR(100);

    private final int cents;

    Coin(int cents) {
        this.cents = cents;
    }

    public int cents() {
        return cents;
    }
}
```

```java
package vending;

/**
 * What the machine is doing. IDLE: waiting for a selection. SELECTED: a product is chosen and no
 * money is in yet. PAYING: some money is in, less than the price. DISPENSING: a product is in the
 * tray, waiting to be taken.
 */
public enum State {
    IDLE, SELECTED, PAYING, DISPENSING
}
```

```java
package vending;

import java.util.List;

/**
 * What a customer takes out of the tray: the product that dropped, if any (a sale waits until the
 * tray is taken, so there's at most one), and coins, largest first.
 */
public record Tray(List<String> products, List<Coin> coins) {
    public Tray {
        products = List.copyOf(products);
        coins = List.copyOf(coins);
    }
}
```

Run its tests with `mvn test -Dtest='vending/*'`. Draw the state diagram first, from the spec's States paragraph: four boxes, and an arrow for every method in every state. A fair pace: by minute 30, an exact-money sale works; by minute 60, change and refunds; by minute 90, every refusal and `moneyAndProductsAddUpWhateverTheCustomerDoes`, which runs 200 random customers and checks that no cent appears or vanishes and that the machine keeps exactly each sale's price. When all 14 pass, all 37 tests pass.

<details><summary>Hint 1: the coins held for a sale</summary>

Keep the coins inserted for the sale in a list of their own until the sale ends. Cancel and a refused sale hand back exactly that list; a sale adds it to the machine's coins first, so change can include a coin the customer just inserted.

</details>

<details><summary>Hint 2: making change</summary>

The change is less than one dollar, so try every count of quarters, then dimes, then nickels the machine has, and keep the combination with the fewest coins. Don't commit to the first coin that fits: if the rest can't be made, try one fewer.

</details>

### Step 4: the vending machine's follow-up (30 minutes)

Commit, then open the sealed spec:

```bash
git add -A
git commit -m "vending core"
cat followup/vending.md
```

It gives you `VendingFollowUpTest.java` to copy in. When it passes, all 43 tests pass. Run `git add -A` and `git diff --stat HEAD` again, and score the rubric.

## After the timer: one good design

Read this after both builds. It's one good design, not the only one, and the rubric matters more than matching it.

### The elevator

![Dispatch and each car's state machine live in separate classes](../images/ch59-elevator-design.png)

Five types, each with one job:

| Type | Its job |
| --- | --- |
| `ElevatorSystem` | The facade: checks every argument, owns the cars, asks the dispatcher which car takes a hall call, and passes `step()` to each car |
| `Car` | One car's state (floor, direction, doors, stops) and its `step()`, which is the state machine: close and decide, or decide and then stop or move |
| `Dispatcher` | An interface: given the cars and a call, choose one |
| `LowestCost` | The spec's cost rule, the only dispatcher so far |
| `HallCall` | A record of a floor and a direction, so a call can be a key in a set |

The decisions worth defending in a review:

- **LOOK lives in one method.** The car's `decide()` holds the whole rule: keep going while there's a stop ahead or one here to serve that way, otherwise turn if any stop is left, otherwise idle. Everything else asks it.
- **Dispatch is a strategy.** The facade never computes a cost. An express car, a lowest-energy rule or a rule for the morning rush is a new `Dispatcher`, and no other class changes.
- **A car's state is two fields, not a pattern.** Doors and direction change on their own, so a class per combination would be six classes for no gain.
- **The car keeps its hall calls in the order it got them.** The spec didn't need that until the follow-up, which reassigns them in that order. Keeping order costs nothing and kept the twist cheap.

The follow-up changed two files. `Car` gained a flag for being in service, the methods that set and read it, and one that hands back its hall calls: 16 lines of code. `ElevatorSystem` gained the three methods and the check that refuses the buttons of a car out of service, 24 lines, and one existing line changed: the dispatcher is now given only the cars in service. `LowestCost` and the car's state machine didn't change at all. That's the result to aim for: a twist that adds a state ("out of service") touched the state it adds and the one place that chooses cars.

### The vending machine

![A sale moves left to right, and every way out leads back to IDLE](../images/ch59-vending-states.png)

The reference uses the State pattern: an interface, `Mode`, and a record for each state, `Idle`, `Selected`, `Paying` and `Dispensing`. Each of `Mode`'s methods returns the next state, and its defaults refuse, so each record overrides only what its state allows: beyond naming its state, `Dispensing` overrides just `take`. `Paying` carries the coins held for the sale, which is data no enum constant could hold. Around the states:

| Type | Its job |
| --- | --- |
| `VendingMachine` | The facade: the tray, the operator's methods, and one line per customer method, `mode = mode.insert(this, coin)` |
| `Catalog` and `Product` | Codes, names, prices and quantities, and the rules for stocking |
| `CoinBox` | The machine's coins, and the search that makes change |

The follow-up added one file and changed three, and deleted nothing. `CardReader` is the new interface. `Mode` gained a default `tap` that refuses, 3 lines, so IDLE, PAYING and DISPENSING refuse cards without a line of their own. `Selected`, the one state that takes a card, gained 4 lines. The facade gained the constructor, `tap` and the card sale, 23 lines. The coin states and `CoinBox` didn't change.

An enum and a switch would pass the same tests at this size, and in an interview it's quicker to write. Its cost shows in the follow-up: `tap` would be one more switch, and every new state would edit every switch. Say which you chose and why; that's what the rubric's third row scores.

## Break it

Do each on a copy, or revert after. The counts are with both follow-ups copied in, all 43 tests.

1. **Greedy change.** Make your change-maker take as many of each coin as it can, largest first, with no going back. One test fails, `changeIsFoundWhereTakingTheLargestCoinFirstFails`: `expected: <Tray[products=[Tea], coins=[DIME, DIME, DIME]]> but was: <Tray[products=[], coins=[DOLLAR]]>`. The machine refunded a dollar it could have sold against.
2. **Stop for any hall call.** In the check for a stop here that the car would serve heading its way, count a hall call at its floor in either direction, but still serve only its own direction. The check decides the direction as well as the stop. Eight tests fail, and three run out of steps: `aDownCallIsPassedOnTheWayUpAndServedOnTheWayDown` reports `still busy after 1,000 steps: [CarStatus[floor=5, direction=UP, doorsOpen=true]]`. The car opens for the DOWN call, doesn't serve it, closes, and opens again, forever. The random test names the rule: `opened heading UP with no stop there that way (it should have turned first)`.
3. **Keep the coins on cancel.** In PAYING, make cancel go back to IDLE without dropping the held coins into the tray. Four tests fail; `cancelHandsBackTheCoinsHeldForTheSale` shows `expected: <Tray[products=[], coins=[QUARTER, DIME]]> but was: <Tray[products=[], coins=[]]>`, and the random test reports `seed 1: money appeared or vanished ==> expected: <1150> but was: <1075>`.
4. **Forget the hall calls.** In `takeOutOfService`, don't hand the car's hall calls to the other cars. Three follow-up tests fail; one shows `9 went first: car 1 7, car 2 9 ==> expected: <1> but was: <0>`, because the car out of service kept its hall calls and serves them itself, where the spec gives them to the cars still in service. `itStillTakesItsPassengersWhereTheyAreGoingAndThenWaits` shows it: `car 0 serves its car calls, not the hall call ==> expected: <[4, 6]> but was: <[4, 6, 8]>`.

## Check

**1. A form component has `isSubmitting`, `isError` and `isDone` booleans. What does a state machine change, and how would you write it in TypeScript?**

<details><summary>Answer</summary>

Three booleans allow eight combinations, and only four are real (editing, submitting, failed, done). A state machine names the four and nothing else, so "submitting and failed at once" can't be written. In TypeScript it's a discriminated union, `{ status: 'editing' } | { status: 'submitting' } | { status: 'failed'; error: string } | { status: 'done' }`, with a reducer for the transitions.

</details>

**2. Why does the lab's elevator use two fields instead of the State pattern, while the vending machine uses the pattern?**

<details><summary>Answer</summary>

A car's doors and direction change independently, so its state is a pair, and a class per pair would be six classes with duplicated logic. The vending machine's states are one sequence, each behaves differently for the same method, and one of them, PAYING, carries data (the coins held). That is where the State pattern pays.

</details>

**3. A car heading UP passes floor 5, where someone pressed DOWN. When does LOOK stop for them on the way up?**

<details><summary>Answer</summary>

Only when floor 5 is where the car turns: when it has no stop above 5. Then it serves the DOWN call as it turns. Otherwise it passes, and serves the call on the way back down.

</details>

**4. Greedy change-making fails with limited coins. Give an example, and say why backtracking is cheap here.**

<details><summary>Answer</summary>

Owe 30 cents with one quarter and three dimes: greedy takes the quarter and needs a nickel it doesn't have; three dimes work. Backtracking is cheap because the change is always less than the last coin inserted, at most 95 cents, so there are at most 800 combinations of quarters, dimes and nickels to try.

</details>

**5. Your follow-up diff edited eight files. What does that tell you, and what would you change?**

<details><summary>Answer</summary>

The twist's concern was spread out: probably a rule repeated in several places, such as an `if (inService)` check in every method, or a payment check in every state. Find the one place that should own the decision (the code that chooses cars, the one state that accepts a payment) and move the rule there, so the next twist edits one or two places.

</details>

## Hard problems

**1. The express car.** Make one car serve only some floors, say the lobby and floors 10 and up. Pressing a floor it skips throws, and dispatch never gives it a call at a floor it skips. Then add a lowest-energy dispatcher beside `LowestCost`.

Done when your own tests show both, and adding the express car edited only `Car` (which floors it serves), the dispatcher's filter and the code that builds cars, and no cost rule.

<details><summary>Answer</summary>

The rule "which floors a car serves" belongs to the car, and the dispatcher filters on it, the same way it filters on being in service. If your design had the cost inside the car or the facade, the express car forces an edit there; that's the follow-up's lesson again.

</details>

**2. Destination dispatch.** In tall office buildings, people type their floor at the lobby instead of pressing UP, and the system groups people going to nearby floors into one car. Design it: a new facade method, `requestTrip(from, to)`, that returns a car, and a rule that groups trips.

Done when you have a class diagram, a written rule, and tests that show trips to floors 30 and 31 share a car while one to floor 2 doesn't.

<details><summary>Answer</summary>

One workable rule: give each car a set of destination floors for its next trip from the lobby. A new trip joins a car that hasn't left yet, has room, and already stops within two floors of the trip's floor; if none does, it goes to the car `LowestCost` would pick, which starts a new group. So 30 and 31 share a car with two stops, and floor 2 gets another car instead of adding a stop to that long ride. The facade returns the car because the rider must walk to it, so a trip's car never changes once given. The rule trades a little waiting at the lobby for fewer stops on every ride, which is why tall buildings use it.

</details>

**3. Exact change only.** Real machines light an "exact change only" sign when they might not be able to make change. Add `boolean exactChangeOnly()`: true when some product, paid with some coins, would leave change the machine can't make.

Done when your tests show it turning on and off as coins are loaded and sales go through, and you can say how many cases you check and why that's few.

<details><summary>Answer</summary>

Change is always less than the last coin, and so less than 100 cents, in steps of 5: at most 19 amounts. Check whether `CoinBox` can make each one from the coins it holds; if any fails, light the sign. That's cautious: the customer's coins join the box before change is made, so a sale can still succeed while the sign is lit. You can narrow it further to the amounts some price and some last coin can produce.

</details>

**4. A table-driven vending machine.** Rewrite the vending machine's states as a transition table, `Map<State, Map<Event, ...>>`, with the guards and actions as functions in the table, and print it as a Mermaid state diagram.

Done when all 43 tests pass and the printed diagram has every arrow of the one above, with the calls each box lists drawn as loops. Then compare: which was easier to extend for cards, and which is easier to read?

**5. Two timed rounds.** Build AlgoMaster's [Design Coffee Vending Machine](https://algomaster.io/learn/low-level-design/design-coffee-vending-machine) and its practice problem [Design a Traffic Light](https://algomaster.io/practice/low-level-design/design-state-traffic-light) in 60 minutes each, from a blank folder, with your own tests.

Done when each is scored with the rubric, with your time and one thing you'd do differently.

## Write-up

Write `notes/ch59.md`: for each build, your time, your rubric scores and your follow-up's `git diff --stat`; which state-machine form you chose and why; and the one rule from the spec you got wrong first.

## At work

Find a component or a backend flow in your product whose state lives in several booleans or nullable fields, such as a form, an upload or an order. Draw its state diagram, count the impossible combinations the current code allows, and propose a discriminated union or an enum in a short review comment or doc. Log the kind of work and the role of who read it in `notes/work-log.md`, in general terms.
