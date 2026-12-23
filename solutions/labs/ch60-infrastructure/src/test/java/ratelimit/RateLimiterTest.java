package ratelimit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import racecheck.Scenario;
import support.ManualClock;

@Timeout(60)
class RateLimiterTest {
    private final ManualClock clock = new ManualClock("2027-08-02T09:00:00Z");

    private static int grants(RateLimiter limiter, String key, int tries) {
        int n = 0;
        for (int i = 0; i < tries; i++) {
            if (limiter.tryAcquire(key)) n++;
        }
        return n;
    }

    @Test
    void aTokenBucketStartsFullAndRefusesWhenEmpty() {
        RateLimiter limiter = RateLimiters.tokenBucket(3, 1, clock);
        assertEquals(3, grants(limiter, "ana", 10), "a full bucket of 3 lets 3 through, then refuses");
        assertEquals(3, grants(limiter, "ben", 10), "each key has a bucket of its own");
        assertFalse(limiter.tryAcquire("ana"));
    }

    @Test
    void aTokenBucketRefillsContinuouslyUpToItsCapacity() {
        RateLimiter limiter = RateLimiters.tokenBucket(10, 10, clock);
        assertEquals(10, grants(limiter, "ana", 20));
        clock.advance(Duration.ofMillis(500));
        assertEquals(5, grants(limiter, "ana", 20), "half a second at 10 a second adds 5 tokens");
        clock.advance(Duration.ofMillis(50));
        assertEquals(0, grants(limiter, "ana", 1), "50 ms adds half a token: not a whole one yet");
        clock.advance(Duration.ofMillis(50));
        assertEquals(1, grants(limiter, "ana", 20), "the two halves make one token");
        clock.advance(Duration.ofHours(1));
        assertEquals(10, grants(limiter, "ana", 20), "an hour's refill stops at the capacity");

        // Each with a clock of its own, so no time passes the year 2262, where nanoseconds since 1970 stop fitting a long.
        ManualClock decades = new ManualClock("2027-08-02T09:00:00Z");
        RateLimiter fast = RateLimiters.tokenBucket(3, Integer.MAX_VALUE, decades);
        assertEquals(3, grants(fast, "ana", 10));
        decades.advance(Duration.ofDays(365L * 200));
        assertEquals(3, grants(fast, "ana", 10), "200 years at the fastest rate still refills to the capacity, without overflowing");
        ManualClock wrap = new ManualClock("2027-08-02T09:00:00Z");
        RateLimiter wraps = RateLimiters.tokenBucket(3, Integer.MAX_VALUE, wrap);
        assertEquals(3, grants(wraps, "ana", 10));
        wrap.advance(Duration.ofNanos(4_611_669_012_504_371_473L));
        assertEquals(3, grants(wraps, "ana", 10), "about 146 years at this rate: multiplied out, the refill overflows a long and wraps around to 7,919 billionths of a token");
        ManualClock tick = new ManualClock("2027-08-02T09:00:00Z");
        RateLimiter brim = RateLimiters.tokenBucket(3, Integer.MAX_VALUE, tick);
        assertEquals(3, grants(brim, "ana", 10));
        tick.advance(Duration.ofNanos(2));
        assertEquals(3, grants(brim, "ana", 10), "2 ns at 2,147,483,647 tokens a second is 4.29 tokens, which the capacity cuts to 3");
    }

    @Test
    void aTokenBucketKeepsFractionsOfATokenExactly() {
        RateLimiter limiter = RateLimiters.tokenBucket(1, 3, clock);
        assertTrue(limiter.tryAcquire("ana"));
        clock.advance(Duration.ofNanos(333_333_333));
        assertFalse(limiter.tryAcquire("ana"), "333,333,333 ns at 3 a second is 0.999999999 of a token");
        clock.advance(Duration.ofNanos(1));
        assertTrue(limiter.tryAcquire("ana"), "one nanosecond more makes it a whole token");
        for (int i = 0; i < 3; i++) {
            clock.advance(Duration.ofNanos(333_333_334));
            assertTrue(limiter.tryAcquire("ana"), "every 333,333,334 ns adds one more: no token lost to rounding, run " + i);
        }

        RateLimiter tenths = RateLimiters.tokenBucket(1, 1, clock);
        assertTrue(tenths.tryAcquire("ben"));
        for (int i = 1; i < 10; i++) {
            clock.advance(Duration.ofMillis(100));
            assertFalse(tenths.tryAcquire("ben"), i + " tenths of a token");
        }
        clock.advance(Duration.ofMillis(100));
        assertTrue(tenths.tryAcquire("ben"), "ten tenths make a whole token; as doubles, 0.1 added ten times is 0.9999999999999999");
    }

    @Test
    void aSlidingWindowCountsTheRequestsInTheWindowBefore() {
        RateLimiter limiter = RateLimiters.slidingWindow(3, Duration.ofSeconds(10), clock);
        List<Boolean> got = new ArrayList<>();
        long[] at = {0, 1000, 2000, 5000, 9999, 10_000, 10_500, 11_000, 12_000};
        long last = 0;
        for (long ms : at) {
            clock.advance(Duration.ofMillis(ms - last));
            last = ms;
            got.add(limiter.tryAcquire("ana"));
        }
        assertEquals(List.of(true, true, true, false, false, true, false, true, true), got,
                "requests at 0, 1 and 2 s go; at 10 s the one at 0 s stops counting; at 11 and 12 s the ones at 1 and 2 s do");
        assertTrue(limiter.tryAcquire("ben"), "each key has a window of its own");

        RateLimiter exact = RateLimiters.slidingWindow(1, Duration.ofSeconds(1), clock);
        clock.advance(Duration.ofNanos(900_000));
        assertTrue(exact.tryAcquire("cal"), "a request 0.9 ms into a millisecond");
        clock.advance(Duration.ofNanos(999_600_000));
        assertFalse(exact.tryAcquire("cal"), "999.6 ms later it is still in the window: times are kept to the nanosecond, not the millisecond");
        clock.advance(Duration.ofNanos(400_000));
        assertTrue(exact.tryAcquire("cal"), "exactly 1 s after it, it has left");
    }

    @Test
    void refusedRequestsDontCountInTheWindow() {
        RateLimiter limiter = RateLimiters.slidingWindow(2, Duration.ofSeconds(10), clock);
        assertEquals(2, grants(limiter, "ana", 2));
        for (int s = 1; s < 10; s++) {
            clock.advance(Duration.ofSeconds(1));
            assertEquals(0, grants(limiter, "ana", 5), "second " + s);
        }
        clock.advance(Duration.ofSeconds(1));
        assertEquals(2, grants(limiter, "ana", 5), "at 10 s both requests that went have left the window; the refused ones never counted");
    }

    @Test
    void aClockThatStepsBackCountsAsNoTime() {
        RateLimiter bucket = RateLimiters.tokenBucket(2, 1, clock);
        RateLimiter window = RateLimiters.slidingWindow(1, Duration.ofSeconds(10), clock);
        RateLimiter pair = RateLimiters.slidingWindow(2, Duration.ofSeconds(10), clock);
        assertEquals(2, grants(bucket, "ana", 2));
        assertTrue(window.tryAcquire("ana"));
        assertTrue(pair.tryAcquire("ana"));
        var start = clock.instant();
        clock.advance(Duration.ofHours(-1));
        assertEquals(0, grants(bucket, "ana", 2), "stepping back an hour refills nothing");
        assertFalse(window.tryAcquire("ana"), "and empties no window");
        assertTrue(pair.tryAcquire("ana"), "a request while the clock is behind counts at the latest time seen");
        clock.advance(Duration.ofMinutes(59));
        assertEquals(0, grants(bucket, "ana", 2), "time counts again only once the clock passes the latest time it showed");
        assertFalse(window.tryAcquire("ana"));
        clock.set(start.plusSeconds(1));
        assertEquals(1, grants(bucket, "ana", 2), "one second past the latest time: one token");
        clock.set(start.plusSeconds(5));
        assertFalse(pair.tryAcquire("ana"), "both requests count until 10 s past the latest time, though one was made with the clock an hour behind");
        clock.set(start.plusSeconds(10));
        assertTrue(window.tryAcquire("ana"), "ten seconds past the request: the window is free again");

        // A fast bucket: a minute back at 2,147,483,647 a second must refill nothing, not a negative
        // amount that wraps around.
        ManualClock fastClock = new ManualClock("2027-08-02T09:00:00Z");
        RateLimiter fast = RateLimiters.tokenBucket(3, Integer.MAX_VALUE, fastClock);
        assertEquals(3, grants(fast, "ana", 3));
        fastClock.advance(Duration.ofSeconds(-60));
        assertEquals(0, grants(fast, "ana", 10), "a minute back refills nothing, at any rate");
    }

    @Test
    void badArgumentsAreRefused() {
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.tokenBucket(0, 1, clock));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.tokenBucket(1, 0, clock));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.tokenBucket(1, 1, null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.slidingWindow(0, Duration.ofSeconds(1), clock));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.slidingWindow(1, Duration.ZERO, clock));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.slidingWindow(1, Duration.ofSeconds(-1), clock));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.slidingWindow(1, null, clock));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.slidingWindow(1, Duration.ofSeconds(1), null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.tokenBucket(1, 1, clock).tryAcquire(null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.slidingWindow(1, Duration.ofSeconds(1), clock).tryAcquire(null));
    }

    @Test
    void manyThreadsNeverGetMoreThanTheRuleAllows() throws Exception {
        for (int round = 0; round < 5; round++) {
            RateLimiter bucket = RateLimiters.tokenBucket(1000, 1, clock);
            RateLimiter window = RateLimiters.slidingWindow(700, Duration.ofMinutes(1), clock);
            AtomicInteger fromBucket = new AtomicInteger();
            AtomicInteger fromWindow = new AtomicInteger();
            CountDownLatch go = new CountDownLatch(1);
            List<Thread> threads = new ArrayList<>();
            for (int t = 0; t < 16; t++) {
                Thread thread = new Thread(() -> {
                    try {
                        go.await();
                    } catch (InterruptedException e) {
                        return;
                    }
                    for (int i = 0; i < 300; i++) {
                        if (bucket.tryAcquire("hot")) fromBucket.incrementAndGet();
                        if (window.tryAcquire("hot")) fromWindow.incrementAndGet();
                    }
                });
                thread.start();
                threads.add(thread);
            }
            go.countDown();
            for (Thread thread : threads) thread.join(20_000);
            assertEquals(1000, fromBucket.get(), "round " + round + ": 4,800 tries at a bucket of 1,000 on a stopped clock");
            assertEquals(700, fromWindow.get(), "round " + round + ": 4,800 tries at a window of 700 on a stopped clock");
        }
    }

    @Test
    void theRaceCheckFindsNothingUnordered() throws Exception {
        Scenario s = new Scenario("ratelimit", "RateLimiter");
        Class<?> factory = s.load("ratelimit.RateLimiters");
        RateLimiter bucket = (RateLimiter) Scenario.call(factory, "tokenBucket", 5, 1, clock);
        RateLimiter window = (RateLimiter) Scenario.call(factory, "slidingWindow", 5, Duration.ofMinutes(1), clock);
        Thread one = Scenario.fork("caller", () -> {
            bucket.tryAcquire("ana");
            window.tryAcquire("ana");
        });
        Scenario.join(one);
        bucket.tryAcquire("ana");
        window.tryAcquire("ana");
        Thread two = Scenario.fork("another caller", () -> {
            clock.advance(Duration.ofSeconds(1));
            bucket.tryAcquire("ana");
            window.tryAcquire("ana");
        });
        Scenario.join(two);
        bucket.tryAcquire("ana");
        window.tryAcquire("ana");
        Scenario.assertNoRaces("two threads on one key");

        // Eight threads on each fresh key at once, with noise: a key's state must be made once.
        racecheck.Race.noisy = t -> t.getName().startsWith("caller-");
        try {
            RateLimiter single = (RateLimiter) Scenario.call(factory, "tokenBucket", 1, 1, clock);
            int keys = 200, threads = 8;
            AtomicInteger granted = new AtomicInteger();
            java.util.concurrent.CyclicBarrier together = new java.util.concurrent.CyclicBarrier(threads);
            List<Thread> callers = new ArrayList<>();
            for (int t = 0; t < threads; t++) {
                Thread th = new Thread(() -> {
                    try {
                        for (int k = 0; k < keys; k++) {
                            together.await(10, java.util.concurrent.TimeUnit.SECONDS);
                            if (single.tryAcquire("key-" + k)) granted.incrementAndGet();
                        }
                    } catch (Exception e) {
                        // a broken barrier ends this caller; the count below shows it
                    }
                }, "caller-" + t);
                th.setDaemon(true);
                callers.add(th);
            }
            callers.forEach(Thread::start);
            long until = System.nanoTime() + 40_000_000_000L;
            for (Thread th : callers) th.join(Math.max(1, (until - System.nanoTime()) / 1_000_000));
            assertEquals(keys, granted.get(), "a bucket of 1 for each fresh key, tried by 8 threads at once: make a key's "
                + "state in one step (computeIfAbsent), or two threads can each make one and both take its token");
        } finally {
            racecheck.Race.noisy = null;
        }
    }
}
