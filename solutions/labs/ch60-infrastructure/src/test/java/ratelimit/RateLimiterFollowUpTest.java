// learner: follow-up (Step 2)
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
    void aRefusedRequestTakesNothingFromAnyLimit() {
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
        assertFalse(strict.tryAcquire("ben"), "window3 grants a request at 5 s, the empty bucket refuses, and window3 gives it back");
        assertTrue(window3.tryAcquire("ben"), "window3 holds requests at 0 s and 5 s");
        clock.advance(Duration.ofSeconds(5));
        assertTrue(window3.tryAcquire("ben"), "at 10 s the request at 0 s has left the window: giving one back must remove the refused request's own entry, not the oldest");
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
            assertEquals(50, grants(bucket, "hot", 200), "round " + round + ": the bucket gave exactly 50 of its 100; every refusal gave its token back");
        }
    }

    @Test
    void allOfNestsAndRefusesLimitersItCantUndo() {
        RateLimiter inner = RateLimiters.allOf(RateLimiters.tokenBucket(5, 1, clock));
        RateLimiter outer = RateLimiters.allOf(inner, RateLimiters.slidingWindow(3, Duration.ofMinutes(1), clock));
        assertEquals(3, grants(outer, "ana", 10));
        assertEquals(2, grants(inner, "ana", 10), "the inner allOf gave back what the outer refused");
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf());
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf((RateLimiter[]) null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf(RateLimiters.tokenBucket(1, 1, clock), null));
        assertThrows(IllegalArgumentException.class, () -> RateLimiters.allOf(key -> true), "a limiter from elsewhere can't give a permit back");
        assertThrows(IllegalArgumentException.class, () -> outer.tryAcquire(null));
    }
}
