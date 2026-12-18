// Chapter 38: a Redis client for the cache, with a circuit breaker and a timeout in front of it.
// While Redis is slow or down, the breaker opens and each cache call fails at once, so Chapter 8's
// cache treats it as a miss without waiting out its own 50 ms timeout, and Redis gets a rest.
import { createCircuitBreaker, withTimeout } from './resilience.mjs';

// Wraps the commands the cache uses. Every other command, and every other user of the client (the
// queue, the rate limiter), still goes straight to Redis.
export function guardRedis(redis, { breaker = createCircuitBreaker(), timeoutMs = 50, commands = ['get', 'set', 'del'] } = {}) {
  const guarded = { breaker };
  for (const name of commands) {
    guarded[name] = (...args) => breaker.call(() => withTimeout(() => redis[name](...args), timeoutMs));
  }
  return guarded;
}
