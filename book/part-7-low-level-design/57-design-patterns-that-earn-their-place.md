# 57 · Design patterns that earn their place

A design pattern is a named solution to a problem that keeps coming back, and it earns its place only when the problem is really there. You'll build a notification sender with four patterns, strategy, observer, decorator and builder, and say for each what it buys and what it costs.

## You already use patterns

Chapter 14 matched six patterns to code you'd already written: props as dependency injection, higher-order components as decorators, `addEventListener` as an observer. This chapter builds three of them for real, strategy, observer and decorator, adds a builder, all in one small system, and asks of each the question a reviewer asks: does this problem need it?

The system is the one Chapter 32 built as a service: an app that tells people when something happens. A comment, a changed password or a failed payment becomes an email, an SMS or a push notification, depending on what each person prefers. Sends fail and are retried, people have quiet hours, and nobody wants fifty messages an hour. Chapter 32 wrote that with plain functions in Node, and that's often the right call. Here the same behavior takes the shape of objects, because the shape is what an LLD interview asks about.

## The three families

The 1994 book *Design Patterns*, by Gamma, Helm, Johnson and Vlissides (the "Gang of Four"), named 23 patterns in three families. You don't need all 23, but the families tell you what kind of problem a pattern solves:

| Family | The problem | Patterns you'll meet most | In this lab |
| --- | --- | --- | --- |
| Creational | How objects get made, so callers don't depend on the concrete class or on a long constructor | Factory method, abstract factory, builder, singleton, prototype | `Channels` (factory), `Notifier.Builder` |
| Structural | How objects are composed into bigger ones | Decorator, adapter, facade, proxy, composite | The retry, rate-limit and quiet-hours decorators; `Notifier` as a facade |
| Behavioral | How objects share work and talk to each other | Strategy, observer, command, state, template method, chain of responsibility, iterator, visitor | Channels (strategy), `EventBus` (observer) |

Each pattern adds a type or two and a level of indirection. That is the cost every one of them shares: a reader must follow one more hop to see what runs. A pattern pays when that hop removes a bigger cost, such as a class you'd otherwise edit for every new case.

## Strategy: one interface, many ways

A **strategy** is an interface for one varying step, with one implementation per variant, chosen at run time. Here the step is "reach this person", and the variants are email, SMS and push. Each takes a `Message` and returns a `Result`, so the code that picks a channel doesn't care which one it got:

```java
/** A way to reach a person, such as email or SMS: the innermost sender, which talks to a gateway. */
public interface Channel extends Sender {

    /** The channel's name, as users' preferences refer to it, such as "email". */
    String name();
}
```

You've used strategies as functions: the comparator you pass to `Array.prototype.sort`. In Java, an interface with one abstract method is a functional interface, so a lambda can be a strategy too: `Sender` is one, and the tests pass lambdas where a whole class would be noise.

| Way to vary one step | Example | Pros | Cons |
| --- | --- | --- | --- |
| `if` or `switch` on a type code | `switch (channelName) { case "email" -> ...; case "sms" -> ... }` in the sender | Everything in one place; nothing to look up | Every new channel edits the same method; the cases grow tangled |
| Strategy objects | `Channel` with an `EmailChannel`, an `SmsChannel` and a `PushChannel` | A new channel is a new class; each is tested alone | More types; the choice of strategy has to live somewhere |
| A lambda | `.preference(r -> r.phone() != null ? "sms" : "email")` | No class at all for a one-liner | Hard to name, reuse or test once it grows |
| A sealed type and `switch` | `Result` in this lab, with four records | The compiler checks every case is handled | Adding a case edits every `switch`, on purpose |

The last row is the opposite trade. Strategy makes adding a variant cheap and adding an operation expensive; a sealed type with `switch` makes adding an operation cheap and a variant expensive. Results rarely gain a kind, and many places read them, so `Result` is sealed. Channels gain kinds, and one place uses them, so they're a strategy.

The picture cuts the same six cases both ways, as if `Channel` could be written either way: three kinds, each with a `send` and a `name`. Look at what a new row costs on each side, then a new column. The picture leaves out two small costs of a new kind: the line that picks a strategy class on the left, and the record that declares a sealed kind on the right.

![Strategy cuts the code by kind; a sealed switch cuts it by operation](../images/ch57-two-cuts.png)

## Factory: who creates the channel

Callers get a channel from `Channels.email(gateway)`, a **static factory method**, rather than `new EmailChannel(gateway)`. The factory can return any class that implements `Channel`, so the concrete classes stay package-private and can be renamed, split or cached without touching a caller. Joshua Bloch's *Effective Java* opens with this advice.

| Creation | Example | Pros | Cons |
| --- | --- | --- | --- |
| A constructor | `new EmailChannel(gateway)` | Plain and obvious | Ties every caller to one class; no name says what kind of object you get |
| A static factory method | `Channels.email(gateway)` | Named; can return a subtype or a cached instance; hides the class | One more place to look; a class reached only through its factory can't be subclassed; a new channel means editing `Channels`, which is why Step 5's webhook is made with `new` |
| The factory method pattern | An abstract `NotifierFactory` whose subclasses each override `createChannel()` | Subclasses decide what gets made | A class hierarchy just to make objects: rarely worth it in application code |
| An abstract factory | One interface that makes a whole family that must match, such as a light theme's buttons and menus | Families can't be mixed by mistake | A lot of types for a need few apps have |

## Template method: the one good use of inheritance here

All three channels do the same five things: pick the address, drop the message if there's none, call the gateway, catch its checked exception, and turn the outcome into a `Result`. Only the address and the text differ. The reference solution puts the five steps in an abstract class's `final` method, and lets each channel fill in the parts that differ. That's the **template method** pattern, and it's inheritance used well: a closed family, one fixed algorithm, small holes to fill. Chapter 56 showed what goes wrong when a subclass overrides a step the parent calls in ways it doesn't promise. Here the parent's method is `final`, and the holes are named.

## Observer: who hears an event

An **observer** subscribes to a subject and is called when something happens; the subject doesn't know who's listening. The browser's `addEventListener` is one, and so is Chapter 26's event bus, across processes. In this lab, `EventBus` is the in-process kind: the code that changes a password publishes `PasswordChanged`, and the notification rules, subscribed to every `Event`, decide who to tell. Neither knows the other.

The pattern is easy to sketch and hard to get exactly right, because four decisions hide in it. The lab's `EventBus` makes each one explicitly:

| Decision | Choices | The lab's |
| --- | --- | --- |
| Which listeners hear an event | Exact type only, or the type and its subtypes | Subtypes too, as Java's `instanceof` does |
| A listener that throws | Stop delivery; or catch it, report it and go on | Report it to `onError` and go on |
| An event published while another is delivered | Deliver it at once, inside the first (recursion); or queue it | Queue it: each event reaches every listener before the next one starts. The DOM's own `dispatchEvent` delivers at once, recursively; this is like posting the event with `queueMicrotask` instead |
| A listener closed or added during a delivery | Use a copy of the list taken at the start; or check each listener as you go | A closed listener is never called again; a new one first hears the next event |

The recursion choice is the subtle one. If a listener publishes while it's being told about event `a`, recursion delivers the new event `b` to every listener before the rest of them hear `a`. Then the second listener hears `b` before `a`: two listeners see the same events in different orders. Break it 1 shows the exact failure.

Compare **Deliver at once** with **Queue it**, and watch the second listener. The bus's column reads like a flame chart turned on its side: "delivers b" beside "delivers a" is a call made inside it. With **Queue it**, the grey "b waits" isn't a call: b is only waiting in the queue. **Back** and **Next** go one step at a time.

![Delivered at once, b reaches the second listener before a does](../images/ch57-event-order.png)

*[Click here to play with this interaction](../assets/ch57-event-order/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#784532e0-a7ef).*

The pattern's costs are real. Control flow disappears: reading the password code, you can't see that an SMS goes out. A listener nobody closes keeps its objects alive, a leak known as the lapsed listener. And observers called synchronously run on the publisher's time, so a slow listener slows every publish; Chapter 58 builds the thread pool that would let them run elsewhere.

## Decorator: one behavior per wrapper

A **decorator** implements the same interface as the object it wraps, and adds one behavior around each call. `Retrying` is a `Sender` that calls its inner `Sender` again after a retryable failure; `RateLimited` drops a message when the user's bucket is empty. `QuietHours` holds a message until morning and returns `Held` with the time to try again; something outside the notifier, such as Chapter 32's dispatcher, must send it then. Both pass an urgent message, such as a changed password, straight through. Each is small, tested alone, and can be stacked with the others in any order, though only one order is right. A higher-order component in React is the same idea, and so is Chapter 8's cached store. A decorator that keeps state per user also needs a way to forget: the rate limit's map holds a bucket for every user it has ever seen, an interviewer's natural next question.

The alternative is inheritance: an `EmailWithRetries`, an `SmsWithRetriesAndQuietHours`, a class for every combination. Three behaviors on three channels make 24 classes that way; as decorators, they're six. The cost is that order matters, and nothing in the type system says which order is right:

| Order, outermost first | What goes wrong |
| --- | --- |
| Rate limit, then quiet hours | A message held overnight has already taken a token, so the morning's first real message may be dropped |
| Retry, then rate limit | Each retry takes another token, so one flaky send can use a user's whole hour |
| Quiet hours, rate limit, retry, channel | Nothing: a held message takes no token, and a retry takes no second token |

The last row is the order the builder uses. A lab test fails for each of the wrong orders, which is the point of testing a composition, not just its parts.

Try the table's three orders, each named from the outside in, on two messages. **Arrives at 23:00** lands in quiet hours, which end at 07:00, and something outside the notifier sends it again at 08:00. **The first try fails** meets a provider that fails once. This user may get only one message a day. Each wrong order looks fine on one of the two, so a single test can miss it.

![The same three layers, and only one order is right](../images/ch57-layer-order.png)

*[Click here to play with this interaction](../assets/ch57-layer-order/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#784532e0-a7ef).*

## Builder: making the order impossible to get wrong

The lab's `Notifier`, a class unlike Chapter 56's interface of that name, has one required part, a channel, and many optional ones: a preference, a retry policy, a rate limit, quiet hours, a clock, a sleeper. A constructor with ten or more parameters, most of them null, is unreadable at the call site, and nothing stops a caller from wrapping the decorators in the wrong order. A **builder** collects the parts with named methods, checks them, and assembles the object in one `build()` call:

```java
    void aRetryTakesNoSecondToken() {
        email.then("fail");
        Notifier notifier = Notifier.builder().channel(Channels.email(email)).clock(clock).sleeper(waits)
            .rateLimit(1, Duration.ofDays(1)).retry(3, Duration.ofMillis(100)).build();
        assertEquals(new Result.Sent("email", "gw-1"), notifier.send(Fakes.message("m1", Fakes.ada(), Urgency.NORMAL)));
        assertEquals(2, email.calls);
        assertEquals(new Result.Dropped("rate limited"), notifier.send(Fakes.message("m2", Fakes.ada(), Urgency.NORMAL)));
    }
```

| Construction | Pros | Cons |
| --- | --- | --- |
| A constructor with every part | Short to write; the compiler checks every argument | Unreadable with many optional parts (`new Notifier(email, null, null, 3, null, ...)`) |
| A record with all the parts, and methods such as `withRetry(3)` that return a changed copy | Immutable; good for values with a few fields | Each step's copy must already be a valid value, so a rule across fields can't wait for the last step |
| A builder | Named, optional parts; checks before building; can fix how parts combine | A second class that mirrors the first; easy to forget a check |

The builder earns its place here because it does more than name parameters: it owns the decorator order. A caller can't get the order wrong, because the caller never chooses it.

## When patterns don't pay

Some patterns are mostly warnings now. A **singleton**, a class with one global instance, is Chapter 56's `LegacyDb.INSTANCE`: global state that tests have to reset, and that stops them running in parallel. Prefer one instance created at the composition root and passed in. A **visitor** is a double dispatch over a closed set of types: each type's `accept` method calls the visitor's method for that type, so the call depends on two types at once. Java 21 mostly replaces it with a sealed interface and a `switch` with pattern matching, as `NotificationRules` does for events. An **abstract factory** for a family with one member is ceremony.

The test is always the same: name the change the pattern makes cheap, and check that change is likely. A strategy for a step with one implementation, or a factory that only calls `new`, makes nothing cheaper; it just adds a hop.

## What the lab builds

The lab builds the system in the diagram below, in four steps, then gives you the follow-up an interviewer would. Channels and their factory first, then the event bus, then the decorators and the builder that composes them, then the rules that turn events into messages. Step 5 hands you a new test file, as an interviewer hands you a new requirement, and asks for two new classes and no edits.

![A message passes through each decorator from the outside in, then its channel](../images/ch57-chain.png)

## Read alongside

**Core, this week:**

- **AlgoMaster** Low Level Design: [Introduction to Design Patterns](https://algomaster.io/learn/low-level-design/design-patterns), [Strategy Design Pattern](https://algomaster.io/learn/low-level-design/strategy), [Observer Design Pattern](https://algomaster.io/learn/low-level-design/observer), [Decorator Design Pattern](https://algomaster.io/learn/low-level-design/decorator), [Builder Design Pattern](https://algomaster.io/learn/low-level-design/builder), [Factory Method Design Pattern](https://algomaster.io/learn/low-level-design/factory-method) and [Choosing the Right Design Patterns](https://algomaster.io/learn/low-level-design/choosing-design-patterns).
- **Free:** Refactoring.Guru's [design pattern catalog](https://refactoring.guru/design-patterns), each pattern with its pros, cons and relations to the others: read Strategy, Observer, Decorator, Builder and Factory Method.

**Go deeper:**

- **AlgoMaster** Low Level Design: [Singleton Design Pattern](https://algomaster.io/learn/low-level-design/singleton), [Abstract Factory Design Pattern](https://algomaster.io/learn/low-level-design/abstract-factory), [Template Method Design Pattern](https://algomaster.io/learn/low-level-design/template-method), [Chain of Responsibility Design Pattern](https://algomaster.io/learn/low-level-design/chain-of-responsibility), [Command Design Pattern](https://algomaster.io/learn/low-level-design/command), [State Design Pattern](https://algomaster.io/learn/low-level-design/state) and [Adapter Design Pattern](https://algomaster.io/learn/low-level-design/adapter). Practice: [Design a Newsletter Publisher](https://algomaster.io/practice/low-level-design/design-newsletter-publisher) (observer) and [Implement Pizza Topping Decorators](https://algomaster.io/practice/low-level-design/implement-pizza-topping-decorators). After Hard problem 5, which has you design it from a blank folder first, read [Design Notification System](https://algomaster.io/learn/low-level-design/design-notification-system), the same problem as this lab.
- **Jordan has no life** (YouTube): [Cache](https://www.youtube.com/watch?v=9wJgeze4esA), episode 2 of the Low Level Design series, if you skipped it in Chapter 14.
- **Free:** Oracle's Java 21 guide to [Pattern Matching for switch Expressions and Statements](https://docs.oracle.com/en/java/javase/21/language/pattern-matching-switch.html), the sealed-type alternative to a visitor.
- **Paid books:** Gamma, Helm, Johnson and Vlissides, *Design Patterns* (1994), the source. Freeman and Robson, *Head First Design Patterns*, second edition (2020), an introduction in Java. Joshua Bloch, *Effective Java*, third edition, items 1 and 2: static factories and builders.

## Lab

This lab stands alone. From the repo root:

```bash
cd labs/ch57-patterns
mvn test
```

All 43 tests fail. The folder holds the types the design hangs on (`Message`, `Recipient`, the sealed `Result`, `Sender`, `Channel`, `Gateway` and its checked `GatewayException`), the classes you fill in (`Channels`, `EventBus`, `Notifier`, `NotificationRules`), and the tests, with fakes for a gateway, a clock and a sleeper in `Fakes.java`. The interviewer's follow-up waits in `followup/`, outside the build, until Step 5.

### Step 1: channels and their factory

Write the three channels, each implementing `Channel`, and return them from `Channels`:

```java
public final class Channels {

    private Channels() {
    }

    /** Email to the recipient's address: the subject is the title, the body is the body. */
    public static Channel email(Gateway gateway) {
        throw new UnsupportedOperationException("email: not written yet (Step 1)");
    }

    /**
     * SMS to the recipient's phone: no subject, and a body of "title: body", cut to 160
     * characters, the last three of them "...", when it's longer.
     */
    public static Channel sms(Gateway gateway) {
        throw new UnsupportedOperationException("sms: not written yet (Step 1)");
    }

    /** Push to the recipient's device: the title cut to 50 characters, as SMS cuts, and the body. */
    public static Channel push(Gateway gateway) {
        throw new UnsupportedOperationException("push: not written yet (Step 1)");
    }
}
```

A gateway throws `GatewayException`, a checked exception: Java won't compile a call to `deliver` that neither catches it nor declares it. Catch it in the channel and return a `Result.Failed` that keeps its `retryable` flag. `ChannelTest` passes 7 tests.

<details><summary>Hint 1: three channels, one shape</summary>

Each channel picks an address, drops the message when it's missing or blank, calls the gateway, and turns the answer into a result. Write that once, in an abstract class with a `final` method, and let each channel supply its name, address, subject and body. That's the template method pattern.

</details>

### Step 2: the event bus

Fill in `EventBus`, whose Javadoc states its four rules:

```java
/**
 * Observer: publishers post events, and subscribers hear the ones of a type they asked for,
 * without either knowing the other. Single-threaded, like the browser's event loop:
 * <ul>
 *   <li>a listener hears every event that is an instance of its type, subtypes included, in the
 *       order the listeners subscribed;</li>
 *   <li>an event published while another is being delivered waits, and is delivered after it,
 *       in the order published, so every listener hears events in the same order;</li>
 *   <li>a listener that throws doesn't stop the others: the error goes to {@code onError};</li>
 *   <li>a listener closed during a delivery isn't called again, not even for that event; one
 *       that subscribes during a delivery first hears the next event.</li>
 * </ul>
 */
public final class EventBus {
```

`EventBusTest` checks each rule. With it, 15 tests pass.

<details><summary>Hint 1: one event at a time</summary>

Keep a queue of events and a flag that says a delivery is under way. `publish` adds to the queue; if a delivery is already running, it returns, and the running loop will reach the new event. Otherwise it delivers from the queue until it's empty, and clears the flag in a `finally`.

</details>

<details><summary>Hint 2: closing during a delivery</summary>

Loop over a copy of the listener list, so adding a listener can't disturb the loop, and give each listener a `closed` flag the loop checks before calling it. To match a listener's type, keep the `Class<E>` it subscribed with: `type.isInstance(event)` checks, and `type.cast(event)` casts.

</details>

### Step 3: the decorators and the builder

Write `Retrying`, `RateLimited` and `QuietHours` (or your own names), each a `Sender` that wraps another `Sender`, then fill in `Notifier.Builder`'s `retry`, `rateLimit`, `quietHours` and `build`:

```java
    /**
     * Builder: collects the parts, checks them, and wraps the decorators in the one order that
     * is right, so no caller can get it wrong. From the outside in: each {@link #wrap} (the last
     * one added outermost), quiet hours, the rate limit, retries, then the channel the
     * recipient's preference names. So a held message takes no token, and a retry takes no
     * second token. Every option is optional except at least one channel. A notifier keeps its
     * parts as they were when it was built: using the builder again changes no notifier it built.
     */
```

`build` wraps a routing sender (which looks up the recipient's preferred channel) in the decorators that were turned on, in that order, then in each `wrap`. `DecoratorTest` checks each behavior through the builder, and `NotifierTest` checks how they combine. With them, 39 tests pass.

<details><summary>Hint 1: the retry waits</summary>

Before the second attempt wait `firstDelay`, then double it for each attempt after, but never past 2 seconds. Wait through the `Sleeper`, never `Thread.sleep`, so the tests record the waits instead of sleeping. If the wait is interrupted, set the interrupt flag again with `Thread.currentThread().interrupt()` and return the last result: Chapter 58 explains why.

</details>

<details><summary>Hint 2: a token bucket in exact arithmetic</summary>

A bucket per user holds up to `limit` tokens and refills `limit` tokens per `window`, a little at a time. Doubles round: with a limit of one an hour and a try every 10 minutes, six refills of a sixth of a token add up to 0.9999999999999999, and the test's last try is refused. Count in whole units instead: a token costs `window`'s length in milliseconds, a full bucket holds `limit` times that, and each elapsed millisecond adds `limit` units, capped at full. If the refill is at least what's missing, the bucket is full, so you never add two numbers that could pass the largest long. In `rateLimit`, check with `Math.multiplyExact` that `limit` times the window's milliseconds fits in a `long`, and refuse the limit if not; counted in nanoseconds, 5,000 a month wouldn't fit. Store the later of the bucket's time and now, so a clock that steps back can't make the same minutes refill twice. Read the clock in whole milliseconds, `clock.instant().truncatedTo(ChronoUnit.MILLIS)`: a real clock reads microseconds, and if you store the exact time but count only whole milliseconds, every try throws a fraction away, and a user who tries every 0.9 ms never refills.

</details>

<details><summary>Hint 3: when quiet hours end</summary>

Work in the recipient's zone: `ZonedDateTime.now(clock.withZone(zone))`. The hours cross midnight when the start is after the end. The end is today's `end` if that's still ahead, or else tomorrow's: never add 24 hours, because on the nights the clocks change a day lasts 23 or 25. `atZone` handles most nights, with two catches. On the night the clocks skip `end`, it moves the time later by the gap, so 02:30 becomes 03:30, while the spec wants the jump itself: `zone.getRules().getTransition(local)` gives it, when its `isGap()` is true. On the night they repeat `end`, it picks the earlier of the two; if that one has passed, try `withLaterOffsetAtOverlap()` before moving to tomorrow.

</details>

### Step 4: events into messages

Fill in `NotificationRules.messagesFor`, whose Javadoc gives each event's message, and `attach`, which subscribes the rules to the bus. `Event` is a sealed interface, so a `switch` over it with one `case` per record needs no `default`, and the compiler will tell you if a new kind of event is ever left out. All 43 tests pass.

### Step 5: the interviewer's follow-up

Copy the follow-up into the build, and run the tests:

```bash
mkdir -p src/test/java/notifications/followup
cp followup/FollowUpTest.java src/test/java/notifications/followup/
mvn test
```

It names two new classes in a new package, `notifications.followup`: a `Deduplicating` decorator and a `WebhookChannel`. Write both, in `src/main/java/notifications/followup/`, without editing any class you wrote before; the builder's `wrap` and `channel` are the only ways in. Until both exist, `mvn test` stops with compile errors: expected. All 50 tests pass when you're done. Time yourself, as in an interview: about 20 minutes is a fair target.

<details><summary>Hint 1: what counts as a duplicate</summary>

Only a message that was sent, by id, however alike two messages read. One that failed may be sent again, which is the whole point of a retry. Forget an id once its window has passed, or the map grows with every message ever sent: a `LinkedHashMap` keeps ids in the order they were sent, so expired ones leave from the front.

</details>

## Break it

Do each on a copy, or revert after.

1. **Deliver at once.** In `EventBus.publish`, delete the check that returns while a delivery is running, so an event published by a listener is delivered at once, inside the first. `EventBusTest.anEventPublishedDuringDeliveryWaitsItsTurn` fails: `expected: <[one:a, two:a, one:b, two:b, one:c, two:c]> but was: <[one:a, one:b, two:b, one:c, two:c, two:a]>`. The second listener heard `a` last.
2. **A listener that throws.** In `publish`, add `break;` after `onError.accept(e);`, so one failing listener ends the delivery. `aListenerThatThrowsDoesNotStopTheOthers` fails: `expected: <[first:a, third:a, first:b, third:b]> but was: <[first:a, first:b]>`.
3. **The wrong order.** In `build`, wrap the rate limiter outside quiet hours. `NotifierTest.aHeldMessageTakesNoRateLimitToken` fails: `expected: <notifications.Result.Held> but was: <notifications.Result.Dropped>`, because the first message, held for the night, took the only token.
4. **A day of 24 hours.** In your quiet-hours decorator, compute the end as today's end plus 24 hours when it's already past. Two tests fail. `quietHoursEndAtSevenLocalTimeAcrossTheClockChange` shows `expected: <Held[until=2027-03-14T11:00:00Z]> but was: <Held[until=2027-03-14T12:00:00Z]>`, an hour late, because that night the clocks went forward. `quietHoursEndOnTimeOnTheNightsTheClocksChange` shows `tomorrow's end is the jump too, not 03:30 ==> expected: <Held[until=2027-03-14T07:00:00Z]> but was: <Held[until=2027-03-14T07:30:00Z]>`: 02:30 never happens that night, and a day later is 03:30.

## Check

**1. When is a `switch` over a sealed type better than a strategy, and when is it worse?**

<details><summary>Answer</summary>

When the set of kinds is closed and stable, and many operations read it, as with `Result`: a new operation is a new `switch`, and the compiler checks it handles every kind. When kinds are added often and one place uses them, as with channels, a strategy is better: a new kind is a new class, and no `switch` anywhere needs an edit.

</details>

**2. The `EventBus` queues an event published during a delivery instead of delivering it at once. What goes wrong with delivering it at once?**

<details><summary>Answer</summary>

The new event reaches every listener before the listeners after the current one have heard the first event, so two listeners see the same two events in different orders. A listener that keeps state, such as "the latest status", can end on the wrong one. Queuing keeps one order for everyone. The DOM's `dispatchEvent` makes the other choice and delivers at once; the bus behaves like a page that posts each event with `queueMicrotask`.

</details>

**3. Why does the rate limiter sit outside the retry decorator, and not inside it?**

<details><summary>Answer</summary>

Each call through the rate limiter takes a token. Outside the retries, one message takes one token however many attempts it needs. Inside, every attempt takes one, so a flaky provider can use a user's whole allowance on a single message.

</details>

**4. What does the builder give you that a constructor with every parameter doesn't?**

<details><summary>Answer</summary>

Names at the call site, and building in steps. `retry(3, Duration.ofMillis(100))` says what 3 means, where `new Notifier(email, null, null, 3, null, ...)` doesn't, and an option you don't want is simply left out. A constructor could also fix the decorator order and check its arguments; the builder does both too, so a bad option fails when it's set, and a missing channel fails at `build`, each with a clear message.

</details>

**5. Name two costs of the observer pattern that you'd mention in a design review.**

<details><summary>Answer</summary>

Hidden control flow: reading the code that publishes, you can't see what happens next, so debugging means finding every subscriber. Lifetime: a listener nobody closes keeps its objects alive, the lapsed-listener leak. A third: synchronous listeners run on the publisher's time, so one slow listener slows every publish.

</details>

## Hard problems

**1. A digest.** Some users want one email an hour instead of one per comment. Write a decorator that collects normal messages per user and sends them as one digest per hour, through the same chain, and urgent messages at once.

Done when a test shows ten comments in an hour become one email listing all ten, an urgent message still goes out at once, and you can say where the decorator sits in the order and why.

<details><summary>Answer</summary>

Outside quiet hours and the rate limit: the digest is one message to the layers inside, so it takes one token, and quiet hours can hold the digest itself. It needs a clock-driven flush, which a decorator can't do from `send` alone: give it a `flush(now)` method a scheduler calls, as Chapter 32's dispatcher had a sweeper.

</details>

**2. Fallback channels as a chain of responsibility.** When push fails, try SMS; when SMS fails, try email. Write it as a chain: each link handles the message or passes it to the next.

Done when a push failure that's retryable falls through to SMS only after the retries, a permanent failure falls through at once, and adding a fourth channel is one line in the builder.

**3. A bus that doesn't block the publisher.** Make `EventBus` deliver on an executor, so a slow listener doesn't slow `publish`, and keep the per-listener order.

Done when a test with a listener that sleeps 100 ms shows `publish` returning in under 10 ms, every listener still hears events in publish order, and you can explain what you gave up. Chapter 58 builds the executor's insides.

<details><summary>Answer</summary>

Speed costs more than it seems. The publisher no longer knows when delivery finished, and events no longer reach every listener before the next one starts, the bus's third rule. Listeners and `onError` now run on other threads, so any state they share needs a lock, including the notifier's plain maps. The queues grow without limit when a listener falls behind, and events still queued at shutdown are lost unless you drain them. A listener closed while its events wait must be checked when each one runs. Keeping order per listener needs one queue per listener, or a single-threaded executor per listener, not one shared pool.

</details>

**4. A visitor, then without it.** Write a `ResultVisitor<T>` with one method per kind of `Result`, and an `accept` method on each record. Then delete both and write the same thing as a `switch` over the sealed interface.

Done when both versions pass the same tests and you can say what Java 21 changed for this pattern.

**5. The interview version.** Do AlgoMaster's [Design Notification System](https://algomaster.io/learn/low-level-design/design-notification-system) in 60 minutes, from a blank folder, then compare your design with this lab's.

Done when you have code and a class diagram, and a list of the decisions that differ from the lab's, each with the reason.

## Write-up

Write `notes/ch57.md`: for each of the four patterns, one sentence on the change it made cheap in the lab and one on what it cost; the decorator order you'd defend in a review; and how long Step 5 took you.

## At work

Find a pattern in your team's code and judge it: a factory, a strategy, an observer or a decorator. Does the change it makes cheap actually happen? Write that up in a short review comment or doc, and log the kind of review and the role of who read it in `notes/work-log.md`, in general terms.
