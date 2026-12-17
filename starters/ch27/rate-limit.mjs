// Rate limiting in Redis (Chapter 27). Every app copy shares the counters, and each check-and-update
// runs as one Lua script: Redis runs a script start to finish, with no other command in between,
// so two copies can't both take the last token.

// Token bucket. A bucket holds up to `capacity` tokens and gains `refill` tokens a second; each
// request takes `cost` tokens, or is refused if there aren't enough. Allows bursts up to capacity.
// KEYS[1]: the bucket's hash. ARGV: capacity, refill (tokens a second), now (ms), cost.
// Returns { allowed (1 or 0), the tokens left, in thousandths of a token }.
export const TOKEN_BUCKET = `
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
-- TODO (Chapter 27):
-- 1. Read the bucket: HMGET KEYS[1] tokens ts. A missing bucket is full (capacity tokens, ts = now).
-- 2. If now is after ts, add (now - ts) * refill / 1000 tokens, at most up to capacity, and set ts
--    to now. If now is not after ts (this app copy's clock is behind), add nothing and keep ts.
-- 3. If there are at least cost tokens, take them: the request is allowed.
-- 4. Save tokens and ts (HSET; tostring both), and PEXPIRE the key for the time an empty bucket
--    takes to fill, plus a second: after that, a missing bucket and a full one are the same.
-- 5. Return { allowed (1 or 0), math.floor(tokens * 1000) }.
return { 1, 0 }
`;

// Sliding-window counter. It keeps one count per fixed window, and estimates the last windowMs
// as this window's count plus the previous window's count, weighted by how much of the previous
// window still falls in the last windowMs.
// KEYS[1]: this window's counter. KEYS[2]: the previous window's. ARGV: limit, windowMs, elapsed
// (ms since this window began), cost. Returns { allowed (1 or 0), this window's count, the
// previous window's count }, the first one after this request's cost when it was allowed.
export const SLIDING_WINDOW = `
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local elapsed = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
-- TODO (Chapter 27):
-- 1. Read both counts (GET KEYS[1] and GET KEYS[2]; a missing count is 0).
-- 2. The estimate for the last window is previous * (window - elapsed) / window + current.
--    If the estimate plus cost is over limit, refuse: return { 0, current, previous }.
-- 3. Otherwise add cost to this window's count (INCRBY), and PEXPIRE it for two windows: it is
--    "previous" all through the next one.
-- 4. Return { 1, the new current, previous }.
return { 1, 0, 0 }
`;

// Fixed window, the simplest counter: one count per clock window, reset when the window turns over.
// Complete, for comparison: it lets twice the limit through around a window's boundary.
// KEYS[1]: this window's counter. ARGV: limit, windowMs, cost. Returns { allowed, the count }.
export const FIXED_WINDOW = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current + tonumber(ARGV[3]) > tonumber(ARGV[1]) then return { 0, current } end
current = redis.call('INCRBY', KEYS[1], ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return { 1, current }
`;

// A limiter for one rule. take(key) checks and counts one request for that key (a user id, an
// email and IP), and returns { allowed, limit, remaining, retryAfterMs, resetMs, windowMs }:
// retryAfterMs is how long until a refused request would be allowed, and resetMs how long until
// the key has its whole limit again.
// algorithm 'token-bucket' takes limit (the capacity) and refillPerSecond; 'sliding-window' and
// 'fixed-window' take limit and windowMs. `now` is the clock, a function for the tests to control.
export function createLimiter({ redis, name, algorithm, limit, windowMs, refillPerSecond, prefix = 'rl:', now = Date.now }) {
  if (!['token-bucket', 'sliding-window', 'fixed-window'].includes(algorithm)) throw new Error(`unknown algorithm ${algorithm}`);
  // The braces are a Redis Cluster hash tag: a key's window counters hash to one slot, so one script can use both.
  const base = (key) => `${prefix}${name}:{${key}}`;

  async function take(key, cost = 1) {
    if (cost > limit) throw new RangeError(`a cost of ${cost} can never fit a limit of ${limit}`);
    const t = now();
    if (algorithm === 'token-bucket') {
      const [allowed, milli] = await redis.eval(TOKEN_BUCKET, { keys: [base(key)], arguments: [String(limit), String(refillPerSecond), String(t), String(cost)] });
      const tokens = milli / 1000;
      const msFor = (n) => Math.ceil((n * 1000) / refillPerSecond); // how long the bucket takes to gain n tokens
      return {
        allowed: allowed === 1,
        limit,
        remaining: Math.floor(tokens),
        retryAfterMs: allowed === 1 ? 0 : msFor(cost - tokens),
        resetMs: msFor(limit - tokens),
        windowMs: msFor(limit),
      };
    }
    const index = Math.floor(t / windowMs);
    const elapsed = t - index * windowMs;
    if (algorithm === 'fixed-window') {
      const [allowed, current] = await redis.eval(FIXED_WINDOW, { keys: [`${base(key)}:${index}`], arguments: [String(limit), String(windowMs), String(cost)] });
      return { allowed: allowed === 1, limit, remaining: Math.max(0, limit - current), retryAfterMs: allowed === 1 ? 0 : windowMs - elapsed, resetMs: windowMs - elapsed, windowMs };
    }
    const [allowed, current, previous] = await redis.eval(SLIDING_WINDOW, {
      keys: [`${base(key)}:${index}`, `${base(key)}:${index - 1}`],
      arguments: [String(limit), String(windowMs), String(elapsed), String(cost)],
    });
    const estimate = (previous * (windowMs - elapsed)) / windowMs + current;
    return {
      allowed: allowed === 1,
      limit,
      remaining: Math.max(0, Math.floor(limit - estimate)),
      retryAfterMs: allowed === 1 ? 0 : slidingRetryMs({ limit, windowMs, elapsed, current, previous, cost }),
      resetMs: current > 0 ? 2 * windowMs - elapsed : Math.ceil(windowMs - elapsed),
      windowMs,
    };
  }
  return { name, take };
}

// How long until a refused request fits under a sliding-window limit. In this window, the previous
// window's share shrinks as time passes; if this window's own count is already too high, it waits
// into the next window, where this window's count becomes the one that shrinks.
export function slidingRetryMs({ limit, windowMs, elapsed, current, previous, cost }) {
  if (current + cost <= limit && previous > 0) {
    return Math.max(1, Math.ceil(windowMs - elapsed - ((limit - current - cost) * windowMs) / previous));
  }
  const intoNext = current > limit - cost ? windowMs * (1 - (limit - cost) / current) : 0;
  return Math.max(1, Math.ceil(windowMs - elapsed + intoNext));
}

// Express middleware for one limiter. key(req) picks what the limit applies to. Every response it
// lets through or refuses carries the RateLimit-Policy and RateLimit headers (IETF draft 12); a
// refusal is a 429 with Retry-After, in whole seconds. If Redis can't be reached, it lets the
// request through and logs (failOpen, the default), or refuses with 503 when failOpen is false.
export function rateLimit({ limiter, key, policy = limiter.name, failOpen = true, log = console.warn }) {
  return async (req, res, next) => {
    // TODO (Chapter 27):
    // 1. Call limiter.take(key(req)). If it throws (Redis can't be reached), log
    //    `rate limiter ${policy} unavailable, letting the request through: ${err.message}` and call
    //    next() when failOpen; otherwise log `... refusing it: ...` and answer 503, with Retry-After: 1
    //    and { error: { code: 'unavailable', message: 'Try again in a moment.' } }.
    // 2. On every answer, set RateLimit-Policy to `${policy};q=${limit};w=${windowMs in whole seconds,
    //    rounded up}`. Times in these headers are whole seconds, rounded up.
    // 3. If the request is allowed, set RateLimit to `${policy};a=${remaining};w=${resetMs in seconds}`
    //    and call next(). If not, take seconds = retryAfterMs in seconds, set RateLimit to
    //    `${policy};a=0;w=${seconds}` and Retry-After to seconds, and answer 429 with
    //    { error: { code: 'rate_limited', message: `Too many requests: try again in ${seconds} s` } }.
    next();
  };
}
