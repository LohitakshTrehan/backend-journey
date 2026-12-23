package ratelimit;

/** Decides, per key, whether one more request may go now. Safe to call from many threads at once. */
public interface RateLimiter {
    /** True if a request for {@code key} may go now, which uses up one permit; false if not. */
    boolean tryAcquire(String key);
}
