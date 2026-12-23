// learner: follow-up (Step 2)
package ratelimit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.time.InstantSource;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import racecheck.Scenario;
import support.ManualClock;

@Timeout(60)
class RateLimiterFollowUpTest {
    private final ManualClock clock = new ManualClock("2027-08-02T09:00:00Z");

    private static int grants(RateLimiter limiter, String key, int tries) {
        int n = 0;
        for (int i = 0; i < tries; i++) {
            if (limiter.tryAcquire(key)) n++;
        }
        return n;
    }

    @Test
    void aRequestGoesOnlyWhenEveryLimitAllowsIt() {
        RateLimiter both = RateLimiters.allOf(RateLimiters.tokenBucket(10, 10, clock),
                RateLimiters.slidingWindow(25, Duration.ofMinutes(1), clock));
        assertEquals(10, grants(both, "partner", 30), "the second's bucket of 10 runs out first");
        clock.advance(Duration.ofSeconds(1));
        assertEquals(10, grants(both, "partner", 30));
        clock.advance(Duration.ofSeconds(1));
        assertEquals(5, grants(both, "partner", 30), "then the minute's 25 does, though the bucket is full again");
        clock.advance(Duration.ofSeconds(10));
        assertEquals(0, grants(both, "partner", 30));
        clock.advance(Duration.ofMinutes(1));
        assertEquals(10, grants(both, "partner", 30), "a minute later only the second's limit is left");
        assertEquals(10, grants(both, "other", 30), "each key has its own limits");
    }

    @Test
    void aRefusedRequestTakesNothingFromAnyLimit() throws Exception {
        RateLimiter bucket = RateLimiters.tokenBucket(3, 1, clock);
        RateLimiter window = RateLimiters.slidingWindow(2, Duration.ofMinutes(1), clock);
        RateLimiter bucketFirst = RateLimiters.allOf(bucket, window);
        assertEquals(2, grants(bucketFirst, "ana", 5), "the window of 2 refuses the third");
        assertEquals(1, grants(bucket, "ana", 5), "the bucket gave 2 of its 3 tokens; the refused requests took none");

        RateLimiter window2 = RateLimiters.slidingWindow(5, Duration.ofMinutes(1), clock);
        RateLimiter bucket2 = RateLimiters.tokenBucket(1, 1, clock);
        RateLimiter windowFirst = RateLimiters.allOf(window2, bucket2);
        assertEquals(1, grants(windowFirst, "ana", 5), "the bucket of 1 refuses the second");
        assertEquals(4, grants(window2, "ana", 10), "the window counted 1 of its 5; the refused requests didn't count");

        RateLimiter window3 = RateLimiters.slidingWindow(2, Duration.ofSeconds(10), clock);
        RateLimiter bucket3 = RateLimiters.tokenBucket(1, 1, clock);
        RateLimiter strict = RateLimiters.allOf(window3, bucket3);
        assertTrue(window3.tryAcquire("ben"), "window3 holds a request at 0 s");
        clock.advance(Duration.ofSeconds(5));
        assertTrue(bucket3.tryAcquire("ben"));
        assertFalse(strict.tryAcquire("ben"), "window3 would allow a request at 5 s, but the empty bucket refuses it");
        assertTrue(window3.tryAcquire("ben"), "window3 holds requests at 0 s and 5 s: the refused one left no entry");
        clock.advance(Duration.ofSeconds(5));
        assertTrue(window3.tryAcquire("ben"), "at 10 s the request at 0 s has left the window, and the one at 5 s hasn't");
        assertFalse(window3.tryAcquire("ben"));

        // allOf's check can empty a window without adding to it. A request made after that with the
        // clock behind still counts from the latest time seen, not from the clock's reading.
        RateLimiter behind = RateLimiters.slidingWindow(1, Duration.ofSeconds(10), clock);
        RateLimiter hourly = RateLimiters.slidingWindow(1, Duration.ofHours(1), clock);
        assertTrue(behind.tryAcquire("cy"));
        assertTrue(hourly.tryAcquire("cy"));
        clock.advance(Duration.ofSeconds(20));
        Instant latest = clock.instant();
        assertFalse(RateLimiters.allOf(behind, hourly).tryAcquire("cy"), "the hourly window refuses; behind was checked first and is empty");
        clock.advance(Duration.ofHours(-1));
        assertTrue(behind.tryAcquire("cy"), "behind is empty, so a request with the clock an hour behind goes");
        clock.set(latest.plusSeconds(1));
        assertFalse(behind.tryAcquire("cy"), "the request made with the clock behind counts from the latest time seen, so it holds behind until 10 s past it");
        clock.set(latest.plusSeconds(10));
        assertTrue(behind.tryAcquire("cy"));

        // A refusal while another thread uses one of the limiters. The window's clock holds thread A
        // on its first read; the bucket's doesn't. Whatever allOf does at that moment, the bucket must
        // end as it would have been without A's request.
        ManualClock bucketClock = new ManualClock("2027-08-02T09:00:00Z");
        HoldingClock windowClock = new HoldingClock();
        RateLimiter bucket4 = RateLimiters.tokenBucket(1, 1, bucketClock);
        RateLimiter window4 = RateLimiters.slidingWindow(1, Duration.ofHours(1), windowClock);
        assertTrue(window4.tryAcquire("cal"), "the window's one request is used");
        RateLimiter both = RateLimiters.allOf(bucket4, window4);
        AtomicBoolean aWent = new AtomicBoolean(true), bWent = new AtomicBoolean();
        Thread a = new Thread(() -> aWent.set(both.tryAcquire("cal")), "A");
        a.start();
        assertTrue(windowClock.held.await(5, TimeUnit.SECONDS), "A never read the window's clock");
        bucketClock.advance(Duration.ofSeconds(1));
        Thread b = new Thread(() -> bWent.set(bucket4.tryAcquire("cal")), "B");
        b.start();
        b.join(300); // B may wait for A, if allOf holds the bucket's lock
        windowClock.release.countDown();
        a.join(5_000);
        b.join(5_000);
        assertFalse(aWent.get(), "the window refused A");
        assertTrue(bWent.get(), "B, a second later, found the bucket refilled to its 1");
        assertEquals(0, grants(bucket4, "cal", 5), "without A's request, the bucket had 1 token at 0 s, was still full at 1 s, "
                + "and B took it: none left. A token given back after B's refill would be one more than the bucket holds");

        // A grant while another thread uses one of the limiters: allOf must hold the bucket from its
        // check to its take, or A and B both get the bucket's one token.
        ManualClock bucketClock5 = new ManualClock("2027-08-02T09:00:00Z");
        HoldingClock windowClock5 = new HoldingClock();
        RateLimiter bucket5 = RateLimiters.tokenBucket(1, 1, bucketClock5);
        RateLimiter window5 = RateLimiters.slidingWindow(5, Duration.ofHours(1), windowClock5);
        RateLimiter both5 = RateLimiters.allOf(bucket5, window5);
        AtomicBoolean a5 = new AtomicBoolean(), b5 = new AtomicBoolean();
        Thread a2 = new Thread(() -> a5.set(both5.tryAcquire("dee")), "A");
        a2.start();
        assertTrue(windowClock5.held.await(5, TimeUnit.SECONDS), "A never read the window's clock");
        Thread b2 = new Thread(() -> b5.set(bucket5.tryAcquire("dee")), "B");
        b2.start();
        b2.join(300); // B waits for A, if allOf holds the bucket's lock
        windowClock5.release.countDown();
        a2.join(5_000);
        b2.join(5_000);
        assertFalse(a5.get() && b5.get(), "A (through allOf) and B (directly) both got the bucket's one token");
        assertTrue(a5.get() || b5.get(), "nobody got the bucket's token");

        // allOf checks every limiter, so each sees the clock's time, whatever order it checks them in.
        for (int pair = 0; pair < 6; pair++) {
            CountingClock bucketReads = new CountingClock(), windowReads = new CountingClock();
            RateLimiter empty, open;
            if (pair % 2 == 0) {
                empty = RateLimiters.tokenBucket(1, 1, bucketReads);
                open = RateLimiters.slidingWindow(10, Duration.ofMinutes(1), windowReads);
            } else {
                open = RateLimiters.slidingWindow(10, Duration.ofMinutes(1), windowReads);
                empty = RateLimiters.tokenBucket(1, 1, bucketReads);
            }
            assertTrue(empty.tryAcquire("eve"));
            assertTrue(open.tryAcquire("eve"));
            RateLimiter both6 = RateLimiters.allOf(empty, open);
            int bucketBefore = bucketReads.reads.get(), windowBefore = windowReads.reads.get();
            assertFalse(both6.tryAcquire("eve"), "the bucket is empty");
            assertTrue(bucketReads.reads.get() > bucketBefore && windowReads.reads.get() > windowBefore,
                "pair " + pair + ": a refused allOf must still check every limiter, so each sees the clock's time");
        }
    }

    /** A clock that counts its reads. */
    static final class CountingClock implements InstantSource {
        final AtomicInteger reads = new AtomicInteger();

        @Override
        public Instant instant() {
            reads.incrementAndGet();
            return Instant.parse("2027-08-02T09:00:00Z");
        }
    }

    /** A clock whose first read by thread A waits until released; every other read answers at once. */
    static final class HoldingClock implements InstantSource {
        final CountDownLatch held = new CountDownLatch(1), release = new CountDownLatch(1);
        private final AtomicBoolean first = new AtomicBoolean(true);

        @Override
        public Instant instant() {
            if (Thread.currentThread().getName().equals("A") && first.getAndSet(false)) {
                held.countDown();
                try {
                    release.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            return Instant.parse("2027-08-02T09:00:00Z");
        }
    }

    @Test
    void allOfHoldsUnderManyThreads() throws Exception {
        for (int round = 0; round < 5; round++) {
            RateLimiter bucket = RateLimiters.tokenBucket(100, 1, clock);
            RateLimiter window = RateLimiters.slidingWindow(50, Duration.ofMinutes(1), clock);
            RateLimiter both = RateLimiters.allOf(bucket, window);
            AtomicInteger granted = new AtomicInteger();
            CountDownLatch go = new CountDownLatch(1);
            List<Thread> threads = new ArrayList<>();
            for (int t = 0; t < 16; t++) {
                threads.add(new Thread(() -> {
                    try {
                        go.await();
                    } catch (InterruptedException e) {
                        return;
                    }
                    for (int i = 0; i < 200; i++) {
                        if (both.tryAcquire("hot")) granted.incrementAndGet();
                    }
                }));
            }
            threads.forEach(Thread::start);
            go.countDown();
            for (Thread t : threads) t.join(20_000);
            assertTrue(granted.get() <= 50, "round " + round + ": " + granted.get() + " went through a window of 50");
            int more = grants(both, "hot", 100);
            assertEquals(50, granted.get() + more, "round " + round + ": once every thread is done, the window's 50 are all used");
            assertEquals(50, grants(bucket, "hot", 200), "round " + round + ": the bucket gave exactly 50 of its 100; no refused request took one");
        }

        // allOf(a, b) and allOf(b, a) at once, on copies whose threads pause at random before taking a
        // lock, so a thread often holds one limiter's lock while the other thread holds the other's.
        Scenario s = new Scenario("ratelimit", "RateLimiter");
        Class<?> factory = s.load("ratelimit.RateLimiters");
        RateLimiter a = (RateLimiter) Scenario.call(factory, "tokenBucket", 1_000_000, 1, clock);
        RateLimiter b = (RateLimiter) Scenario.call(factory, "slidingWindow", 1_000_000, Duration.ofMinutes(1), clock);
        RateLimiter ab = (RateLimiter) Scenario.call(factory, "allOf", (Object) new RateLimiter[] {a, b});
        RateLimiter ba = (RateLimiter) Scenario.call(factory, "allOf", (Object) new RateLimiter[] {b, a});
        racecheck.Race.noisy = t -> t.getName().startsWith("opposite-");
        List<Thread> opposite = new ArrayList<>();
        try {
            for (int t = 0; t < 8; t++) {
                RateLimiter mine = t % 2 == 0 ? ab : ba;
                Thread th = new Thread(() -> {
                    for (int i = 0; i < 500; i++) mine.tryAcquire("hot");
                }, "opposite-" + t);
                th.setDaemon(true);
                opposite.add(th);
            }
            opposite.forEach(Thread::start);
            long until = System.nanoTime() + 20_000_000_000L; // one deadline for all, inside the class's timeout
            for (Thread t : opposite) t.join(Math.max(1, (until - System.nanoTime()) / 1_000_000));
        } finally {
            racecheck.Race.noisy = null;
        }
        assertTrue(opposite.stream().noneMatch(Thread::isAlive), "allOf(a, b) and allOf(b, a) used at once deadlocked: "
                + "every allOf must lock its limiters in one order");

        RateLimiter bucket = (RateLimiter) Scenario.call(factory, "tokenBucket", 3, 1, clock);
        RateLimiter window = (RateLimiter) Scenario.call(factory, "slidingWindow", 2, Duration.ofMinutes(1), clock);
        RateLimiter both = (RateLimiter) Scenario.call(factory, "allOf", (Object) new RateLimiter[] {bucket, window});
        Thread one = Scenario.fork("caller", () -> {
            both.tryAcquire("ana");
            both.tryAcquire("ana");
        });
        Scenario.join(one);
        both.tryAcquire("ana");
        bucket.tryAcquire("ana");
        Thread two = Scenario.fork("another caller", () -> {
            window.tryAcquire("ana");
            both.tryAcquire("ana");
        });
        Scenario.join(two);
        both.tryAcquire("ana");
        Scenario.assertNoRaces("allOf and its limiters on one key, from three threads");
    }

    @Test
    void allOfNestsAndRefusesLimitersItDoesntKnow() {
        RateLimiter inner = RateLimiters.allOf(RateLimiters.tokenBucket(5, 1, clock));
        RateLimiter outer = RateLimiters.allOf(inner, RateLimiters.slidingWindow(3, Duration.ofMinutes(1), clock));
        assertEquals(3, grants(outer, "ana", 10));
        assertEquals(2, grants(inner, "ana", 10), "the outer allOf's refusals took nothing from the inner one");
        RateLimiter bucket = RateLimiters.tokenBucket(4, 1, clock);
        RateLimiter again = RateLimiters.allOf(RateLimiters.allOf(bucket), bucket, bucket);
        assertEquals(4, grants(again, "ben", 10), "a limiter that appears more than once counts each request once");
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf());
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf((RateLimiter[]) null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf(RateLimiters.tokenBucket(1, 1, clock), null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf(key -> true), "a limiter from elsewhere can't be combined");
        assertThrows(IllegalArgumentException.class, () -> outer.tryAcquire(null));
    }
}
