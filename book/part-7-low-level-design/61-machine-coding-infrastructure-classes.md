# 61 · Machine coding: infrastructure classes

The last round of Part VII: the small classes every service leans on, built to be shared by many threads. You'll build a rate limiter, a logger, pub-sub and a task scheduler, 90 minutes each, then sit a mock interview on a problem you haven't seen.

## Two weeks, four rounds and a mock

This chapter takes weeks 84 and 85, 12 to 16 hours. A fair split: in week 84, the lesson, the rate limiter and the logger; in week 85, pub-sub, the scheduler, the reading and the mock interview. Each round works as in Chapters 59 and 60: a spec in a facade's Javadoc, a 90-minute timer, a sealed follow-up for 30 minutes, then the rubric.

These four aren't products: they're the plumbing inside products. That changes what an interviewer looks for. Nobody asks whether a logger's classes model the domain well. They ask what happens when a thousand threads log at once, when the disk falls behind, and when the program exits with lines still queued. Every build here is used from many threads. Three hand work to a queue that another thread empties, and two of them, the logger and the scheduler, own that thread and must start, feed and stop it cleanly.

Two of the four echo earlier chapters. Chapter 27 limited requests across three app copies with Lua scripts in Redis; here the limiter is a class inside one process, and its lock is yours to choose. Chapter 58 built a bounded queue and a pool of workers; here three builds hand work to a thread through a queue like that one.

## The shape they share: a queue and a worker

A frontend engineer knows this shape from the event loop: callers put work in a queue and return at once, and one loop takes the work out and runs it. Three of the four builds are that shape, each with a different queue:

| Build | What a caller hands over | The queue | Who takes from it | When it's full | How it stops |
| --- | --- | --- | --- | --- | --- |
| The logger's async appender | A finished line | One bounded queue, first in first out | Its own writer thread | The caller waits | A stop marker queued behind the last line, then a join |
| Pub-sub | A message, for each subscriber of its topic | One mailbox per subscriber | A task on a shared executor, one per subscriber at a time | Never: mailboxes grow (a Hard problem bounds them) | The subscriber cancels; the executor belongs to the caller |
| The scheduler | A task and when it's due | One priority queue, earliest due first | Its own worker threads, each waiting for the earliest task | Never: tasks wait for their time | `shutdown` runs one-shot tasks when due and cancels periodic ones; `shutdownNow` cancels what waits and interrupts what runs |

![Three of the four builds hand work to a queue that another thread empties](../images/ch61-queue-worker.png)

The same five questions decide each design:

1. **What happens when the queue is full?** There are three answers: make the caller wait (backpressure), drop something (and say so), or let the queue grow (and risk running out of memory). Each is right somewhere. A logger that waits slows every request when the disk is slow, which is why Logback's AsyncAppender, by default, drops TRACE, DEBUG and INFO events once its queue is 80% full.
2. **What is the order?** One queue and one worker keep the order the queue got. Two workers on one queue don't keep any order: that's why pub-sub gives each subscriber its own mailbox and lets only one task drain it at a time.
3. **What is captured on the caller's thread?** Everything that belongs to the moment of the call: the time, the thread's name, the request's id. A logger that formats its line on the writer thread prints the writer's name and the time of writing, which can be seconds late.
4. **How does it stop?** A worker blocked on an empty queue needs to be woken and told to finish. Two ways: queue a stop marker (a "poison pill") behind the last real item, so everything before it is done first; or set a flag and interrupt the worker. The marker keeps the order; the interrupt is faster but needs care, as Chapter 58's pool showed.
5. **Does its thread keep the program alive?** A JVM exits when only daemon threads are left. A worker that isn't a daemon, blocked forever on an empty queue, keeps the program running after `main` returns. A daemon worker doesn't, but then lines still queued at exit are lost, unless a shutdown hook (`Runtime.addShutdownHook`), which the JVM runs as it exits, empties the queue first. The logger does both.

## Rate limiting in one process

Chapter 27 compared the ways to limit a rate. They hold in one process too, with different costs:

| Algorithm | Keeps per key | Allows | Pros | Cons |
| --- | --- | --- | --- | --- |
| Fixed window | A count and the window's start | Up to twice the limit across a window boundary | Tiny and simple | The boundary burst |
| Sliding log | The time of each request in the window | Never more than the limit in any window | Exact | Memory grows with the limit: 1,000 an hour is up to 1,000 times per key |
| Sliding window counter | Two counts | About the limit, estimated from two windows | Small, nearly exact | An estimate; Chapter 27 built it |
| Token bucket | A level and a time | Bursts up to the capacity, then the refill rate | Small; bursts are a feature for clients that batch | A full bucket allows a burst right after a quiet spell |

The lab builds the token bucket and the sliding log (the factory calls it `slidingWindow`) behind one interface, `RateLimiter`, made by a factory, `RateLimiters`. Each keeps its state per key in a `ConcurrentHashMap`, and guards each key's state with that key's own lock. Two callers on one key wait for each other; callers on different keys never do.

Set to the same 10 a second, the two still differ right after a burst. Move **The burst** from 0 to 10, and count what each lets through in the grey band. The marks are Chapter 27's.

![Both limit to 10 a second, but the bucket lets a burst in on top](../images/ch61-burst-on-top.png)

*[Click here to play with this interaction](../assets/ch61-burst-on-top/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a0dd080a-425e).*

**Exact arithmetic.** A token bucket refills continuously: 10 a second is a tenth of a token every 10 ms. Doubles drift, and a drifting limiter lets a request through that it shouldn't, or refuses one it should take. Keep tokens in billionths of a token, a `long`: a second at 10 a second adds 10 billion billionths, and a nanosecond adds 10. Then cap the refill before multiplying: idle nanoseconds times the rate overflows a `long` after about 106 days at 1,000 a second.

**An injected clock.** The tests move a clock by hand, so every refill and every window is checked to the nanosecond. Production passes `Clock.systemUTC()`, which can step back when the machine's time is corrected. A step back must give nobody extra requests: the limiter counts it as no time, and lets time count again only once the clock passes the latest time it saw.

## Time inside a scheduler

A scheduler runs tasks later, or again and again. Java has one, `ScheduledThreadPoolExecutor`; the lab builds a small one, and Java's older `Timer` shows what to avoid. Its documentation says a single background thread runs every task, one after another, and that this thread doesn't run as a daemon by default. Worse, a task that throws ends that thread: a check in the sandbox scheduled a task that threw, and the next `schedule` call failed with "Timer already cancelled."

The lab's scheduler is a priority queue ordered by when each task is due, and a few worker threads. Each worker loops:

1. Under the scheduler's lock, look at the earliest task.
2. If there is none, wait on a condition until something is added.
3. If it isn't due yet, wait on the condition until it is, with `awaitNanos`.
4. If it's due, take it, let go of the lock, run it, then take the lock back, and put a periodic task back in the queue with its next time.

Step 3 hides the classic bug. A worker waiting 30 seconds for the earliest task must wake when a task due in 100 ms arrives, so adding a task that becomes the earliest signals the condition. Three more details matter:

- **Measure delays with `System.nanoTime`**, which only moves forward, never with the wall clock, which can step. A task due in five minutes stays due in five minutes when the machine's clock jumps an hour.
- **Break ties by the order scheduled.** Two tasks due at the same nanosecond, which happens on a coarse clock, run first come first served: a sequence number is the second key of the queue's order.
- **Catch what a task throws.** A throw must never end a worker. A periodic task that throws stops for good, as Java's does: its documentation says "subsequent executions are suppressed".

Periodic tasks come in two kinds, and interviewers ask for the difference:

| Kind | Next run due | When a run overruns | Use it for |
| --- | --- | --- | --- |
| Fixed rate | The previous run's due time plus the period | Late runs start at once, back to back, until the schedule catches up; runs never overlap | Work tied to the clock: a metric every minute, on the minute |
| Fixed delay | The previous run's end plus the delay | The next run simply starts later | Work that must rest between runs: polling a slow service, retrying |

Here every run takes 10 ms, except the first. Move **The first run**, and watch where the next ones start. Fixed delay is your `setTimeout` that sets the next one when it ends.

![After a slow run, fixed rate catches up and fixed delay just moves on](../images/ch61-two-schedules.png)

*[Click here to play with this interaction](../assets/ch61-two-schedules/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a0dd080a-425e).*

## Pub-sub in one process

Chapters 26 and 32 sent events between processes through Redis Streams and Kafka, which store every event and let a consumer catch up. In-process pub-sub stores nothing: a message reaches whoever is subscribed when it's published, and is gone. Redis's own pub-sub works this way across processes, and it has to handle a slow subscriber too. Its documentation says that by default a pub-sub client's output buffer has a hard limit of 32 MB, and a soft one of 8 MB for 60 seconds, beyond which Redis closes the connection.

The lab's broker gives each subscriber a mailbox, and runs its handler on an executor the caller provides. Three rules shape the design:

- **One drain per subscriber at a time.** A subscriber's handler must never run on two threads at once, or its messages would arrive out of order. A flag, set with compare-and-set, says whether a task to drain this mailbox is queued or running. Publishing adds to the mailbox, and starts a drain only if the flag was clear. When a drain finds the mailbox empty, it clears the flag and then looks once more, because a message added in between saw the flag still set and started nothing. If a message is there, it starts a drain only through the same compare-and-set, since a publisher may already have started one.

  In the picture, m1 and m2 are messages, and a drain is the task that empties this mailbox. Step through **It just stops** with **Back** and **Next**: each thread follows its rule, and by step 5 m2 is stranded. Then try **It looks once more**.

  ![A message can land after the last look and before the flag is cleared](../images/ch61-stranded-message.png)

  *[Click here to play with this interaction](../assets/ch61-stranded-message/index.html) (open it from your clone: GitHub shows only its code), or use the [living book](https://claude.ai/artifact/8LTDKS2xnao4NF5AKkf3qD#a0dd080a-425e).*
- **One order per topic.** Two threads publishing to one topic at once must not leave two subscribers with different orders. Publishing holds the topic's lock while it adds the message to every subscriber's mailbox. Adding never waits for a handler, so the lock is held for microseconds.
- **Cancel means stop.** Once `cancel` is called, no new handler call may start, and `cancel` returns only when a call in progress has ended. The reference sets a `volatile` flag first, then takes the lock that each handler call holds. Setting the flag inside the lock instead fails: a delivery thread that just finished a call can take the lock again first, and start one more.

## What the lab builds

Four builds, each with its follow-up, then a mock interview:

- **A rate limiter.** A token bucket and a sliding log behind one interface, per key, exact to the nanosecond, safe for many threads. **The follow-up** is sealed in `followup/`.
- **A logger.** Loggers by dotted name with levels inherited from the nearest name above, formatted lines, appenders, an asynchronous appender on a bounded queue, and nothing lost when the program ends. **The follow-up** is sealed in `followup/`.
- **Pub-sub.** Topics, subscribers whose handlers run on an executor, one order per topic, a slow subscriber that holds up no other, and canceling. **The follow-up** is sealed in `followup/`.
- **A task scheduler.** Delayed, fixed-rate and fixed-delay tasks on worker threads, canceling, and two ways to shut down. **The follow-up** is sealed in `followup/`.
- **A mock interview.** One of three sealed problems, with Claude, a peer, or yourself as the interviewer, scored with the rubric.

## Read alongside

**Core, these two weeks:**

- **AlgoMaster** Low Level Design: [Rate Limiter](https://algomaster.io/learn/low-level-design/design-rate-limiter), [Design Logging Framework](https://algomaster.io/learn/low-level-design/design-logging-framework), [Design Pub Sub System](https://algomaster.io/learn/low-level-design/design-pub-sub) and [Design a Task Scheduler](https://algomaster.io/learn/low-level-design/design-task-scheduler), each after its build; and [How to Approach Machine Coding Interviews](https://algomaster.io/learn/low-level-design/machine-coding-approach) before the mock.
- **AlgoMaster** Concurrency Interview: [Design Thread-Safe Rate Limiter](https://algomaster.io/learn/concurrency-interview/design-thread-safe-rate-limiter), [Design Multithreaded Pub-Sub System](https://algomaster.io/learn/concurrency-interview/design-multithreaded-pub-sub-system) and [Design Task Scheduler with Dependencies](https://algomaster.io/learn/concurrency-interview/design-task-scheduler-with-dependencies), the last after the scheduler's follow-up.
- **Free:** Java's [ScheduledThreadPoolExecutor](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ScheduledThreadPoolExecutor.html) and [DelayQueue](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/DelayQueue.html), and Logback's [Appenders: Async and Sifting](https://logback.qos.ch/manual/appenders-async-sift.html), on what a real asynchronous appender drops and when.

**Go deeper:**

- **Jordan has no life:** [Design An Air Traffic Controller](https://www.youtube.com/watch?v=1chGrWLoK5E), from the Low Level Design playlist, one more problem to try against a timer; and [Design a Rate Limiter](https://www.youtube.com/watch?v=VzW41m4USGs), the distributed version, beside Chapter 27.
- **Free:** Guava's [RateLimiter](https://guava.dev/releases/snapshot-jre/api/docs/com/google/common/util/concurrent/RateLimiter.html), a token bucket whose `acquire` waits for a permit, where this lab's refuses. Netty's [HashedWheelTimer](https://netty.io/4.1/api/io/netty/util/HashedWheelTimer.html), and George Varghese and Tony Lauck's [Hashed and Hierarchical Timing Wheels](http://www.cs.columbia.edu/~nahum/w6998/papers/sosp87-timing-wheels.pdf), the paper behind it (Hard problem 3). Redis's [Pub/Sub](https://redis.io/docs/latest/develop/pubsub/) and [client handling](https://redis.io/docs/latest/develop/reference/clients/), on its output buffer limits. Java's [Runtime](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Runtime.html), for `addShutdownHook`, and Refactoring.Guru's [Observer](https://refactoring.guru/design-patterns/observer).

## Lab

This lab stands alone. From the repo root:

```bash
cd labs/ch61-infrastructure
mvn test
```

All 45 tests fail: 9 for the rate limiter, 11 for the logger, 12 for pub-sub and 13 for the scheduler. Each build is one package, `ratelimit`, `logging`, `pubsub` and `scheduler`, with its facade, a few given types and its tests. The follow-ups wait in `followup/` with a sealed spec each, the mock interview in `mock/`, and `rubric.md` holds the rubric, as in Chapters 59 and 60. The starter's messages number the work in steps: Steps 1 and 2 are the rate limiter and its follow-up, 3 and 4 the logger, 5 and 6 pub-sub, 7 and 8 the scheduler, and Step 9 the mock. Work on a branch, and commit before each follow-up:

```bash
git switch -c ch61
```

Each concurrent build has a race check, `theRaceCheckFindsNothingUnordered`: the one Chapters 58 and 60 use, in `src/test/java/racecheck/`, shared by all four packages. It rewrites your classes as they load, calls them from two threads, and fails with the field or collection and the two methods if nothing orders their accesses. A thread-safe collection orders what goes through it, code it calls back (a `compute` function, a `getDelay`) included. The files are complete; you don't edit them.

### Step 1: the rate limiter (90 minutes)

Start the timer. The spec, the facade you start from:

```java
package ratelimit;

import java.time.Duration;
import java.time.InstantSource;

/**
 * Makes rate limiters. Each keeps a separate allowance per key (a user, an IP address), and each is
 * safe from many threads at once: however calls interleave, it never lets more requests through
 * than its rule allows. A null key throws {@link IllegalArgumentException}, as does any bad
 * argument here. Both read time from {@code clock}, and a clock that steps back counts as no time:
 * time counts again only once the clock passes the latest time the limiter has seen.
 */
public final class RateLimiters {
    private RateLimiters() {
    }

    /**
     * A token bucket per key. A key's bucket starts full, with {@code capacity} tokens, and refills
     * continuously at {@code refillPerSecond} tokens a second, never past {@code capacity}: half a
     * second at 10 a second adds 5, and a hundredth of a second adds a tenth of one. A request takes
     * one whole token, if there is one. Both numbers are at least 1.
     */
    public static RateLimiter tokenBucket(int capacity, int refillPerSecond, InstantSource clock) {
        throw new UnsupportedOperationException("tokenBucket: not written yet (Step 1)");
    }

    /**
     * A sliding window per key: a request goes if fewer than {@code limit} requests for its key went
     * in the {@code window} before it. A request that went at time t counts until t + window, and
     * not at that moment. A refused request doesn't count. {@code limit} is at least 1 and
     * {@code window} is longer than zero.
     */
    public static RateLimiter slidingWindow(int limit, Duration window, InstantSource clock) {
        throw new UnsupportedOperationException("slidingWindow: not written yet (Step 1)");
    }
}
```

And the given interface:

```java
package ratelimit;

/** Decides, per key, whether one more request may go now. Safe to call from many threads at once. */
public interface RateLimiter {
    /** True if a request for {@code key} may go now, which uses up one permit; false if not. */
    boolean tryAcquire(String key);
}
```

Run its tests with `mvn test -Dtest='ratelimit/*'`. A fair pace: by minute 30, a token bucket for one thread; by minute 60, the sliding log; by minute 90, a clock that steps back, exact fractions, and `manyThreadsNeverGetMoreThanTheRuleAllows`, which sends 16 threads at a stopped clock and counts every grant. When all 9 pass, 9 of the 45 tests pass.

<details><summary>Hint 1: billionths of a token</summary>

Keep the level as a `long` of billionths, so a whole token is 1,000,000,000. In billionths, the refill for `elapsed` nanoseconds at `rate` a second is `elapsed * rate`, exactly. Before multiplying, check whether the bucket would be full anyway: if `elapsed` is at least the room left divided by the rate, rounded up, set it full.

</details>

<details><summary>Hint 2: one lock per key</summary>

`ConcurrentHashMap.computeIfAbsent` makes each key's state once, safely. Then lock that state, with `synchronized` on it, for the whole read, refill, check and take. Keep the latest time seen in the state too, for a clock that steps back.

</details>

### Step 2: the rate limiter's follow-up (30 minutes)

Commit, then open the sealed spec:

```bash
git add -A
git commit -m "rate limiter core"
cat followup/ratelimit.md
```

When `RateLimiterFollowUpTest` passes, 13 of the 49 tests pass. Run `git add -A`, then `git diff --stat HEAD`, note what the twist touched, and score the rubric for the rate limiter.

### Step 3: the logger (90 minutes)

Start a new timer. The spec:

```java
package logging;

import java.time.InstantSource;

/**
 * Loggers, levels and appenders, safe for many threads at once.
 *
 * <p><b>Loggers.</b> {@link #logger} returns the logger with that name, the same object every time.
 * A name is a path of parts joined by dots, such as "app.db.pool"; "" is the root.
 *
 * <p><b>Levels.</b> A logger's level is the one set for its own name or, failing that, for the
 * nearest name above it: for "app.db.pool", "app.db", then "app", then the root "". The root's level
 * is INFO until set. A line is written if its level is at or above its logger's. {@link #setLevel}
 * takes effect at once, for every logger, those already made included, on every thread.
 *
 * <p><b>Lines.</b> A line is {@code <time> <LEVEL> [<thread>] <logger> - <message>}: the clock's
 * time as {@link java.time.Instant#toString}, the level followed by spaces to make 5 characters, the name
 * of the thread that logged, the logger's name, and the message with each "{}" replaced by the next
 * argument, as {@link String#valueOf}, the argument's text taken as it is (a "{}" or a "$" in an
 * argument is just text). Arguments left over are ignored, and a "{}" with no argument left stays as
 * it is. The time and the thread are those of the call to log.
 *
 * <p><b>Appenders.</b> Every line written goes to every appender added, in the order added. Lines
 * reach every appender in the same order, and one thread's lines in the order it logged them.
 * Logging never calls one appender from two threads at once, so an appender needn't be safe for
 * threads.
 *
 * <p><b>Asynchronous appenders.</b> {@link #async} wraps an appender: its {@code append} puts the
 * line in a queue that holds {@code capacity} lines and returns, and a thread of its own takes lines
 * from the queue and appends them to the target, in order. When the queue is full, {@code append}
 * waits for room; a caller interrupted while it waits still has its line queued, and returns with
 * its interrupt flag set. If the target throws, the line is lost, the failure is printed to
 * {@link System#err}, and the next lines go on. Its thread never keeps the JVM from exiting.
 *
 * <p><b>Closing.</b> {@link #close} writes every line logged before it to every appender, waiting
 * for asynchronous appenders to empty their queues, then closes every appender once (an
 * asynchronous one closes its target), and returns. Lines logged after close are dropped. Closing
 * twice does nothing. If the JVM shuts down first, logging closes itself (a shutdown hook), so a
 * program that ends without calling close loses no line; close removes that hook, so nothing keeps
 * a closed Logging alive.
 *
 * <p>A null clock, name, level, appender or message, or a capacity below 1, throws
 * {@link IllegalArgumentException}.
 */
public final class Logging implements AutoCloseable {
    // Step 3: add your own fields here.

    /** Logging whose lines take their time from {@code clock}. */
    public Logging(InstantSource clock) {
        throw new UnsupportedOperationException("Logging: not written yet (Step 3)");
    }

    /** The logger named {@code name}, the same object every time. */
    public Logger logger(String name) {
        throw new UnsupportedOperationException("logger: not written yet (Step 3)");
    }

    /** Sets the level for {@code name} and every name below it that has none of its own. */
    public void setLevel(String name, Level level) {
        throw new UnsupportedOperationException("setLevel: not written yet (Step 3)");
    }

    /** Adds an appender: every line written from now on goes to it. */
    public void addAppender(Appender appender) {
        throw new UnsupportedOperationException("addAppender: not written yet (Step 3)");
    }

    /** An appender that queues up to {@code capacity} lines and writes them to {@code target} on a thread of its own. */
    public static Appender async(Appender target, int capacity) {
        throw new UnsupportedOperationException("async: not written yet (Step 3)");
    }

    /** Writes everything logged so far, closes every appender, and drops whatever is logged later. */
    @Override
    public void close() {
        throw new UnsupportedOperationException("close: not written yet (Step 3)");
    }
    // Step 3: add your own methods and classes as you need them.
}
```

The given types:

```java
package logging;

/** How serious a line is, least first. */
public enum Level {
    DEBUG, INFO, WARN, ERROR
}
```

```java
package logging;

/** Where finished lines go: a file, the console, a test's list. */
public interface Appender {
    /** Writes one finished line, logged at {@code level}. */
    void append(Level level, String line);

    /** Called once, when logging closes: write anything buffered and let go of resources. */
    default void close() {
    }
}
```

```java
package logging;

/** What code logs through, one per name: {@code logging.logger("app.db").info("user {} signed in", id)}. */
public interface Logger {
    /** The name this logger was asked for, such as "app.db". */
    String name();

    /** Whether a line at {@code level} would be written now. */
    boolean isEnabled(Level level);

    /** Writes {@code message} at {@code level}, with each "{}" replaced by the next argument. */
    void log(Level level, String message, Object... args);

    default void debug(String message, Object... args) {
        log(Level.DEBUG, message, args);
    }

    default void info(String message, Object... args) {
        log(Level.INFO, message, args);
    }

    default void warn(String message, Object... args) {
        log(Level.WARN, message, args);
    }

    default void error(String message, Object... args) {
        log(Level.ERROR, message, args);
    }
}
```

Run its tests with `mvn test -Dtest='logging/*'`. A fair pace: by minute 30, formatted lines and levels by name; by minute 60, the asynchronous appender; by minute 90, closing, and `aProgramThatEndsWithoutClosingLosesNoLine`. That test starts a second JVM, `ExitMain`, which logs 300 lines through a slow asynchronous appender and returns from `main` without closing anything. The test fails if that JVM doesn't exit within 30 seconds, or if any line is missing. When all 11 pass, 24 of the 49 tests pass.

<details><summary>Hint 1: format on the caller's thread</summary>

Build the whole line in the logger's `log` method, before any appender sees it: the clock's time and `Thread.currentThread().getName()` are only right there. The asynchronous appender then queues a finished string, with its level.

</details>

<details><summary>Hint 2: stopping the writer</summary>

Use an `ArrayBlockingQueue`, the JDK's version of Chapter 58's `BoundedQueue`, or copy yours in. Give the writer thread a marker to stop at: an entry no real line can be, put on the queue by `close`. Everything queued before it is written first. Then `join` the writer, and only then close the target. Make the writer a daemon (`setDaemon(true)` before `start`), and register a shutdown hook that calls `close`. Inside the hook, `removeShutdownHook` throws `IllegalStateException`, since the JVM is already shutting down: when `close` runs on the hook's own thread, skip removing it, and remove it only after the lines are written.

</details>

### Step 4: the logger's follow-up (30 minutes)

Commit, then open `followup/logging.md`. When its test passes, 28 of the 53 tests pass. Run `git add -A` and `git diff --stat HEAD`, note what the twist touched, and score the rubric for the logger.

### Step 5: pub-sub (90 minutes)

Start a new timer. The spec:

```java
package pubsub;

import java.util.concurrent.Executor;
import java.util.function.Consumer;

/**
 * Topics and subscribers inside one process, safe for many threads at once.
 *
 * <p><b>Topics.</b> A topic is a name made of parts joined by dots, each part one or more of the
 * ASCII letters (A to Z, a to z), digits, hyphens and underscores, such as "orders.created".
 *
 * <p><b>Subscribing.</b> {@link #subscribe} adds a subscriber with its handler. Every message
 * published to the topic after subscribe returns reaches the handler; none published before
 * subscribe was called does.
 *
 * <p><b>Delivering.</b> {@link #publish} hands the message to each of the topic's subscribers and
 * returns without waiting for any handler: handlers run on the executor given to the broker, never on
 * the publisher's thread. For each subscriber:
 * <ul>
 *   <li>its handler is never called from two threads at once;</li>
 *   <li>it gets its topic's messages in the order they were published, and every subscriber of a
 *       topic gets them in the same order, even when many threads publish at once;</li>
 *   <li>a handler that is slow, or never returns, delays no other subscriber, as long as the
 *       executor has a thread free;</li>
 *   <li>a handler that throws an exception still gets the messages after, and the exception stops
 *       at the broker: the executor never sees it.</li>
 * </ul>
 *
 * <p><b>Canceling.</b> Once {@link Subscription#cancel} is called, no new call to the handler
 * starts, and cancel returns only when a call in progress has ended. Called from inside the handler,
 * cancel returns at once, and that call is the last. Canceling twice does nothing. Once cancel and
 * any call in progress have ended, the broker holds no reference to the handler.
 *
 * <p><b>An executor that refuses.</b> If the executor throws when given a task (a
 * RejectedExecutionException, say), publish still hands the message to every subscriber, then
 * throws what the executor threw. The messages wait, and go out, in order, once the executor takes a
 * later task, which the next publish to that subscriber asks for.
 *
 * <p>A null executor, topic, handler or message, or a topic that isn't a name as above, throws
 * {@link IllegalArgumentException}. The broker never shuts the executor down.
 */
public final class Broker {
    // Step 5: add your own fields here.

    /** A broker that runs handlers on {@code executor}. */
    public Broker(Executor executor) {
        throw new UnsupportedOperationException("Broker: not written yet (Step 5)");
    }

    /** Subscribes {@code handler} to {@code topic}. */
    public Subscription subscribe(String topic, Consumer<String> handler) {
        throw new UnsupportedOperationException("subscribe: not written yet (Step 5)");
    }

    /** Hands {@code message} to every subscriber of {@code topic}, and returns without waiting for them. */
    public void publish(String topic, String message) {
        throw new UnsupportedOperationException("publish: not written yet (Step 5)");
    }
    // Step 5: add your own methods and classes as you need them.
}
```

The given interface:

```java
package pubsub;

/** What subscribe returns. */
public interface Subscription {
    /** Ends the subscription: see {@link Broker} for exactly when its handler stops being called. */
    void cancel();
}
```

Run its tests with `mvn test -Dtest='pubsub/*'`. A fair pace: by minute 30, delivery on the executor to the right subscribers; by minute 60, order, one call at a time and a slow subscriber; by minute 90, a handler that throws, and canceling. `aMessagePublishedAsADeliveryEndsStillArrives` loads your classes rewritten, as the race check does, and makes the delivery threads pause at random, so a message often lands just as a delivery finds its mailbox empty. When all 12 pass, 40 of the 53 tests pass.

<details><summary>Hint 1: a mailbox and a flag</summary>

Give each subscriber a `ConcurrentLinkedQueue` and an `AtomicBoolean` that says a drain is queued or running. `publish` adds, then starts a drain only if `compareAndSet(false, true)` succeeds. The drain takes messages until the queue is empty, clears the flag in a `finally`, and looks once more: if a message is there, it starts a drain through the same `compareAndSet`, never directly, since a publisher may have started one already.

</details>

<details><summary>Hint 2: what cancel waits for</summary>

Hold a lock around each handler call, and check a `volatile` canceled flag inside it before calling. `cancel` sets the flag first, then takes and releases the same lock: that waits out a call in progress. A `ReentrantLock` lets a handler cancel itself.

</details>

### Step 6: pub-sub's follow-up (30 minutes)

Commit, then open `followup/pubsub.md`. When its test passes, 44 of the 57 tests pass. Run `git add -A` and `git diff --stat HEAD`, note what the twist touched, and score the rubric for pub-sub.

### Step 7: the scheduler (90 minutes)

Start a new timer. The spec:

```java
package scheduler;

import java.time.Duration;
import java.util.concurrent.RejectedExecutionException;

/**
 * Runs tasks after a delay, or again and again, on worker threads of its own, as Java's
 * ScheduledThreadPoolExecutor does. Safe for many threads at once.
 *
 * <p><b>Time.</b> Delays are measured with {@link System#nanoTime}, from the call that schedules the
 * task. A task never starts before it's due, and starts as soon as a worker is free after that. Of
 * tasks due at the same moment, the one scheduled first starts first.
 *
 * <p><b>Kinds.</b> {@link #schedule} runs a task once. {@link #scheduleAtFixedRate} runs it again
 * and again: run k, counting from 0, is due {@code initialDelay + k * period} after the call. Runs of
 * one task never overlap: a run that ends after the next one is due makes the next start at once.
 * {@link #scheduleWithFixedDelay} runs it first after {@code initialDelay}, then each time
 * {@code delay} after the previous run ends.
 *
 * <p><b>Failures.</b> A run that throws, an {@link Error} included, never stops a worker, and an
 * interrupt a run leaves on its thread is cleared before the next. A periodic task whose run throws
 * is done, and never runs again.
 *
 * <p><b>Canceling.</b> {@link Task#cancel} stops a task. One that hasn't started leaves the queue at
 * once: {@link #pending} counts the tasks waiting to run, not runs in progress.
 *
 * <p><b>Shutting down.</b> After {@link #shutdown}, scheduling throws
 * {@link RejectedExecutionException}; one-shot tasks already scheduled still run when due, and
 * periodic tasks are canceled (a run in progress is the last). Once no task is left, the workers
 * end, idle ones included. {@link #shutdownNow} also
 * cancels every task waiting, interrupts runs in progress, and returns how many waiting tasks it
 * canceled.
 * {@link #awaitTermination} waits until every worker has ended, and returns whether they had.
 *
 * <p>A thread count below 1, a null action or duration, a negative delay, or a period or delay of
 * zero or less for a periodic task throws {@link IllegalArgumentException}.
 */
public final class Scheduler {
    // Step 7: add your own fields here.

    /** A scheduler with {@code threads} worker threads, started at once. */
    public Scheduler(int threads) {
        throw new UnsupportedOperationException("Scheduler: not written yet (Step 7)");
    }

    /** Runs {@code action} once, {@code delay} from now. */
    public Task schedule(Runnable action, Duration delay) {
        throw new UnsupportedOperationException("schedule: not written yet (Step 7)");
    }

    /** Runs {@code action} at {@code initialDelay}, then every {@code period} after that. */
    public Task scheduleAtFixedRate(Runnable action, Duration initialDelay, Duration period) {
        throw new UnsupportedOperationException("scheduleAtFixedRate: not written yet (Step 7)");
    }

    /** Runs {@code action} at {@code initialDelay}, then {@code delay} after each run ends. */
    public Task scheduleWithFixedDelay(Runnable action, Duration initialDelay, Duration delay) {
        throw new UnsupportedOperationException("scheduleWithFixedDelay: not written yet (Step 7)");
    }

    /** How many tasks are waiting to run. */
    public int pending() {
        throw new UnsupportedOperationException("pending: not written yet (Step 7)");
    }

    /** Refuses new tasks, cancels periodic ones, and lets one-shot tasks already scheduled run. */
    public void shutdown() {
        throw new UnsupportedOperationException("shutdown: not written yet (Step 7)");
    }

    /** Refuses new tasks, cancels every waiting task, interrupts runs in progress; returns how many it canceled. */
    public int shutdownNow() {
        throw new UnsupportedOperationException("shutdownNow: not written yet (Step 7)");
    }

    /** Waits up to {@code timeout} for every worker to end; true if they had. */
    public boolean awaitTermination(Duration timeout) throws InterruptedException {
        throw new UnsupportedOperationException("awaitTermination: not written yet (Step 7)");
    }
    // Step 7: add your own methods and classes as you need them.
}
```

The given interface:

```java
package scheduler;

/** A task the scheduler holds. */
public interface Task {
    /**
     * Stops the task: if it hasn't started, it never runs; if it's periodic, it never runs again; a
     * run in progress finishes. Returns false if the task was already done, true otherwise.
     */
    boolean cancel();

    /** True once the task will never run again: it ran (if one-shot), failed, or was canceled. */
    boolean isDone();
}
```

Run its tests with `mvn test -Dtest='scheduler/*'`. They run on real time, with `System.nanoTime`: a task that starts early fails, and one that starts late gets hundreds of milliseconds of slack, so a busy machine doesn't fail a correct scheduler. A fair pace: by minute 30, one-shot tasks in due order; by minute 60, both kinds of periodic task and canceling; by minute 90, failures and shutting down. When all 13 pass, all 57 tests pass.

<details><summary>Hint 1: one lock, two conditions</summary>

One `ReentrantLock` guards the queue and every task's state. Workers wait on one condition for work; `awaitTermination` waits on another for the workers to end. Signal the first whenever an added task becomes the earliest, and at shutdown.

</details>

<details><summary>Hint 2: a task's state</summary>

Give each task a state: waiting, running, done or canceled. `cancel` removes a waiting task from the queue, and marks a running one canceled, so the worker doesn't put it back after its run. `isDone` and `pending` read under the lock.

</details>

### Step 8: the scheduler's follow-up (30 minutes)

Commit, then open `followup/scheduler.md`. When its test passes, all 64 tests pass. Run `git add -A` and `git diff --stat HEAD` once more, and score the rubric for the scheduler.

### Step 9: the mock interview (90 minutes)

`mock/` holds three problems you haven't seen, sealed in files you open only when the round calls for them. Read `mock/README.md` first: it's safe, and it gives the round's minutes and three ways to run it. The default is Claude as the interviewer. You copy its prompt without reading it, paste it into a new chat, and say "ready":

```bash
pbcopy < mock/interviewer.md
```

You roll a number from 1 to 3, and the interviewer gives that problem's short opening and answers your questions from details only it has. At minute 65 it gives a follow-up. At the end it asks two probing questions and scores your design with the rubric, row by row, with evidence. With a peer, the peer reads `interviewer.md` instead. Alone, you roll a number and open only that problem's file, `prompt-N.md`, and its follow-up, `followup-N.md`, at minute 65. However you run it, score it before you look at anything else, then open `mock/after-N.md` for the reading on your problem. In a mock, score Correctness on your own tests and Time against the round's 65 and 20 minutes.

Build it in a new folder outside `labs/`, with a copy of this lab's `pom.xml`, and write your own tests: there are none in `mock/`, because the facade is yours to design.

## After the timer: one good design each

Read this after the builds.

### The rate limiter

`RateLimiters` checks arguments and makes one of two classes, `TokenBucket` or `SlidingWindow`, each a `RateLimiter`. Each keeps a `ConcurrentHashMap` from key to a small state object, a level and a time, or a deque of times, and locks that object with `synchronized` for each request. The bucket's level is in billionths; the window's deque holds the times of the requests that went, oldest first, and drops times that have left the window before it counts.

The follow-up added two files and changed three. The new files are `AllOf`, 43 lines of code, and an internal interface, `Combinable`, 9: a limiter's state for a key, a check that brings it up to the clock, a take, and a place in a lock order. Each limiter's `tryAcquire` split into those three, about 25 lines added and 6 removed in each, and the facade gained 9. `AllOf` locks every limiter's state for the key, in that one order shared by every `allOf`, so two that share limiters can't deadlock. It checks every one, so each sees the clock's time even after one refuses, then takes from all or none. The obvious alternative, taking from each in turn and giving a permit back when a later one refuses, looks simpler and is wrong. While a token is out, the bucket can refill to its capacity; giving the token back then makes one more than the bucket holds, and lets a request through that the rule refuses. The follow-up's test makes that happen on purpose.

### The logger

`Logging` keeps two concurrent maps, loggers by name and levels by name, and a list of appenders guarded by one lock, `writing`, that every line takes to reach the appenders. A `NamedLogger` finds its level on every call, walking up the dotted name, so `setLevel` reaches every logger at once. It formats the whole line before taking the lock. `AsyncAppender` wraps the target: an `ArrayBlockingQueue` of entries, a daemon writer thread, and `close`, which puts a stop entry behind the last line, joins the writer, then closes the target. `Logging`'s constructor registers a shutdown hook that calls `close`, and `close` removes it, so a closed `Logging` leaves nothing behind.

The follow-up changed two files and added none: 18 lines in and 6 out of `AsyncAppender`, and in `Logging` a 6-line factory method and one changed line. A DEBUG or INFO line now uses `offer`, which fails at once on a full queue, and counts the drop. Each queued entry carries the count of lines dropped since the entry before it, so the writer prints `[async] dropped 2 lines` in the place the lines went missing.

### Pub-sub

`Broker` keeps a `ConcurrentHashMap` from topic name to `Topic`, which holds its subscribers in a list and one lock. `Topic.publish` holds the lock while it hands the message to each subscriber. A `Subscriber` is the mailbox, the flag, the lock each handler call holds, and the canceled flag; it's also the `Runnable` the executor runs, and the `Subscription` the caller holds. A topic left with no subscribers retires: under its lock it marks itself retired and leaves the map, and a publisher or subscriber still holding it looks again, so the map holds only topics someone subscribes to.

The follow-up added `TopicPattern`, 30 lines, and changed three files, 31 lines in and 12 out between them. Wildcard subscribers live in one `CopyOnWriteArrayList` on the broker, and `Topic.publish` also offers the message to each that matches, still under the topic's lock. So a topic's messages reach plain and wildcard subscribers in one order. Publishing to a topic only wildcards match makes a `Topic` for that one publish, which retires again before publish returns, so the map doesn't grow with every topic ever published. Each `Subscriber` now takes a way to remove itself, instead of its `Topic`.

### The scheduler

`Scheduler` is one `ReentrantLock` with two conditions, a `PriorityQueue` of `Job`s, and its worker threads, daemons named `scheduler-1` and on. A `Job` is the task: its action, its due time in `nanoTime`, its period (0 for one-shot, positive for a fixed rate, negative for a fixed delay), a sequence number for ties, and a state. Every field changes under the lock. The worker loop is the four steps of the lesson, and `finished` decides what a run's end means: done, failed, canceled, or due again.

The follow-up was the largest of the four, and still mostly added code. `Scheduler` gained about 75 lines, mostly `scheduleAfter`, and `Job` 6. A job waiting for prerequisites is BLOCKED, counted in a set the queue doesn't hold, with a count of the prerequisites still to finish. When a one-shot task ends, it counts down each task waiting for it, and releases those that reach zero, all due at the same moment. When one fails or is canceled, it cancels them, down the chain.

## Break it

Do each on a copy, or revert after. The counts are with all four follow-ups in, all 64 tests.

1. **The writer thread isn't a daemon.** Remove `setDaemon(true)` from your asynchronous appender. One test fails, after waiting 30 seconds: `the JVM was still running 30 s after main returned: a thread that isn't a daemon keeps it alive. Is the writer thread a daemon?`.
2. **No wake for a new earliest task.** In the scheduler, stop signaling when an added task becomes the earliest. Nine to eleven tests fail, not one (11, 9 and 10 in three runs, as the timing decides whether a worker is already waiting when a task arrives): a worker waiting on an empty queue waits with no timeout, so it never wakes for any task. `aNewEarlierTaskWakesAWaitingWorker` shows `the worker waiting for a task due in 30 s never woke for one due in 100 ms ==> expected: <true> but was: <false>`.
3. **The canceled flag set under the lock.** In pub-sub's `cancel`, take the lock first, then set the flag. One test fails, in each of five runs: `round 0: message 2 was waiting when cancel was called: it must never arrive ==> expected: <[1]> but was: <[1, 2]>`. The delivery thread, done with message 1, takes the lock back before `cancel` gets it, and starts message 2.
4. **The refill before the cap.** In the token bucket, add `elapsed * rate` to the level, then cap it at the capacity. One test fails: `about 146 years at this rate: multiplied out, the refill overflows a long and wraps around to 7,919 billionths of a token ==> expected: <3> but was: <0>`.

## Check

**1. Why does the logger format a line on the caller's thread, when the writer thread could do it later, off the request's path?**

<details><summary>Answer</summary>

Because the line describes the moment of the call: its time, the thread that logged and, in real loggers, the request's context. The writer runs later, on its own thread, so it would print its own name and a later time. Formatting costs microseconds; a wrong time costs an hour of confusion in an incident.

</details>

**2. A token bucket of 10, refilling 10 a second, and a sliding log of 10 a second. A client sends 10 requests at 0.99 s and 10 at 1.01 s. What does each allow?**

<details><summary>Answer</summary>

The bucket, if it was full at 0.99 s, allows those 10; by 1.01 s it has refilled a fifth of a token, so it refuses the next 10. The log allows the first 10, and refuses the next 10, because all 20 fall within one second. Neither allows 20, which a fixed window starting at 1.0 s would.

</details>

**3. Why must the async appender's thread be a daemon, and what does that cost?**

<details><summary>Answer</summary>

A thread that isn't a daemon, blocked forever on an empty queue, keeps the JVM running after `main` returns: the program never exits. A daemon doesn't, but the JVM can then exit with lines still queued, and lose them. A shutdown hook that closes the appender, emptying the queue, pays that cost back.

</details>

**4. Pub-sub publishes under the topic's lock. Why doesn't one slow subscriber make every publisher wait?**

<details><summary>Answer</summary>

Because under the lock, publishing only adds the message to each subscriber's mailbox and maybe queues a drain task: neither waits for a handler. The handlers run later, on the executor, outside the lock. A slow handler fills its own mailbox, and that's the risk to plan for instead: memory, which Hard problem 4 bounds.

</details>

**5. You need to poll a slow partner API every 30 seconds, and to emit a metric every minute on the minute. Fixed rate or fixed delay for each?**

<details><summary>Answer</summary>

The poll: fixed delay. If one call takes 40 seconds, the next waits 30 seconds after it, instead of starting at once and piling onto a struggling service. The metric: fixed rate, so it stays on the minute: a run that starts late doesn't move the schedule, and the next is still due on the minute.

</details>

## Hard problems

**1. Idle keys.** The rate limiter keeps a state object for every key it has ever seen. Make a key whose bucket is full, or whose window is empty, cost no memory, without the race where one thread takes a token from a state object another thread is removing. `ConcurrentHashMap.compute` runs a function on one key atomically.

Done when a test that sends one request for each of a million keys, then moves the clock an hour, shows the map shrinks to almost nothing, and a stress test with eviction running still never lets more through than the rule allows.

<details><summary>Answer</summary>

Do the whole request inside `compute(key, (k, state) -> ...)`: the function refills, decides and returns the state. Since every access to one key goes through `compute`, no thread can hold a state object another has removed. A request never leaves its key idle, since it has just used it, so eviction needs a sweep: now and then, `computeIfPresent` on each key returns null for a bucket that has refilled to full or a window with no entries left, which removes it atomically.

</details>

**2. The sliding window counter.** Add Chapter 27's sliding window counter as a third `RateLimiter`: two counts per key, the current window's and the previous one's, weighted by how much of the previous window still overlaps. Measure how far it strays from the sliding log on random traffic.

Done when it passes the rate limiter's tests that don't demand exactness, and you have a table of its worst overshoot at three request patterns.

**3. A timing wheel.** Replace the scheduler's priority queue with a hashed timing wheel: an array of slots, each a list of tasks, and a hand that moves one slot per tick. Scheduling and canceling become constant time, and a task's time is rounded to the tick.

Done when your wheel passes the scheduler's core tests that allow the tick's rounding, and a benchmark schedules and cancels a million tasks with both designs, with the times compared.

<details><summary>Answer</summary>

A wheel of 512 slots at 10 ms covers 5.12 s; a task further out stores how many rounds it has left, and the hand decrements it each pass (Netty's `HashedWheelTimer` does this). Canceling marks the task and lets the hand skip it, or removes it from a doubly linked slot list. Scheduling moves from O(log n) to O(1), and canceling from O(n), the cost of removing from a priority queue, to O(1), plus a tick thread that wakes even with nothing due.

</details>

**4. Bounded mailboxes.** Give each pub-sub subscriber a limit of 1,000 queued messages, and choose what happens past it: drop the oldest, drop the newest, or cancel the subscriber and tell it why, as Redis does to a slow pub-sub client.

Done when a test with a subscriber that never returns shows memory stays bounded, the other subscribers get every message, and you can say which policy you'd ship for chat, for metrics and for a cache's invalidations.

<details><summary>Answer</summary>

Chat: cancel the slow subscriber and tell it why, as Redis does. Its client reconnects and catches up from stored history, as Chapter 31's clients sync, so no message is lost without anyone knowing. Metrics: drop the oldest, because a newer reading replaces an older one and a dashboard wants the latest. A cache's invalidations: never drop one, because a lost invalidation leaves a stale entry for good; cancel the subscriber, and have it clear its whole cache when it subscribes again.

</details>

**5. A second mock.** A week or more after Step 9, run the mock again on another of the three problems, the same way. Then try a problem from AlgoMaster's Low Level Design practice list that Part VII didn't build, timed, with your own facade and tests.

Done when both are scored with the rubric, with your times, and your write-up says which rows moved since the first mock.

## Write-up

Write `notes/ch61.md`: for each build, your time, your rubric scores and your follow-up's `git diff --stat`. Add your answers to the lesson's five questions for each of the three builds that hand work to a thread, and the mock's problem, time and scores, with the one change the interviewer would make first.

## At work

Find a class in your product that hands work to another thread or to later: an async logger, an event bus, a retry queue, a debounced save, a timer in a service worker. Answer the five questions of the lesson for it, in writing: what happens when it's full, its order, what it captures on the caller's side, how it stops, and what keeps it alive. Share the one answer that surprised you with its owner, as a question or a small fix. Log the kind of work and the role of who read it in `notes/work-log.md`, in general terms.
