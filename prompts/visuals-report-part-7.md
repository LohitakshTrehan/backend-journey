# Part VII: where a picture would help (Chapters 55 to 60)

Fresh reading review, 2026-12-25. Line numbers are those of `book/part-7-low-level-design/` on that date. "Ref" is `/tmp/claude-0/s/213344947923/scratchpad/refsol/solutions/labs/`. Small programs that ran the reference classes for the numbers below are in `/tmp/claude-0/s/213344947923/scratchpad/find/p7/` (`src/`, `calc.mjs`, `mp.mjs`).

## Table

| # | Passage | Kind | What it shows | Source of truth | Rank | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 55.1 | "High-level policy, such as" (dependency inversion) | Static | The call goes down to storage; the dependency turns to point up | Ch 55 line 196; `ArchitectureTest` | 3 | S |
| 55.2 | "`ExpressOrderProcessor` extends `OrderProcessor`" | Interactive | One edit in the parent, and the subclass's price is never asked for | The lab's legacy classes; Break it 1 | 2 | M |
| 56.1 | "The last row is the opposite trade" | Static | The same grid cut by kind, or by operation | Ch 56 lines 25 to 45; `Channel`, `Result` | 2 | S |
| 56.2 | "The recursion choice is the subtle one" | Interactive | Two listeners, two events: delivered at once, or queued | `EventBusTest`; ref `EventBus` | 3 | M |
| 56.3 | The decorator order table | Interactive | One message through three layers, in each order, and its token | `NotifierTest`; ref decorators, run | 3 | M |
| 57.1 | "`Object.wait()` and `notify()` are the same idea" | Interactive | One condition: the signal wakes the wrong thread, and everyone sleeps | Ch 57 line 54; run with a real `ReentrantLock` | 3 | M |
| 57.2 | The x86 and ARM table | Interactive | The order you wrote, and an order another core may see | Ch 57 lines 170 to 183; `litmus/` | 3 | M |
| 57.3 | "Happens-before is transitive" | Interactive | The chain from the message's write to its read, and what breaks it | JLS 17.4.5; Ch 57 lines 189 to 198 | 2 | S |
| 57.4 | "A **ring buffer** is an array used in a circle" | Interactive | Two counters that only grow, over four slots used again and again | Ch 57 line 235; `SpscRing`, `RingTest` | 3 | M |
| 58.1 | "**The State pattern.**" (the fare gate) | Static | The fare gate as a state diagram, with the five words on it | Ch 58 lines 49 to 121 | 2 | S |
| 58.2 | "LOOK is what most real elevators do" | Interactive | One car's whole trip, floor by step, under three rules | The spec; `ElevatorTest`; ref `Car`, run | 3 | M |
| 58.3 | "Dispatch needs a cost for each car" | Interactive | Three cars, one call, and what each would cost | The spec; `ElevatorTest` line 223; ref cost, run | 2 | M |
| 59.1 | The table of locks | Interactive | Four buyers at once: who waits, for each size of lock | Ch 59 lines 36 to 41 | 2 | M |
| 59.2 | "**Holds that expire.**" | Interactive | A clock steps back, and an expired hold comes back to life | The spec; `BookingTest` line 124; ref, run | 2 | M |
| 59.3 | "The second rule is the **largest remainder method**" | Interactive | Whose share lost the most, and who gets the last cents | Ch 59 line 56; ref `Splits`, run | 2 | S |
| 60.1 | "Rate limiting in one process", after its table | Interactive | A burst, then a steady stream: bucket against log | Ch 60 lines 41 and 42; ref limiters, run | 2 | M |
| 60.2 | "Periodic tasks come in two kinds" | Interactive | One slow run, then fixed rate against fixed delay | `SchedulerTest` lines 200 to 250; ref, run | 2 | M |
| 60.3 | "**One drain per subscriber at a time.**" | Interactive | A message lands between "empty" and "done", and nobody comes | Ch 60 line 80; `BrokerTest` line 220 | 3 | M |
| Map | The part page | Static | Three chapters of parts, then nine builds, and what each leans on | The chapters | 2 | S |

19 in all: 8 of rank 3, 11 of rank 2; 15 interactive, 4 static.

## Existing pictures

All seven match the code, except for two labels named below, and all sit close enough to their words. One problem is shared: every grey arrow is in the faint axis color, where the house style now asks for `--cds-text-secondary`.

| File | Verdict | Fix |
| --- | --- | --- |
| `ch55-design.png` | Right, readable | Darker arrows. The quiet line could add that the data types in `shop.model` are left out, since the title says "every dependency" and `Checkout` uses them (`ArchitectureTest` line 55) |
| `ch56-chain.png` | Right but for one label | `RateLimited`: "one token per message, per user" should be "one token per normal message, per user". Urgent ones take none (chapter line 81; ref `RateLimited.send`). Darker arrows |
| `ch57-ring.png` | Right | Orange is a second accent, and reads as a warning on a correct step. Use blue for one pair and a dark line for the other, keeping the numbers. Arrows 1 and 4 are too faint |
| `ch58-elevator-design.png` | Right, and correctly placed after the timer | Darker arrows |
| `ch58-vending-states.png` | Right against the spec | "tap: card approved (the follow-up)" sits directly under the quiet line and reads as a third title line. Add about 24 px of space above it. Darker arrows |
| `ch59-booking-hold.png` | One label is wrong | HELD says "no one else can hold or book its seats", but the owner can't hold them again either (spec, chapter lines 240 and 241; `BookingTest.aHoldIsAllOrNothing`: "the same user can't hold a seat twice either"). Write "no one can hold its seats again". Also, "the clock reaches expiresAt" is split by its own arrow and touches the Expired box: put it on one side |
| `ch60-queue-worker.png` | Right | It has no quiet line. Add one: "Blue is the queue. A caller returns as soon as its work is in it." Darker arrows |

## Chapter 55

### 55.1 · Which way the dependency points (rank 3, static, S)

- **Where:** "D: depend on abstractions, and own them", after the paragraph that opens "High-level policy, such as \"save, then tell the customer\"" (line 196).
- **Why words struggle:** "from `store` to `checkout`, the opposite of the call" holds two opposite arrows, and draws none. The likely mistake: thinking the call was inverted.
- **Title:** The call still goes down to storage; the dependency now points up
- **Quiet line:** Solid: who calls whom as it runs. Dashed: whose source code names whose.
- **What it shows:** two panels, high-level code above, storage below.
  - Left, "The class is named": `OrderProcessor` over `LegacyDb`. Solid arrow down, `save(...)`; dashed arrow down, "names it". Under it: "The database moves: this class is edited."
  - Right, "The caller owns an interface": package `checkout` holds `Checkout` and `OrderRepository`; package `store` holds "a repository". Solid arrow down, `save(...)`; dashed arrow **up**, in blue, "implements". Under it: "The database moves: `checkout` isn't edited."
- **First state:** all of it; no controls.
- **Facts:** `labs/ch55-solid/src/main/java/shop/legacy/OrderProcessor.java` lines 78 and 93; `shop/checkout/OrderRepository.java`; `ArchitectureTest` lines 53 to 57 and 73 to 75.
- **Beside it:** "Follow the two arrows: on the left both point down; on the right only the dashed one has turned."
- **Leave out:** a third panel with the interface inside `store` (the second half of Check 2's answer, which the lesson hasn't given), and any repository class's name.

### 55.2 · The override the parent never calls (rank 2, interactive, M)

- **Where:** "Composition or inheritance", after the paragraph that opens "`ExpressOrderProcessor` extends `OrderProcessor`" (line 226).
- **Why words struggle:** the bug is a call that no longer happens. The reader will look for it in the subclass.
- **Title:** One edit in the parent, and the subclass's price is never asked for
- **Quiet line:** Shipping for one order, by its price after discounts.
- **What it shows:** the parent, with its one line of code; the subclass, "always $14.99"; an arrow "calls", dashed and marked "not called" when the line skips it. A small panel on the right, "Composition": `Checkout` asks the express policy it holds, $14.99, with no parent between.
  - Buttons: **Before the edit**, **After the edit**. Slider: **Price after discounts**, $40 to $60.
  - Result: "Standard: free. Express: free, and it should be $14.99."
- **First state:** after the edit, at $60 (the test's order).
- **Facts:** `OrderProcessor.java` lines 75 and 98 to 100 (free from $50, else $5.99); `ExpressOrderProcessor.java`; the edit, chapter line 430; `CharacterizationTest.expressAlwaysPays`. Function `ship(edited, express, cents)`; edge: 4,999 and 5,000. Below $50 the edit changes nothing, and the sentence says so.
- **Beside it:** "Compare **Before the edit** and **After the edit** at $60. Standard orders don't change, which is why the edit looked harmless."
- **Leave out:** the learner's policy classes.

## Chapter 56

### 56.1 · Cut by kind, or cut by operation (rank 2, static, S)

- **Where:** "Strategy: one interface, many ways", after the paragraph that opens "The last row is the opposite trade." (line 45).
- **Why words struggle:** a trade and its mirror image, in one sentence of abstract nouns. The reader nods, and a page later can't say which is which.
- **Title:** Strategy cuts the code by kind; a sealed switch cuts it by operation
- **Quiet line:** Each cell is one case to write. A blue outline is one piece of code.
- **What it shows:** the same grid twice: rows email, sms, push; columns "send", "name"; plus a dashed extra row, "a new kind", and a dashed extra column, "a new operation".
  - Left, "Strategy objects": an outline around each row. "A new kind: one new class. A new operation: edit all three."
  - Right, "A sealed type and `switch`": an outline around each column. "A new operation: one new `switch`. A new kind: edit both, and the compiler names them."
- **First state:** all of it; no controls.
- **Facts:** `Channel` has two methods, `send` (from `Sender`) and `name` (chapter lines 28 to 33); the trade, lines 41, 43 and 45. A new strategy also needs the line that picks it (line 41): say so in the caption.
- **Beside it:** "Both sides hold the same six cases. Look at what one dashed row, and one dashed column, costs each."
- **Leave out:** a webhook as the new kind: it's Step 5's follow-up.

### 56.2 · The second listener hears b before a (rank 3, interactive, M)

- **Where:** "Observer: who hears an event", after the paragraph that opens "The recursion choice is the subtle one." (line 75).
- **Why words struggle:** a call inside a call inside a loop, in one sentence. Many will decide both ways end the same, since everyone hears both events.
- **Title:** Delivered at once, b reaches the second listener before a does
- **Quiet line:** The first listener publishes b while it is being told about a.
- **What it shows:** the bus with its queue, and two listeners, each with a list of what it heard, in order. Buttons: **Deliver at once**, **Queue it**; **Back**, **Next**.
  - At once: publish a; one hears a and publishes b; one hears b; two hears b; two hears a. Two's list is b, a, in red: "wrong order".
  - Queued: publish a; one hears a, and b waits; two hears a; one hears b; two hears b.
  - Result: "Listener two heard: b, a."
- **First state:** **Deliver at once**, last step.
- **Facts:** `EventBusTest` line 45; Break it 1's output, chapter line 287. Check against ref `EventBus.publish`: run with two listeners, it gave `one:a, two:a, one:b, two:b`.
- **Beside it:** "Compare **Deliver at once** with **Queue it**, and watch only the second listener's list."
- **Leave out:** the flag, loop and `finally` of Step 2's hints.

### 56.3 · One message, three layers, one right order (rank 3, interactive, M)

- **Where:** "Decorator: one behavior per wrapper", after the table that starts "Order, outermost first", before "The last row is the order the builder uses." (line 91).
- **Why words struggle:** each row is a nested call chain to run in the head, with a token to count. "Retry, then rate limit" reads as a time order, and it's a nesting.
- **Title:** The same three layers, and only one order is right
- **Quiet line:** The message enters at the left; each layer calls the next. The bucket holds one token a day.
- **What it shows:** three boxes and a channel in a row, the message's path, the token as a dot. One set of buttons picks the order (rows below), another the case (columns).

  | Order | **Sent at 23:00**, again at 08:00 | **The first try fails** |
  | --- | --- | --- |
  | **Quiet, rate, retry** | Held, token kept; then sent | 2 tries, 1 token, sent |
  | **Rate, quiet, retry** | Token spent, held; then **dropped** | 2 tries, 1 token, sent |
  | **Quiet, retry, rate** | Held, token kept; then sent | Try 1 takes the token; try 2 **dropped** |

- **First state:** **Rate, quiet, retry** with **Sent at 23:00**, the drop in red.
- **Facts:** `NotifierTest` lines 67 and 78 (one a day; quiet 22:00 to 07:00). All six cells were run with the reference's decorators (`p7/src/notifications/Try.java`).
- **Beside it:** "Pick an order, then a case. Each wrong order looks fine in one of the two."
- **Leave out:** the decorators' code. The existing picture stays: it shows the whole system.

## Chapter 57

### 57.1 · The signal that woke the wrong thread (rank 3, interactive, M)

- **Where:** "Waiting for a condition", after the paragraph that opens "`Object.wait()` and `notify()` are the same idea" (line 54).
- **Why words struggle:** four threads, one lock and a sleeping set, in one sentence. The text doesn't say how a producer and a consumer can both be asleep.
- **Title:** With one condition, a signal can wake the wrong thread, and then it's gone
- **Quiet line:** A queue with room for one item. P1 and P2 put; C1 and C2 take.
- **What it shows:** the slot, and who is asleep on what. Buttons: **One condition**, **Two conditions**; **Back**, **Next**.
  1. The slot is full; P1 and P2 sleep.
  2. C1 takes the item and signals: P1 wakes.
  3. C2, already waiting for the lock, gets it first: empty, so it sleeps.
  4. P1 puts an item and signals. One: P2 wakes, as it slept longest. Two: `notEmpty` wakes C2.
  5. One: the slot is full, so P2 sleeps again. Two: C2 takes it and wakes P2.
  6. One: P2 and C2 sleep beside a waiting item, and nobody is left to signal. Two: P2 puts its item.
- **First state:** **One condition**, step 6, in red: "stuck".
- **Facts:** run on a real `ReentrantLock` in this order, both ways (`p7/src/x/Lost.java`). `ConditionObject.signal` moves the longest-waiting thread (its Javadoc). `QueueFrayTest.twoProducersTwoConsumers` is this case.
- **Beside it:** "Step through **One condition**, then **Two conditions**. The wrong turn is step 4."
- **Leave out:** `while` against `if` (Check 1), and `BoundedQueue`'s code.

### 57.2 · The order you wrote, and the order another core sees (rank 3, interactive, M)

- **Where:** "x86 and ARM", after the paragraph that opens "These are for different memory locations" (line 183).
- **Why words struggle:** the table names four pairs and shows no outcome. The likely mistake: thinking only the writer needs a fix.
- **Title:** The other core may see the flag before the message
- **Quiet line:** Left: the order in the code. Right: an order memory may show.
- **What it shows:** left, writer (1 write message = 42, 2 write flag = 1) and reader (3 read flag, 4 read message). Right, the four actions in the order they take effect. Buttons: **x86**, **ARM**. Switches: **The writer asks for order**, **The reader asks for order**.
  - ARM, neither, or the reader alone: 2, 3, 4, 1. ARM, the writer alone: 4, 1, 2, 3. Both give flag 1, message 0.
  - ARM with both, or x86: 1, 2, 3, 4.
  - Result: "Flag seen, message missing: **possible** / **never**."
- **First state:** ARM, neither, in red.
- **Facts:** chapter lines 174 to 183 and 333; `litmus/README.md` (`MP+plain` Sometimes; `MP+rel+acq` and `MP+x86` Never). `p7/mp.mjs` enumerates the outcomes. The two one-sided states have no litmus file, and herd7 isn't installed here: run them before publishing.
- **Beside it:** "On **ARM**, turn the switches on one at a time." After line 213, add: "In the picture above, the writer asks with a release store, the reader with an acquire load."
- **Leave out:** how often it happens. Say "the processor alone": the JIT may reorder plain accesses on x86 too (line 160).

### 57.3 · What one volatile flag carries (rank 2, interactive, S)

- **Where:** "Happens-before", after the paragraph that opens "Happens-before is transitive" (line 196).
- **Why words struggle:** "Program order, then the volatile write and read, then program order again" is a path through a graph. The likely mistake: believing the message must be volatile too.
- **Title:** One volatile flag also carries the message written before it
- **Quiet line:** An arrow means the first action happens-before the second.
- **What it shows:** two columns. Producer: write message = 42; write flag = true. Consumer: read flag, sees true; read message. Down arrows, "program order"; a cross arrow between the flag's write and read, "volatile"; a long blue dashed arrow from the message's write to its read, "so: 42, always".
  - Buttons: **The flag is volatile**, **The flag is plain**. Plain removes the last two arrows and marks both variables "data race": 42 or 0.
- **First state:** volatile, all four arrows.
- **Facts:** chapter lines 189 to 198; JLS 17.4.4 and 17.4.5. The cross arrow exists because this read saw the write: keep "sees true" in the box, and don't suggest that the read waits.
- **Beside it:** "Switch to **The flag is plain**: two arrows go, and the message has no guarantee left."
- **Leave out:** locks, `join` and vector clocks. If only one of 57.2 and 57.3 is built, build 57.2.

### 57.4 · Counters that grow, slots that repeat (rank 3, interactive, M)

- **Where:** "A ring buffer for one producer and one consumer", after the paragraph that opens "A **ring buffer** is an array used in a circle" (line 235), before the existing picture.
- **Why words struggle:** seven facts in six sentences, and most people expect the indexes to wrap. The likely mistake: not seeing how "empty" and "full" differ when both counters point at one slot.
- **Title:** The counters only grow; the slots are used again and again
- **Quiet line:** Four slots. tail counts the messages added, head the messages taken.
- **What it shows:** slots 0 to 3, each with its message or "free", two pointers under them, and both counters as numbers. Buttons: **Offer**, **Poll**, **Start again**.
  - Result: "tail 9 − head 6 = 3 waiting. The next goes in slot 9 & 3 = 1."
  - Offer with 4 waiting: "Full: offer returns false." Poll with none: "Empty: poll returns null."
- **First state:** head 6, tail 9: slots 2, 3 and 0 hold messages 6, 7 and 8, and slot 1 is free. Both pointers have wrapped; the numbers haven't.
- **Facts:** chapter line 235; capacity 4 is `RingTest`'s (line 34). Check `offer`, `poll` and `n & 3` against ref `SpscRing.inMemory` on 1,000 random calls.
- **Beside it:** "Press **Offer** until it refuses, then **Poll** until it's empty. Both times the pointers meet, and only the counters tell the two apart."
- **Leave out:** acquire and release (the existing picture has them), and the code.

## Chapter 58

### 58.1 · The five words, on one small machine (rank 2, static, S)

- **Where:** "Four ways to write one in Java", after the fare gate's code block (`Fare`, `Waiting`, `Paid`), before "**A transition table.**" (line 123).
- **Why words struggle:** the chapter calls the state diagram the most useful three minutes of the round (line 57), and shows none until after the timer. The code is also the reader's first sealed interface with records.
- **Title:** A fare gate: two states, two events, five arrows
- **Quiet line:** On each arrow: the event, a guard in brackets, then the action.
- **What it shows:** two boxes, **Waiting** ("holds: paid, price") and **Paid** ("holds: price").
  - Waiting to Waiting: coin [still short of the price] / add it to paid.
  - Waiting to Paid, in blue: coin [reaches the price].
  - Waiting to Waiting: push / still locked.
  - Paid to Waiting: push / lets one through; paid is 0 again.
  - Paid to Paid: coin / the coin is returned.
  - Five callouts: State, Event, Guard and Transition at the blue arrow; Action at Paid's push.
- **First state:** all of it; no controls.
- **Facts:** chapter lines 97 to 121, where each arrow is one branch of a method, and the vocabulary, lines 49 to 55. "Lets one through" is line 61's.
- **Beside it:** "Read the blue arrow aloud: in Waiting, on a coin, if it reaches the price, go to Paid."
- **Leave out:** any vending machine state or arrow: Step 3 asks the learner to draw those.

### 58.2 · LOOK, one trip at a glance (rank 3, interactive, M)

- **Where:** "Scheduling an elevator: LOOK", after the paragraph that opens "LOOK is what most real elevators do" (line 167).
- **Why words struggle:** the table's 0 → 2 → 5 → 8 shows car buttons only. The next sentences add calls with a direction, where the spec gets hard.
- **Title:** LOOK passes the DOWN call going up, and serves it coming back
- **Quiet line:** One car, from floor 0. The line is where it is; a dot is a step with its doors open.
- **What it shows:** a chart, floors 0 to 9 against steps, the path in blue. Floors 5, 2 and 8 are pressed in the car. One set of buttons for the rule; a switch, **DOWN pressed on floor 4**, marks that floor.

  | Rule | Without the call | With it |
  | --- | --- | --- |
  | **First come, first served** | 14 floors | 18, floor 4 last |
  | **SCAN** | 9, to the top | 14 |
  | **LOOK** | 8 | 12: opens at 2, 5, 8, then 4 |

  Result: "LOOK: 12 floors, 4 stops."
- **First state:** LOOK, with the call.
- **Facts:** 14 and 8 are the table's (lines 163, 165). Ref `Car`, run in a 10-floor building, gave 8 and 12 floors, and openings at steps 3, 8, 13 and 19. A stop takes two steps, open and close (lines 251 to 255). The other two rules aren't in the lab: `p7/calc.mjs` has them, but its SCAN must be made to go on to floor 9 when no call is left.
- **Beside it:** "Compare the rules, then switch the DOWN call on and off. Find where the car passes floor 4 with its doors closed."
- **Leave out:** `decide()`, and any class name.

### 58.3 · What each car would cost (rank 2, interactive, M)

- **Where:** the same section, after the paragraph that opens "Dispatch needs a cost for each car" (line 169).
- **Why words struggle:** three rules in two sentences, then "to the end of its sweep and back". The likely mistake: giving the call to the nearest car.
- **Title:** A car going the wrong way pays for the rest of its sweep
- **Quiet line:** Three cars and one call. The cost is in floors; the lowest wins.
- **What it shows:** three shafts, floors 0 to 9: car 0 at 3 heading UP, last stop 9; car 1 at 6 heading DOWN, last stop 0; car 2 idle at 1. Each car's route to the call, with its cost; the winner in blue.
  - Slider: **The call's floor**. Buttons: **UP**, **DOWN** (no UP at 9, no DOWN at 0).
  - Result: "UP at 7: 4, 13 and 6. Car 0 takes it."
- **First state:** UP at 7. Car 1 is one floor away and costs 13: 6 down, 7 back up.
- **Facts:** cars 0 and 1, with 4 and "6 + 7", are `ElevatorTest`'s (lines 223 to 233). Function `cost(p, direction, farthest, floor, call)` from the spec, lines 267 to 271, checked against ref `LowestCost.cost` for all 18 calls (`p7/src/elevator/Try2.java`). A tie goes to the lowest number.
- **Beside it:** "Move **the call's floor**, then switch **UP** and **DOWN**: at floor 5, the button alone changes which car wins."
- **Leave out:** the reference's class names, and a car out of service (the follow-up).

## Chapter 59

### 59.1 · How big is the lock? (rank 2, interactive, M)

- **Where:** "Concurrency in one process", after the table of locks, before "The lab's reference takes one lock per show" (line 43).
- **Why words struggle:** each row says who waits in different words, and one hides a deadlock in its last cell. Side by side, it's one trade-off.
- **Title:** The smaller the lock, the fewer buyers wait, and the more can go wrong
- **Quiet line:** Four buyers call hold at the same moment. Blue runs, grey waits.
- **What it shows:** Alice (matinee A1, A2), Bob (matinee A2, A1), Carol (matinee C5), Dan (evening A1), and the locks they take. Buttons:
  - **One lock**: Alice runs; three wait.
  - **One per show**: Alice and Dan run; two wait.
  - **One per seat, as asked**: Alice has A1 and wants A2; Bob has A2 and wants A1: stuck, in red, "deadlock". Carol and Dan run.
  - **One per seat, sorted**: Alice, Carol and Dan run; Bob waits for A1.
  - Result: "2 run, 2 wait."
- **First state:** **One per show**.
- **Facts:** chapter lines 38 to 40. Four fixed states, no timing. The deadlock needs both to take their first seat before the other's second: write "if both take their first seat at once".
- **Beside it:** "Only Alice and Bob want the same seats. Try each lock, and count who else has to wait."
- **Leave out:** which lock to ship (the text says, and Hard problem 3 measures it), and the fourth row's `compute`. Check 2's answer is already in the table.

### 59.2 · A hold that must stay expired (rank 2, interactive, M)

- **Where:** the same section, after the paragraph that opens "**Holds that expire.**" (line 45).
- **Why words struggle:** 200 lines later the spec adds "a clock that steps back counts as no time" (lines 244 to 246), and nothing says what breaks without it.
- **Title:** If the clock steps back, an expired hold can come back to life
- **Quiet line:** One seat, A1. Each bar is the time a hold covers.
- **What it shows:** an axis from 18:00 to 18:20, Alice's bar (to 18:10), Bob's (18:10 to 18:20), a marker for "now". Buttons: **Trust the clock**, **Never go back**; **Back**, **Next**.
  1. 18:00: Alice holds A1.
  2. 18:10: her time is up. A1 is free, though nothing ran.
  3. 18:10: Bob holds A1.
  4. The machine's clock is corrected to 18:05.
  5. Alice confirms. Trusting it: booked, while Bob's hold is still good. **Two owners.** Never going back, it's still 18:10: refused, expired.
- **First state:** **Trust the clock**, step 5, in red.
- **Facts:** `BookingTest.aHoldExpiresByTheClock` (line 124: a 10-minute hold, 5 minutes back). The reference refused Alice and booked Bob (`p7/src/booking/Try.java`).
- **Beside it:** "Step 3's spec asks for one more rule. Step through **Trust the clock**, then **Never go back**."
- **Leave out:** how the latest time is kept or shared (Hint 3).

### 59.3 · Who gets the last cents (rank 2, interactive, S)

- **Where:** "Money that adds up", after the paragraph that opens "The second rule is the **largest remainder method**" (line 58).
- **Why words struggle:** the whole method sits in one table cell with about a dozen numbers.
- **Title:** The cents left over go to the shares that lost the most
- **Quiet line:** Each share is rounded down. The bar is the part of a cent it lost.
- **What it shows:** three rows, 70%, 20% and 10%, each with its exact share (699.3), the share rounded down (699), a bar for the loss (0.3), "+1" in blue where a cent goes, and the final share. Slider: **The total**, 990 to 1,000 cents.
  - Result: "699 + 200 + 100 = 999."
- **First state:** 999: losses 0.3, 0.8 and 0.9; the two cents left go to 20% and 10%.
- **Facts:** chapter line 56; `SplitwiseTest` lines 87 and 88. Every total in range equals ref `Splits.percent` (`p7/calc.mjs`, `p7/src/splitwise/Try.java`). Edges: 990 and 1,000 lose nothing; 995 is a tie, which goes to the first listed. Use whole numbers (`total * percent % 100`).
- **Beside it:** "Move **the total**. At 995 two shares lose the same, and the first listed gets the cent."
- **Leave out:** rounding each share on its own, and 10 cents at 33%, 33% and 34%: both are Check 4's.

## Chapter 60

### 60.1 · A bucket and a log, given the same requests (rank 2, interactive, M)

- **Where:** "Rate limiting in one process", after the paragraph that opens "The lab builds the token bucket and the sliding log" (line 44).
- **Why words struggle:** "bursts up to the capacity, then the refill rate" sounds like the log's limit. Few will add the two halves and see nearly twice as many in one second.
- **Title:** Both say 10 a second; right after a burst, only the log keeps to it
- **Quiet line:** Each dot is a request. Blue went; a hollow ring was refused.
- **What it shows:** two rows over 2 seconds, "Token bucket: 10, refilling 10 a second" and "Sliding log: 10 in any second". Both get a burst at 0, then one request every 100 ms. The first second is shaded. Slider: **The burst**, 0 to 10.
  - Result: "In the first second: bucket 19, log 10."
- **First state:** a burst of 10. The log refuses 0.1 to 0.9 s, and lets requests through again from 1.0 s, when the burst has left the window.
- **Facts:** ref `RateLimiters` gave 19 and 10 (0 included, 1.0 s not), and 30 and 21 in all (`p7/src/ratelimit/Try.java`). `Try2.java` beside it has every burst: the bucket lets 9 more than the burst through, the log never more than 10. Keep tokens in whole billionths; a request counts until t + window, not at it (line 157).
- **Beside it:** "Move **the burst** from 0 to 10, and count what the bucket lets through in the shaded second."
- **Leave out:** bursts at 0.99 s and 1.01 s (Check 2). If Part IV builds a bucket picture for Chapter 27, drop this or match it.

### 60.2 · One slow run, two schedules (rank 2, interactive, M)

- **Where:** "Time inside a scheduler", after the table that starts "Kind, Next run due" (line 72), before "Pub-sub in one process".
- **Why words struggle:** "back to back, until the schedule catches up" describes a shape. The likely mistakes: that missed runs are skipped, or overlap.
- **Title:** After a slow run, fixed rate catches up and fixed delay just moves on
- **Quiet line:** Each bar is a run. A tick marks when a fixed-rate run is due.
- **What it shows:** two rows, 0 to 800 ms. Period and delay are 100 ms; every run after the first takes 10 ms. Slider: **The first run**, 10 to 350 ms.
  - At 350, fixed rate starts at 0, 350, 360, 370, 400, 500, 600 and 700; fixed delay at 0, 450, 560, 670 and 780.
  - Result: "By 800 ms: fixed rate 8 runs, fixed delay 5."
- **First state:** 350 ms.
- **Facts:** 350, 10 and 100 ms are `SchedulerTest`'s (line 215). Rate: `max(k × 100, end of run k − 1)`; delay: 100 after the previous end. The reference, on real time, started within 3 ms of these (`p7/src/scheduler/Try.java`).
- **Beside it:** "Move **the first run**. Fixed delay is your `setTimeout` that sets the next one when it ends."
- **Leave out:** the poll and the metric of Check 5.

### 60.3 · The message nobody comes for (rank 3, interactive, M)

- **Where:** "Pub-sub in one process", after the list item that opens "**One drain per subscriber at a time.**" (line 80).
- **Why words struggle:** another thread acts in a gap between two steps of the first. In Node that gap can't exist, so "looks once more" seems redundant.
- **Title:** A message can land after the last look and before the flag is cleared
- **Quiet line:** The flag says a drain is queued or running. A publisher starts one only if it's clear.
- **What it shows:** the drain and a publisher, with the mailbox and the flag between them. Buttons: **It just stops**, **It looks once more**; **Back**, **Next**.
  1. The drain delivers m1. The flag is set.
  2. It looks in the mailbox: empty.
  3. The publisher adds m2. The flag is set, so it starts nothing.
  4. The drain clears the flag.
  5. Just stops: m2 waits until someone publishes again. Looks once more: m2 is there, so it sets the flag and starts a drain.
  6. (Looks once more) m2 is delivered.
- **First state:** **It just stops**, step 5, m2 in red: "nobody is coming".
- **Facts:** chapter line 80; `BrokerTest` line 220, whose failure message tells this story; ref `Subscriber.run`.
- **Beside it:** "Step through **It just stops**: by step 3 both threads have followed the rule, and m2 is already stranded."
- **Leave out:** class names and code. The mailbox, the flag and the second look are all in the lesson's text, so the picture adds no design.

## Part page

### Map · Parts, then builds (rank 2, static, S)

- **Where:** `README.md`, after the paragraph that opens "The labs are standalone Maven projects" (line 16).
- **Why:** the part has two halves of different kinds, and nine builds the page counts but never lists. The reader can't see which need threads, or why Chapter 57 comes before a parking lot.
- **Title:** Three chapters of parts, then nine builds against a timer
- **Quiet line:** Blue builds are used by many threads at once, so they need Chapter 57.
- **What it shows:** on the left, a column of three: 55 "one class per rule", 56 "patterns", 57 "threads and memory". On the right, three rows of builds:
  - 58: elevator, vending machine.
  - 59: parking lot, **movie booking** ("Chapter 33, in one process"), Splitwise ("Chapter 34's cents").
  - 60: **rate limiter** ("Chapter 27, in one process"), **logger**, **pub-sub** ("Chapters 26 and 32, in one process"), **scheduler**; then "a mock interview" in grey.
  - One arrow from the left column to the right.
- **Facts:** Chapter 58 lines 181 and 226 (no threads); 59 lines 9, 69 and 111; 60 lines 9, 11, 35 and 76; the nine, README line 5. Five builds are blue.
- **Beside it:** "Each name on the right is one spec and 90 minutes."
- **Leave out:** which pattern each build uses: choosing it is the exercise. No follow-ups, and nothing about the mock's problems.

## Rank 1

Passages tested, and why each needs no picture, or only a small one:

- 55, "Count the reasons it might change" (line 136): the existing design picture answers it.
- 55, an edge case random orders miss (line 164): a number line around $25 would do; the text is clear.
- 56, 24 classes against six (line 83): a 3 by 8 grid; the arithmetic is enough.
- 56, quiet hours on the night the clocks change (Hint 3, line 257): a strip of the missing hour, 02:00 to 03:00; it's inside a hint, and Break it 4 prints both times.
- 57, `count++` (line 25): Chapter 21 already teaches the lost update.
- 57, the deadlock and the lock order (lines 102 to 118): the code and two sentences carry it, and Chapter 21 (line 75) teaches both the cycle and the cure. 59.1 draws it.
- 57, pinned carriers (lines 143 to 150): four rows of 50 ms bars against 200 at once would show 2.52 s against 0.05 s. The fifth candidate of the chapter, left out by the limit of four; build it before 57.3 if the owner prefers.
- 57, two processes and one mapped file (line 221): two address spaces, one page; the ring picture has the box.
- 58, three booleans, eight combinations (line 45): the reader knows this one from React.
- 58, making change (line 173): one clear example of 30 cents, and Check 4 repeats it.
- 59, check-then-act (lines 28 to 34): the commented code does it, and Chapter 10's `ch10-one-insert.png` drew the same race.
- 60, a sleeping worker and a new earliest task (line 61): the 30 seconds and 100 ms in the text are enough.
- 60, cancel's flag, before or inside the lock (line 82): Break it 3 shows it.

## Text errors, confirmed

1. **Chapter 60, line 21**, the scheduler's "How it stops": "`shutdown` lets due tasks finish". It lets every one-shot task already scheduled run, those not due yet included, and cancels periodic ones. Evidence: the spec, lines 494 to 497; `SchedulerTest.shutdownLetsOneShotTasksRunAndCancelsPeriodicOnes` (line 352), where a task due at 300 ms still runs after `shutdown`; ref `Scheduler.shutdown`, which removes only jobs with a period. The chapter's own picture says it right. Fix: "`shutdown` lets one-shot tasks already scheduled run; `shutdownNow` cancels them".

Two labels in existing pictures are also wrong: see `ch56-chain.png` and `ch59-booking-hold.png` above.
