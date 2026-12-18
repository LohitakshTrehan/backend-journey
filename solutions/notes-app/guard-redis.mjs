// Chapter 38: a Redis client for the cache, with a circuit breaker and a timeout in front of it.
// While Redis is slow or down, the breaker opens and each cache read or write fails at once, so
// Chapter 8's cache treats it as a miss without waiting out its own 50 ms timeout, and Redis gets a rest.
import { createCircuitBreaker, withTimeout } from './resilience.mjs';

// Wraps the commands the cache uses. `get` and `set` go through the breaker: skipping one costs a
// miss. `del` never does: it invalidates a note that changed, and a delete the breaker refused
// would let the old note come back from the cache once Redis recovers, for the rest of its TTL. So
// a `del` is always sent, under the cache's own timeout, even while the breaker is open. Every other
// command, and every other user of the client (the queue, the rate limiter), still goes straight to Redis.
export function guardRedis(redis, { breaker = createCircuitBreaker(), timeoutMs = 50, commands = ['get', 'set'] } = {}) {
  const guarded = { breaker, del: (...args) => redis.del(...args) };
  for (const name of commands) {
    guarded[name] = (...args) => breaker.call(() => withTimeout(() => redis[name](...args), timeoutMs));
  }
  return guarded;
}
