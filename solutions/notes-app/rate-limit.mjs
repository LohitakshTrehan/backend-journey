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
local state = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(state[1]) or capacity
local ts = tonumber(state[2]) or now
if now > ts then
  tokens = math.min(capacity, tokens + (now - ts) * refill / 1000)
  ts = now
end
local allowed = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'ts', tostring(ts))
redis.call('PEXPIRE', KEYS[1], math.ceil(capacity * 1000 / refill) + 1000)
return { allowed, math.floor(tokens * 1000) }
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
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local previous = tonumber(redis.call('GET', KEYS[2]) or '0')
if previous * (window - elapsed) / window + current + cost > limit then
  return { 0, current, previous }
end
current = redis.call('INCRBY', KEYS[1], cost)
redis.call('PEXPIRE', KEYS[1], window * 2)
return { 1, current, previous }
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
// 'fixed-window' take limit and windowMs. Settings that can't work throw a RangeError. `now` is the
// clock, a function for the tests to control.
export function createLimiter({ redis, name, algorithm, limit, windowMs, refillPerSecond, prefix = 'rl:', now = Date.now }) {
  if (!['token-bucket', 'sliding-window', 'fixed-window'].includes(algorithm)) throw new Error(`unknown algorithm ${algorithm}`);
  // Checked here, a misspelled or missing setting stops the server as it starts. Found later, by the script,
  // it would look like a Redis that is down, and rateLimit would let every request through.
  const refuse = (rule) => { throw new RangeError(`limiter ${name}: ${rule}`); };
  if (!(Number.isFinite(limit) && limit >= 1)) refuse('limit must be a number, 1 or more');
  if (algorithm === 'token-bucket') {
    if (!(Number.isFinite(refillPerSecond) && refillPerSecond > 0)) refuse('refillPerSecond must be a number above 0');
  } else if (!(Number.isInteger(windowMs) && windowMs >= 1)) refuse('windowMs must be a whole number, 1 or more');
  // The braces are a Redis Cluster hash tag: a key's window counters hash to one slot, so one script
  // can use both. Braces in the key are escaped, or an email such as "}x@y" would end the tag early.
  const tag = (key) => String(key).replace(/[%{}]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  const base = (key) => `${prefix}${name}:{${tag(key)}}`;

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

// The sign-in limit's key: the email exactly as sign-in reads it (trimmed and lowercased, or "ADA@"
// and " ada@" would each get fresh tries; anything but text is no email), cut to 254 characters, the
// longest an address can be, so a big body can't make a big key, and the client's address, an IPv6 one
// by its /64 block.
export function loginKey(req) {
  const email = typeof req.body?.email === 'string' ? req.body.email : '';
  return `${email.trim().toLowerCase().slice(0, 254)}|${addressBlock(req.ip)}`;
}

// An IPv4 address as it is. An IPv6 address by its /64 block, the block a home or a server is
// usually given, so a client can't get fresh tries by changing the last 64 bits of its address.
export function addressBlock(ip = '') {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (v4 || !ip.includes(':')) return v4 ? v4[1] : ip;
  const [head, tail] = ip.split('%')[0].split('::'); // drop a zone such as %eth0, then expand ::
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

// Express middleware for one limiter. key(req) picks what the limit applies to. Every response it
// lets through or refuses carries the RateLimit-Policy and RateLimit headers (IETF draft 12); a
// refusal is a 429 with Retry-After, in whole seconds. If Redis can't be reached, or doesn't answer
// within timeoutMs, it lets the request through and logs (failOpen, the default), or refuses with
// 503 when failOpen is false.
export function rateLimit({ limiter, key, policy = limiter.name, failOpen = true, timeoutMs = 100, log = console.warn }) {
  return async (req, res, next) => {
    let result, timer;
    try {
      // A Redis that stops answering without closing the connection would hold every request.
      const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs); });
      result = await Promise.race([limiter.take(key(req)), late]);
    } catch (err) {
      log(`rate limiter ${policy} unavailable, ${failOpen ? 'letting the request through' : 'refusing it'}: ${err.message}`);
      if (failOpen) return next();
      return res.status(503).set('Retry-After', '1').json({ error: { code: 'unavailable', message: 'Try again in a moment.' } });
    } finally {
      clearTimeout(timer);
    }
    res.set('RateLimit-Policy', `${policy};q=${result.limit};w=${Math.ceil(result.windowMs / 1000)}`);
    if (result.allowed) {
      res.set('RateLimit', `${policy};a=${result.remaining};w=${Math.ceil(result.resetMs / 1000)}`);
      return next();
    }
    // Refused: the window ends when the next request fits, the same time Retry-After names.
    const seconds = Math.ceil(result.retryAfterMs / 1000);
    res.set('RateLimit', `${policy};a=0;w=${seconds}`);
    res.set('Retry-After', String(seconds));
    res.status(429).json({ error: { code: 'rate_limited', message: `Too many requests: try again in ${seconds} s` } });
  };
}
