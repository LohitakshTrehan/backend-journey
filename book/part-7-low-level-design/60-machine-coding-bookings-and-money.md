# 60 · Machine coding: bookings and money

Three classic rounds, each with a trap an interviewer waits for: a parking lot whose rules belong in policies, a movie booking where two buyers must never get one seat, and a shared-expenses app where no cent may appear or vanish. Over two weeks you'll build all three in 90 minutes each, then absorb each twist.

## Two weeks, three rounds

This chapter takes weeks 82 and 83, 12 to 16 hours. A fair split: in week 82, the lesson, the parking lot and the movie booking; in week 83, Splitwise, the reading and a Hard problem or two. Each round works as Chapter 59's did: a spec in a facade's Javadoc, a 90-minute timer, a sealed follow-up for 30 minutes, then the rubric.

Two of the three echo earlier chapters. Chapter 33 sold seats to a thousand concurrent buyers through Postgres, with row locks and holds that expire; here the same problem lives in one Java process, with threads instead of connections, and the lock is yours to write. Chapter 34 kept money in whole cents in a ledger; here the cents have to be split three ways without losing one.

## Policies: where the rules go

A parking lot looks like a data-structure problem: levels, spots, vehicles. Its interview is really about where the rules go. Which spot does a car get? What does an hour cost? Which spots may a truck use? Each rule changes on its own schedule, so each belongs behind its own interface. The names below are the reference's; the starter has none, so yours are your own:

| Rule | Interface | The lab's first version | A change that swaps or wraps it |
| --- | --- | --- | --- |
| Which free spot a vehicle gets | `SpotFinder` | Smallest kind of spot that fits, then the lowest level and spot | A valet lot packs cars tightly |
| What a stay costs | `FeePolicy` | Free for 15 minutes, then started hours, capped per day | A weekend surcharge adds to the fee |

Chapter 57 named both moves. A **strategy** replaces a rule: a new `SpotFinder` for a valet lot that packs cars tightly. A **decorator** adds to one without touching it: a `WeekendFee` could wrap the hourly fee and add a surcharge on top. The facade, `ParkingLot`, then does bookkeeping only: which spots are taken, which tickets are open.

The fee rule is a small exercise in careful arithmetic. Compute with whole units (nanoseconds of stay, cents of fee), never `double`. Round each started hour up with integer arithmetic, `(stay + hour - 1) / hour`. Decide what a clock that steps back means (here: no time at all), because one will.

## Concurrency in one process

Chapter 33's buyers raced through a database, and the database's locks kept them honest. Put the seats in a `HashMap` inside one Java process, and there is no database to help. Two threads run this at once:

```java
if (seatIsFree(seat)) {       // both threads see "free"
    claims.put(seat, myHold); // both write: one hold silently replaces the other
}
```

That's **check-then-act**: the check and the act must happen as one step, or another thread can act in between. It's the same bug as Chapter 33's oversell, and the same as a React effect that reads state, awaits, then writes it back. The fix is a lock around both. How big a lock is the design question:

| Lock | How | Pros | Cons |
| --- | --- | --- | --- |
| One for everything | `synchronized` on every method of the facade | Simple, obviously correct | Every buyer of every show waits in one line |
| One per show | A `ReentrantLock` in each show; a hold takes its show's lock | Buyers of different shows never wait for each other | Buyers of one popular show still queue |
| One per seat | A lock per seat, all taken before a multi-seat hold | Only buyers of the same seats wait | Two buyers taking A1, A2 and A2, A1 deadlock, unless every buyer takes them in one order (Chapter 58's lock ordering) |
| No lock of your own | A `ConcurrentHashMap` of seats, each claimed with `compute`, which can also replace an expired hold | No lock to write or order; `compute` briefly locks only the seat's bin | Fine for one seat; a hold of several seats needs all or none, and undoing half a hold races too |

In this picture only Alice and Bob want the same seats. A buyer has a lock only while one call checks and claims the seats, for microseconds, not for the minutes a hold lasts. Try each lock, from **One lock** to **One per seat, sorted**, and count who else has to wait. **One per seat, as asked** takes the locks in the order the buyer named the seats.

![Smaller locks make fewer buyers wait, but taking several can deadlock](../images/ch60-lock-sizes.png)

*[Click here to play with this interaction](../assets/ch60-lock-sizes/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#2ee6ef4e-4bca).*

The lab's reference takes one lock per show: an interviewer asking "now make it scale" gets a clear answer, and a multi-seat hold stays all or nothing without lock ordering. The other rows are fine answers too, each with its cost named.

**Holds that expire.** Chapter 33 ran a sweeper that freed expired holds. In one process, a lazy rule is simpler: a hold stores when it expires, and every check compares that with the clock. No thread, no schedule, and nothing to stop at shutdown. Holds live in memory only; surviving a restart was Chapter 33's job, with Postgres.

A machine's clock can also be set back, when its time is corrected, and Step 3's spec has a rule for that. Compare **Trust the clock** with **Never go back**, one step at a time with **Back** and **Next**. The two differ only once the clock is set back. To confirm a hold is to turn it into a booking.

![If the clock steps back, an expired hold can come back to life](../images/ch60-clock-steps-back.png)

*[Click here to play with this interaction](../assets/ch60-clock-steps-back/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#2ee6ef4e-4bca).*

**Testing it.** A test that starts 32 threads and checks that no seat was sold twice catches most locking bugs, most of the time. It can't catch a bug that only shows on another machine's memory model, or a read that happened to see the right value. So the booking tests add Chapter 58's race check: your classes are rewritten as they load so that a vector-clock tracker sees every field access, every array element, every call on a `java.util` collection or on one of its views, and every lock. A collection, array or field that one thread writes and another reads or writes, with nothing ordering them, fails the test every run, whatever this machine happened to show. The test names the field and the two methods.

## Money that adds up

Splitwise is a ledger, as Chapter 34's was, with one new problem: dividing. $10 among three people is $3.33 and a third. Cents can't be split, so a cent has to go somewhere, and the rule for where must be fixed in advance and the same on every machine:

| Split | The rule | Example |
| --- | --- | --- |
| Equally | Each gets the total divided by the number of people, rounded down; the leftover cents go one each to the first listed | 1,000 cents among three: 334, 333, 333 |
| By percent | Each gets its exact share rounded down; the cents left go one each to the shares that lost the most in rounding | 999 cents at 70%, 20% and 10%: 699.3, 199.8 and 99.9 round down to 699, 199 and 99, and the 2 cents left go to the two that lost the most, 0.9 and 0.8, not to the first listed: 699, 200, 100 |

The second rule is the **largest remainder method**, used to give seats to parties in proportional elections. Both rules make the shares add up to the total exactly, and both are deterministic: the same expense gives the same shares everywhere.

Move **The total**. At 995 two shares lose the same amount, and the first listed gets the cent.

![The cents left over go to the shares that lost the most](../images/ch60-last-cents.png)

*[Click here to play with this interaction](../assets/ch60-last-cents/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#2ee6ef4e-4bca).*

**Balances and debts.** A user's balance is what they're owed minus what they owe; every balance adds up to zero, which makes a good test. Debts are kept per pair and netted: if Ana owes Ben 500 and Ben owes Ana 150, Ana owes Ben 350, and that's the only line between them.

**Big numbers.** A `long` holds about 9.2 quintillion cents, but a test can still push a balance past it, and Java's `+` wraps around without a word. `Math.addExact` and `Math.subtractExact` throw `ArithmeticException` instead. Compute every new balance first, and turn that exception into the spec's `IllegalArgumentException` before anything changes.

## What the lab builds

Three builds, each with its follow-up:

- **The parking lot.** Levels of motorcycle, compact and large spots, vehicles that fit by size, tickets, and fees by the hour with a daily cap, on a clock the tests move. **The follow-up** is sealed in `followup/`.
- **Movie booking.** Shows with rows of seats, holds that are all or nothing and expire, confirmations safe to repeat, and any number of threads at once. **The follow-up** is sealed in `followup/`.
- **Splitwise.** Expenses split equally, exactly or by percent, in cents; balances; debts netted per pair; payments. **The follow-up** is sealed in `followup/`.

## Read alongside

**Core, these two weeks:**

- **AlgoMaster** Low Level Design: [Design Parking Lot](https://algomaster.io/learn/low-level-design/design-parking-lot), [Design Movie Ticket Booking System](https://algomaster.io/learn/low-level-design/design-movie-booking-system) and [Design Splitwise](https://algomaster.io/learn/low-level-design/design-splitwise), each after its build. Concurrency Interview: [Design Ticket Booking System](https://algomaster.io/learn/concurrency-interview/design-ticket-booking-system).
- **Jordan has no life** (YouTube): [Design A Parking Garage](https://www.youtube.com/watch?v=-TSwjzJB74k), from the Low Level Design playlist, after your parking build.
- **Free:** Refactoring.Guru's [Strategy](https://refactoring.guru/design-patterns/strategy) and [Decorator](https://refactoring.guru/design-patterns/decorator).

**Go deeper:**

- **AlgoMaster:** [Strategy Design Pattern](https://algomaster.io/learn/low-level-design/strategy) and [Decorator Design Pattern](https://algomaster.io/learn/low-level-design/decorator) in Low Level Design, and [Optimal Account Balancing](https://algomaster.io/learn/dsa/optimal-account-balancing) (LeetCode 465), the fewest-payments problem with a search that's exact for small groups.
- **Jordan has no life:** [Design A Limit Order Book](https://www.youtube.com/watch?v=nmYx6tQxtSs), from the same playlist: another round about money and order, beside Chapter 34.
- **Free:** Tom Verhoeff, [Settling Multiple Debts Efficiently](https://wstomv.win.tue.nl/publications/settling-debts.pdf), on greedy settling, its n - 1 bound, and why the fewest transfers is NP-hard. Splitwise's own [Debts Made Simple](https://blog.splitwise.com/2012/09/14/debts-made-simple/), on the feature in the product. Wikipedia's [Largest remainder method](https://en.wikipedia.org/wiki/Largest_remainder_method) and [Subset sum problem](https://en.wikipedia.org/wiki/Subset_sum_problem). Java's [InstantSource](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/InstantSource.html), the injectable clock, and [ReentrantLock](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html).

## Lab

This lab stands alone. From the repo root:

```bash
cd labs/ch60-bookings
mvn test
```

All 31 tests fail: 10 for the parking lot, 13 for movie booking (4 of them race checks) and 8 for Splitwise. Each build is one package, `parking`, `booking` and `splitwise`, with its facade, a few given types and its tests. The follow-ups wait in `followup/` with a sealed spec each, and `rubric.md` holds the rubric, as in Chapter 59. The starter's messages number the work in steps: Step 1 is the parking lot and Step 2 its follow-up, Steps 3 and 4 movie booking, Steps 5 and 6 Splitwise. Work on a branch, and commit before each follow-up:

```bash
git switch -c ch60
```

### Step 1: the parking lot (90 minutes)

Start the timer. The spec, the facade you start from:

```java
package parking;

import java.time.InstantSource;

/**
 * A parking lot with levels of spots, tickets and fees, for one gate at a time.
 *
 * <p><b>Spots.</b> Each level is a string of spot letters, in spot order: M for a motorcycle spot,
 * C for a compact spot, L for a large spot. Levels are numbered from 0 in the order given, and
 * spots from 0 along each level.
 *
 * <p><b>Who parks where.</b> A motorcycle fits any spot, a car a compact or a large spot, and a
 * truck only a large spot. A vehicle gets the smallest kind of spot it fits that has one free, and
 * among those, the lowest level, then the lowest spot number.
 *
 * <p><b>Tickets.</b> {@link #park} returns a ticket numbered T1, T2 and so on, in the order issued,
 * with the level, the spot and the time from the clock. Plates are compared exactly, letter case
 * included. A plate already parked, or a vehicle with no free spot it fits, is refused with
 * {@link IllegalStateException}, and nothing changes: a refusal uses no ticket number.
 * {@link #exit} takes a ticket's number, frees its spot and returns the fee; a number that isn't a
 * parked vehicle's ticket throws {@link IllegalArgumentException}.
 *
 * <p><b>Fees</b>, in cents, for the time from the ticket's time to the exit. A stay of 15 minutes or
 * less is free. Otherwise each full day of 24 hours costs the vehicle's daily cap, and the rest
 * costs the hourly rate for each started hour, but no more than the daily cap. Hourly rates:
 * motorcycle 100, car 250, truck 500; daily caps: motorcycle 1,000, car 2,000, truck 4,000. A clock
 * that steps back counts as no time.
 *
 * <p>Any other bad argument (null, blank, an empty level, a letter other than M, C or L) throws
 * IllegalArgumentException.
 */
public final class ParkingLot {
    // Step 1: add your own fields here.

    /** A lot with one level per string, read with {@code clock}. */
    public ParkingLot(InstantSource clock, String... levels) {
        throw new UnsupportedOperationException("ParkingLot: not written yet (Step 1)");
    }

    /** Parks a vehicle, or refuses it with IllegalStateException. */
    public Ticket park(String plate, VehicleType type) {
        throw new UnsupportedOperationException("park: not written yet (Step 1)");
    }

    /** Frees the ticket's spot and returns the fee in cents. */
    public long exit(String ticketId) {
        throw new UnsupportedOperationException("exit: not written yet (Step 1)");
    }

    /** How many spots of this size are free. */
    public int freeSpots(SpotSize size) {
        throw new UnsupportedOperationException("freeSpots: not written yet (Step 1)");
    }
    // Step 1: add your own methods and classes as you need them.
}
```

And the given types:

```java
package parking;

/** The kinds of vehicle the lot takes. */
public enum VehicleType {
    MOTORCYCLE, CAR, TRUCK
}
```

```java
package parking;

/** The kinds of spot, smallest first: a level's letters M, C and L. */
public enum SpotSize {
    MOTORCYCLE, COMPACT, LARGE
}
```

```java
package parking;

import java.time.Instant;

/** What park hands back: the ticket's number, the vehicle, where it parked and when. */
public record Ticket(String id, String plate, VehicleType type, int level, int spot, Instant entered) {
}
```

Run its tests with `mvn test -Dtest='parking/*'`. A fair pace: by minute 30, spots chosen by the rule; by minute 60, tickets and exits; by minute 90, fees and `randomTrafficKeepsEveryRule`, which parks and frees vehicles in 100 random lots and checks every choice against its own reading of the rule. When all 10 pass, 10 of the 31 tests pass.

<details><summary>Hint 1: the clock</summary>

`InstantSource` has one abstract method, `instant()`, so the tests pass a small clock they move by hand. Read it once per call, where the spec says the time is taken: at `park` for the ticket, at `exit` for the fee.

</details>

<details><summary>Hint 2: the fee</summary>

Work in nanoseconds: `Duration.between(from, to).toNanos()`. Full days first, then the rest in started hours, `(rest + hour - 1) / hour`, then the cap.

</details>

### Step 2: the parking lot's follow-up (30 minutes)

Commit, then open the sealed spec:

```bash
git add -A
git commit -m "parking core"
cat followup/parking.md
```

When `ParkingFollowUpTest` passes, 14 of the 35 tests pass. Run `git add -A`, then `git diff --stat HEAD`, note what the twist touched, and score the rubric for the parking lot.

### Step 3: movie booking (90 minutes)

Start a new timer. The spec:

```java
package booking;

import java.time.Duration;
import java.time.InstantSource;
import java.util.List;
import java.util.Map;

/**
 * Seat booking for shows, safe for many buyers at once: any method may be called from many threads
 * at the same time.
 *
 * <p><b>Shows and seats.</b> A show has rows A, B, C and so on (1 to 26 of them), and in each row
 * seats numbered from 1 (1 to 99 of them), so its seats are "A1", "A2" and so on to the last row's
 * last seat. {@link #seats} lists them row by row.
 *
 * <p><b>Holds.</b> {@link #hold} keeps some seats for one user, all of them or none. If any seat
 * asked for is booked, or held by a hold that hasn't expired (anyone's, the same user's too), it
 * throws {@link SeatsUnavailableException} naming those seats in the order asked, and holds nothing.
 * A hold's id is H1, H2 and so on, in the order the holds are made; a refused hold uses no id. It
 * expires {@code holdFor} after it was made, by the clock: from that moment, its seats are free
 * again. The system keeps the latest time it has read from the clock, for all its shows, and a
 * clock that steps back counts as no time: once any call has seen a time, every later call works
 * from that time or a later one, so a hold that has expired stays expired, everywhere.
 *
 * <p><b>Confirming.</b> {@link #confirm} turns a hold into a booking with the hold's id, and books
 * its seats for good. It's safe to repeat: confirming a confirmed hold returns the same booking.
 * Confirming at or after the hold's expiry throws {@link HoldExpiredException}, and confirming a
 * released hold throws {@link IllegalStateException}, before or after its expiry.
 *
 * <p><b>Releasing.</b> {@link #release} frees a hold's seats at once. Releasing a released or
 * expired hold does nothing; releasing a confirmed hold throws IllegalStateException, before or after
 * its hold's expiry.
 *
 * <p><b>Never two at once.</b> However the calls from different threads interleave, no seat is
 * ever in two holds that haven't expired, booked twice, or both held and booked.
 *
 * <p>An unknown show, seat or hold id, a show added twice, an empty list of seats, the same seat
 * twice, or any other bad argument throws {@link IllegalArgumentException}, checked before whether
 * the seats are free: a list with an unknown seat is refused that way even if another is taken.
 */
public final class BookingSystem {
    // Step 3: add your own fields here.

    /** Holds last {@code holdFor}, by {@code clock}. */
    public BookingSystem(InstantSource clock, Duration holdFor) {
        throw new UnsupportedOperationException("BookingSystem: not written yet (Step 3)");
    }

    /** Adds a show with {@code rows} rows of {@code seatsPerRow} seats, all free. */
    public void addShow(String show, int rows, int seatsPerRow) {
        throw new UnsupportedOperationException("addShow: not written yet (Step 3)");
    }

    /** Holds {@code seats} for {@code user}, all or none. */
    public Hold hold(String show, String user, List<String> seats) {
        throw new UnsupportedOperationException("hold: not written yet (Step 3)");
    }

    /** Books the hold's seats, or throws if it expired or was released. */
    public Booking confirm(String holdId) {
        throw new UnsupportedOperationException("confirm: not written yet (Step 3)");
    }

    /** Frees the hold's seats. */
    public void release(String holdId) {
        throw new UnsupportedOperationException("release: not written yet (Step 3)");
    }

    /** Every seat of the show, row by row, with what it is now; a map already returned never changes. */
    public Map<String, SeatState> seats(String show) {
        throw new UnsupportedOperationException("seats: not written yet (Step 3)");
    }
    // Step 3: add your own methods and classes as you need them.
}
```

The given types:

```java
package booking;

import java.time.Instant;
import java.util.List;

/** Seats kept for one user until {@code expiresAt}: the id H1, H2 and so on, in the order made. */
public record Hold(String id, String show, String user, List<String> seats, Instant expiresAt) {
    public Hold {
        seats = List.copyOf(seats);
    }
}
```

```java
package booking;

import java.util.List;

/** A confirmed hold: its seats are sold for good. Its id is the hold's. */
public record Booking(String id, String show, String user, List<String> seats) {
    public Booking {
        seats = List.copyOf(seats);
    }
}
```

```java
package booking;

/** What a seat map shows for one seat. A seat whose hold expired shows as FREE. */
public enum SeatState {
    FREE, HELD, BOOKED
}
```

```java
package booking;

import java.util.List;

/** Thrown when some of the seats asked for are held or booked; names those seats. */
public class SeatsUnavailableException extends RuntimeException {
    private final List<String> seats;

    public SeatsUnavailableException(List<String> seats) {
        super("not available: " + seats);
        this.seats = List.copyOf(seats);
    }

    /** The seats that were held or booked, in the order they were asked for. */
    public List<String> seats() {
        return seats;
    }
}
```

```java
package booking;

/** Thrown when a hold is confirmed at or after the moment it expires. */
public class HoldExpiredException extends RuntimeException {
    public HoldExpiredException(String holdId) {
        super(holdId + " expired");
    }
}
```

Run its tests with `mvn test -Dtest='booking/*'`. Get the rules right on one thread first: by minute 45, every test but the two with many threads and the four in `BookingRaceTest`. Then make it safe: `manyBuyersAtOnceNeverShareASeat` runs 32 buyers on two shows, five times over, and checks no seat was held or booked twice; `buyersAskingForTheSameSeatsInOppositeOrdersDontDeadlock` sends four buyers at the same three seats, two in each order, 300 times over. `BookingRaceTest` holds on one thread and reads on another, and fails with the field and the two methods if nothing orders them. When all 13 pass, 27 of the 35 tests pass.

`BookingRaceTest` uses `Race.java`, `RaceInstrument.java` and `Rewritten.java` beside it: Chapter 58's race check, which counts each array element, and each call on a `java.util` collection or one of its views, as a read or a write. Whether a collection orders itself goes by the object, not by the type the code declares: a `ConcurrentHashMap` in a `Map` field still counts as one. They're complete; you don't edit them.

<details><summary>Hint 1: one lock, held for the whole check and act</summary>

Whatever lock you choose, a hold must check every seat and claim every seat while holding it. Taking the lock twice, once to check and once to claim, is the bug the stress test looks for.

</details>

<details><summary>Hint 2: where the race check looks</summary>

It sees your fields, your arrays, and your calls on `HashMap`, `ArrayList` and friends, through their views and iterators too. A `ConcurrentHashMap`'s own calls are safe and ordered: a `put` happens-before a `get` that sees it. But a map of shows that's concurrent doesn't make each show's seats safe: whatever holds a show's seats needs the show's lock, in the seat map's reads too.

</details>

<details><summary>Hint 3: expiry</summary>

Store the expiry in the hold, and compare it with one time, the latest the system has read, wherever a seat's state matters: when holding, confirming, releasing and listing, and as the start of a new hold. Keep that time in the `BookingSystem`, an `AtomicReference<Instant>` moved forward with `accumulateAndGet`, and read it under the show's lock, so each call in a show works from a time no earlier than the one before. "At or after" the expiry is expired: `!now.isBefore(expiresAt)`.

</details>

### Step 4: movie booking's follow-up (30 minutes)

Commit, then open `followup/booking.md`. Its test includes a race check of its own. When it passes, 32 of the 40 tests pass. Run `git add -A` and `git diff --stat HEAD`, note what the twist touched, and score the rubric for movie booking.

### Step 5: Splitwise (90 minutes)

Start a new timer. The spec:

```java
package splitwise;

import java.util.List;

/**
 * Shared expenses among a group, in whole cents, so no cent is ever lost or made up.
 *
 * <p><b>Expenses.</b> Each expense has the user who paid, a total in cents and the users who share
 * it, who may or may not include the payer. Each sharer owes the payer their share. There are
 * three ways to split:
 * <ul>
 *   <li><b>Equally</b> ({@link #addEqual}): each share is the total divided by the number of
 *       sharers, rounded down, and the cents left over go one each to the first sharers in the
 *       order listed. 1,000 among three is 334, 333 and 333.</li>
 *   <li><b>Exactly</b> ({@link #addExact}): the shares are given in cents and must add up to the
 *       total.</li>
 *   <li><b>By percent</b> ({@link #addPercent}): the shares are whole percents from 1 to 100 that
 *       must add up to 100. Each share is the total times its percent, divided by 100 and rounded
 *       down; the cents left over go one each to the shares that lost the most in rounding, and on
 *       a tie, to the first listed.</li>
 * </ul>
 *
 * <p><b>Balances and debts.</b> A user's {@link #balance} is what they're owed minus what they owe,
 * so every balance adds up to 0. {@link #debts} lists who owes whom: for each pair of users, what
 * one owes the other across every expense and payment, netted, so a pair appears at most once,
 * and never with 0 cents. The list is sorted by the debtor's name, then the creditor's.
 * {@link #settle} records a payment from one user to another, which reduces what the payer owes
 * (paying more than that leaves the other one owing the rest back).
 *
 * <p>An unknown user, a user added twice, a user listed twice in one expense, no sharers, a total
 * or a payment of 0 cents or less, an exact or percent share given as 0 or less (an equal split
 * may still give someone 0 cents, as 2 cents among three does), shares that don't add up, settling
 * with yourself, an expense or payment that would take a balance or a debt past what a
 * {@code long} holds, or any other bad argument throws {@link IllegalArgumentException}, and
 * changes nothing.
 */
public final class Splitwise {
    // Step 5: add your own fields here.

    /** Adds a user, with a balance of 0. */
    public void addUser(String user) {
        throw new UnsupportedOperationException("addUser: not written yet (Step 5)");
    }

    /** {@code paidBy} paid {@code cents}, shared equally among {@code among}. */
    public void addEqual(String paidBy, long cents, List<String> among) {
        throw new UnsupportedOperationException("addEqual: not written yet (Step 5)");
    }

    /** {@code paidBy} paid {@code cents}, shared in exact amounts that add up to it. */
    public void addExact(String paidBy, long cents, List<Share> shares) {
        throw new UnsupportedOperationException("addExact: not written yet (Step 5)");
    }

    /** {@code paidBy} paid {@code cents}, shared by whole percents that add up to 100. */
    public void addPercent(String paidBy, long cents, List<Share> percents) {
        throw new UnsupportedOperationException("addPercent: not written yet (Step 5)");
    }

    /** {@code from} paid {@code to} back {@code cents}. */
    public void settle(String from, String to, long cents) {
        throw new UnsupportedOperationException("settle: not written yet (Step 5)");
    }

    /** What {@code user} is owed (positive) or owes (negative), in cents. */
    public long balance(String user) {
        throw new UnsupportedOperationException("balance: not written yet (Step 5)");
    }

    /** Who owes whom, netted per pair, sorted by debtor then creditor. */
    public List<Debt> debts() {
        throw new UnsupportedOperationException("debts: not written yet (Step 5)");
    }
}
```

The given types:

```java
package splitwise;

/** One person's part of an expense: cents for an exact split, whole percent for a percent split. */
public record Share(String user, long value) {
}
```

```java
package splitwise;

/** {@code from} owes {@code to} this many cents. */
public record Debt(String from, String to, long cents) {
}
```

Run its tests with `mvn test -Dtest='splitwise/*'`. A fair pace: by minute 30, equal and exact splits with balances; by minute 60, percent splits and refusals that change nothing. By minute 90, netted debts and `randomExpensesNeverLoseACent`, which records up to 30 random expenses in each of 200 groups. It checks every balance, that they add up to zero, and that the debts agree with them. When all 8 pass, all 40 tests pass.

<details><summary>Hint 1: check everything, then change anything</summary>

A refused expense must change nothing, so validate every user and every share before the first balance moves. Computing the shares first, as a list, makes that natural.

</details>

<details><summary>Hint 2: netting a pair</summary>

Keep one signed number per pair, keyed with the two names in sorted order: positive when the first owes the second, negative the other way. Each new debt adds or subtracts, and the sign says which way the one remaining debt points.

</details>

### Step 6: Splitwise's follow-up (30 minutes)

Commit, then open `followup/splitwise.md`. When its test passes, all 45 tests pass. Run `git add -A` and `git diff --stat HEAD` once more, answer the spec's question, and score the rubric for Splitwise.

## After the timer: one good design each

Read this after the builds.

### The parking lot

`ParkingLot` keeps the bookkeeping: the spots in level and spot order, which are taken, and the open tickets by number and by plate. The rules live behind two interfaces. `SmallestFit`, the only `SpotFinder`, holds a table from each kind of vehicle to the kinds of spot it fits, smallest first, and walks it. `HourlyFee`, the only `FeePolicy` at first, holds the rates and caps. A `Spot` record has its level, number and size.

The follow-up added one file and touched six, by one to three lines each. The new file is `ChargingFee`, 18 lines of code: a decorator that adds charging to whatever fee it wraps. The rest: two enum constants, a letter, three lines of the fit table (electric cars, and charging spots as the last resort for others), a rate, and one changed line in `ParkingLot`, which now wraps the hourly fee in the charging fee. That's a twist spread across many files that still edited no logic: each change is data in a table or a new class. Compare yours: if the twist made you add `if (type == ELECTRIC_CAR)` inside the method that finds a spot, the rule has no home yet.

### Movie booking

![A hold stays HELD until it's confirmed, released or out of time](../images/ch60-booking-hold.png)

`BookingSystem` checks arguments and finds things: shows in a `ConcurrentHashMap` by name, holds in another by id, and ids from an `AtomicLong`. Each `Show` owns its seats and one `ReentrantLock`, and does every check and every change under it. A `Claim` is a hold plus its state, HELD, CONFIRMED or RELEASED, and changes only under its show's lock. Expiry is no state at all: a HELD claim whose time has passed counts as free, read from the clock each time. The system keeps the latest time it has read, in an `AtomicReference`, and each show reads it under its own lock, so a clock that steps back counts as no time anywhere: a hold that has expired stays expired, in every show and every method.

The follow-up added 28 lines to two files and changed none: `Show.holdTogether` scans its rows for a free run under the lock, then calls its own `hold` with those seats. `ReentrantLock` lets the thread that holds it take it again, so the hold's check runs once more under the same lock and can't disagree with the scan.

### Splitwise

`Splitwise` turns each call into a list of shares, through `Splits` (one method per kind of split, each returning shares that add up to the total), and hands the list to a `Ledger`, which checks every user, then moves the balances and nets the pairs. A payment is recorded as an expense the payer makes for the person paid: one share, theirs. The follow-up added `Simplifier`, 31 lines, and 3 lines to the facade, and changed nothing else, because the ledger already exposed its balances. The ledger works out every new balance and debt with `Math.addExact` before it stores any, so an expense too big for a `long` is refused and changes nothing.

**Settling up**, the follow-up. With balances known, there's a simpler question: what payments would zero them all? A greedy rule works well: the person who owes the most pays the person owed the most, the smaller of the two amounts, and repeat. Each payment zeroes at least one person, so it takes at most n - 1 payments for n people. It isn't always the fewest. Balances of +4, +3, +2, -5 and -4 dollars settle in three payments (the -4 pays the +4; the -5 pays the +3 and the +2), but greedy makes four. Finding the fewest is NP-hard. A group whose balances add up to zero settles among itself in one payment fewer than its size, so the fewest payments come from splitting everyone into as many such groups as possible. Even deciding whether any smaller group adds up to zero, short of everyone, is the subset sum problem, which is NP-complete. Tom Verhoeff's paper (in Go deeper) works through it.

## Break it

Do each on a copy, or revert after. The counts are with all three follow-ups in, all 45 tests.

1. **The seat map under another lock.** Give your show a second lock and take it, instead of the show's own lock, in the method that lists the seats. Three tests fail, every run, all of them race checks, such as `HashMap contents: written in Show.hold by buyer, and read in Show.stateOf by the test, with nothing ordering them` (names from the reference; yours name your own classes). The answer was right on this machine; the memory model didn't promise it.
2. **Check, then act.** In a hold, release the lock after checking the seats, call `Thread.yield()`, and take the lock again before claiming them. Two tests failed in each of eight runs here: `manyBuyersAtOnceNeverShareASeat`, such as `seed 1: premiere/F9 booked twice`, and `buyersAskingForTheSameSeatsInOppositeOrdersDontDeadlock`, with `round 0: exactly one buyer gets the three seats ==> expected: <1> but was: <2>`. Without the yield it shows less often, in 4 of 8 runs here: only the timing exposes it. The race check can't see it, since every access is under the lock.
3. **Hours rounded down.** Compute the hours of a stay as `rest / hour`. Two tests fail; `feesFollowTheRates` shows `then the whole stay counts ==> expected: <250> but was: <0>`: 15 minutes and a second paid nothing.
4. **The leftover cents to the last listed.** Give the extra cents of an equal split to the last sharers instead of the first. Two tests fail; `anEqualSplitGivesTheLeftoverCentsToTheFirstListed` shows `expected: <{ana=666, ben=-333, cal=-333}> but was: <{ana=667, ben=-333, cal=-334}>`.

## Check

**1. Why does the parking lot's fee live behind an interface, when there's only one fee at first?**

<details><summary>Answer</summary>

Because fees change on their own schedule, for business reasons, and the follow-up proved it: charging became a decorator around the hourly fee, and `ParkingLot` changed one line. Without the interface, every pricing change edits the class that also tracks spots and tickets.

</details>

**2. Two buyers ask at once for A1 and A2, and A2 and A1. Why can't a lock per seat taken in the order asked work, and what fixes it?**

<details><summary>Answer</summary>

The first takes A1 and waits for A2; the second takes A2 and waits for A1: a deadlock, as in Chapter 58's bank. Taking the seats' locks in one fixed order (sorted by name) fixes it, and so does one lock for the whole show.

</details>

**3. A test with 32 threads passes 100 times in a row. Why might the code still be wrong?**

<details><summary>Answer</summary>

Stress tests only see the interleavings and memory effects this machine happened to produce. A read with nothing ordering it after a write can see the new value on x86 every time and an old one on an M1, or after the JIT reorders it. That's why the booking tests add a race check that applies the memory model's rules instead of waiting for luck.

</details>

**4. Split 10 cents three ways by percent, 33%, 33% and 34%. What does each get, and why use the largest remainder rather than rounding each share?**

<details><summary>Answer</summary>

The exact shares are 3.3, 3.3 and 3.4 cents. Rounded down they're 3, 3 and 3, 9 cents in all, and the one cent left goes to the share that lost the most, 0.4: 3, 3 and 4. Rounding each share on its own gives 3, 3 and 3 here, and loses a cent; other totals can make one up. The largest remainder rounds down first, then hands out exactly the cents left, so the shares always add up to the total.

</details>

**5. Greedy settling makes at most n - 1 payments. Why that bound, and why isn't it always the fewest?**

<details><summary>Answer</summary>

Each payment zeroes at least one person's balance, the smaller side of the pair, and the last payment zeroes two, so n people need at most n - 1. It's not always fewest because a group whose balances already cancel, such as +4 and -4, can settle in one payment, and greedy may pair its members with others first. Finding the most such groups is the NP-hard part.

</details>

## Hard problems

**1. The fewest payments.** Write `simplifyMinimum()`: the fewest payments that settle everyone, for up to 15 people. Search over subsets of the people with balances: the most groups that each add up to zero gives the fewest payments, n minus that number.

Done when your tests show it finds three payments for +4, +3, +2, -5, -4, agrees with greedy where greedy is already best, and runs 15 people within a second.

<details><summary>Answer</summary>

Index the people with nonzero balances, and for each subset of them compute its sum. Then a dynamic program over subsets: `dp[S]`, the most zero-sum groups that S can be split into, is the largest `dp[S without m]` over S's members m, plus one if S itself sums to zero. The answer is n - `dp[everyone]`. That's 2^n states times n, about half a million steps for 15 people.

</details>

**2. A thread-safe parking lot.** Make `ParkingLot` safe for several gates at once, and prove it: write a stress test with 16 gates and a race check like `BookingRaceTest`, copied into the `parking` package.

Done when both pass, and a version with one lock removed fails the race check every run. Copying the three race files into `parking` means changing their package, and the package in `RaceInstrument`'s `RACE` constant.

**3. Which lock scales?** Write three versions of `hold`: one lock for the whole system, one per show, and one per seat taken in sorted order. Measure each with 32 threads on one show and on 32 shows, with [JMH](https://openjdk.org/projects/code-tools/jmh/), the Java Microbenchmark Harness, or with warmed-up runs and their spread.

Done when you have a table of holds per second for each, three runs each, and can say which lock you'd ship and why.

**4. Holds you can wait for.** Add a waiting list: when a hold fails, a buyer can ask to be told when any of those seats frees up. Use a `Condition` per show, or an observer, and say which and why.

Done when a test shows a waiting buyer wakes within 100 ms of a release or an expiry, and a buyer who gave up is never woken.

<details><summary>Answer</summary>

Expiry is lazy, so nothing happens at the moment a hold expires: a waiter needs either a timed wait that rechecks the clock, or a scheduler (Chapter 61 builds one) that fires at each hold's expiry. That's the design question the interviewer is after.

</details>

**5. A limit order book in 90 minutes.** Take the problem statement of Jordan's [Design A Limit Order Book](https://www.youtube.com/watch?v=nmYx6tQxtSs) as your spec, and stop the video before the design. Then build it against a timer: buy and sell orders at prices, matched best price first and oldest first at one price, partial fills, cancels. Write your own facade and tests.

Done when it's scored with the rubric, with your time.

## Write-up

Write `notes/ch60.md`: for each build, your time, your rubric scores and your follow-up's `git diff --stat`; the lock you chose for booking and the row of the table that argues for it; and the race check's report, if it ever failed for you, with what fixed it.

## At work

Find a check-then-act in your product's code: a value read, then written back after something slow, such as an await, a network call or a second query. It can be in the frontend: a React effect that reads state, awaits a fetch and sets state from the old value. Write down what two overlapping runs would do, and propose the fix in a short review comment. Log the kind of work and the role of who read it in `notes/work-log.md`, in general terms.
