// Chapter 38: the patterns that keep one slow or failing dependency from taking the app down with it.
// Each one is small and works alone; resilient() puts them together around one call.
import { backoffDelay, pause } from './backoff.mjs';

// Every refusal these patterns make has a code, so callers can tell them apart from the call's own errors.
export class ResilienceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ResilienceError';
    this.code = code; // 'timeout', 'breaker_open' or 'bulkhead_full'
  }
}

// Runs fn(signal) and gives up after ms: it rejects with a ResilienceError whose code is 'timeout',
// and aborts the signal it passed to fn, with that error as the reason, so fn can stop its work. If
// the caller's own signal aborts first, it rejects at once with that signal's reason. Either way, no
// timer or listener is left behind once it settles.
export async function withTimeout(fn, ms, { signal } = {}) {
  throw new Error('withTimeout is not written yet (Step 1)');
}

// A retry budget, as Finagle and the SRE book describe it: retries may add at most `ratio` to the
// requests of the last windowMs, plus a floor of minPerSecond so a quiet client can still retry.
// recordRequest() counts a first attempt. tryRetry() says whether one more retry fits, and counts
// it if so. Without a budget, every client retrying three times turns an overloaded server's 1,000
// requests a second into 4,000.
export function createRetryBudget({ ratio = 0.1, minPerSecond = 1, windowMs = 10_000, now = Date.now } = {}) {
  throw new Error('createRetryBudget is not written yet (Step 2)');
}

// A circuit breaker. Closed, it lets calls through and remembers how each of the last windowMs ended.
// Once at least minimumCalls are in the window and failureRate of them failed, it opens: every call
// is refused at once with code 'breaker_open', so a broken dependency costs nothing and gets a rest.
// After openMs it is half-open: one call goes through as a probe, and the others are still refused.
// If the probe succeeds, the breaker closes with an empty window; if it fails, it opens again.
// isFailure(err) decides which errors count: a 404 means the dependency works. A call that started
// before the breaker last changed state doesn't count when it ends: it measured the old state.
export function createCircuitBreaker({
  failureRate = 0.5,
  minimumCalls = 10,
  windowMs = 10_000,
  openMs = 5_000,
  isFailure = () => true,
  now = Date.now,
  onStateChange = () => {},
} = {}) {
  throw new Error('createCircuitBreaker is not written yet (Step 3)');
}

// A bulkhead: at most `limit` calls run at once, and at most `queue` more wait for a slot, in order.
// Any more are refused at once with code 'bulkhead_full'. Give each dependency its own, so a slow
// one fills only its own slots and leaves the rest of the app its connections, memory and time.
export function createBulkhead({ limit, queue = 0 }) {
  throw new Error('createBulkhead is not written yet (Step 4)');
}

// Retries a timeout or an error marked retryable, but never a refusal from the breaker or the bulkhead.
export const isRetryable = (err) => err?.code === 'timeout' || err?.retryable === true;

// One call to a dependency, with every pattern in the order that makes each one useful:
// the retry loop, with its budget, outside; then the bulkhead, so a call waiting for a slot doesn't
// count against the dependency; then the breaker; then a timeout on each attempt. Each part is optional.
export async function resilient(fn, {
  timeoutMs = 1000,
  retries = 2,
  budget = null,
  breaker = null,
  bulkhead = null,
  retryable = isRetryable,
  signal,
  baseMs = 50,
  capMs = 1000,
  random = Math.random,
  sleep = pause,
} = {}) {
  budget?.recordRequest();
  const attempt = () => withTimeout(fn, timeoutMs, { signal });
  const guarded = () => (breaker ? breaker.call(attempt) : attempt());
  for (let n = 0; ; n++) {
    try {
      return await (bulkhead ? bulkhead.run(guarded) : guarded());
    } catch (err) {
      if (n >= retries || !retryable(err) || signal?.aborted || (budget && !budget.tryRetry())) throw err;
      await sleep(backoffDelay(n, { baseMs, capMs, random }), signal);
    }
  }
}
