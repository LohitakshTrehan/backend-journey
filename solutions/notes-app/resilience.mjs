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
  if (signal?.aborted) throw signal.reason;
  const controller = new AbortController();
  let timer, onAbort;
  const stop = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new ResilienceError('timeout', `timed out after ${ms} ms`);
      controller.abort(err);
      reject(err);
    }, ms);
    onAbort = () => {
      controller.abort(signal.reason);
      reject(signal.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([Promise.resolve().then(() => fn(controller.signal)), stop]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// A retry budget, as Finagle and the SRE book describe it: retries may add at most `ratio` to the
// requests of the last windowMs, plus a floor of minPerSecond so a quiet client can still retry.
// recordRequest() counts a first attempt. tryRetry() says whether one more retry fits, and counts
// it if so. Without a budget, every client retrying three times turns an overloaded server's 1,000
// requests a second into 4,000.
export function createRetryBudget({ ratio = 0.1, minPerSecond = 1, windowMs = 10_000, now = Date.now } = {}) {
  const requests = []; // times of first attempts in the window, oldest first
  const retries = [];
  const prune = (list, t) => {
    let i = 0;
    while (i < list.length && list[i] <= t - windowMs) i++;
    list.splice(0, i);
  };
  const allowed = () => (minPerSecond * windowMs) / 1000 + ratio * requests.length;
  return {
    recordRequest() {
      const t = now();
      prune(requests, t);
      requests.push(t);
    },
    tryRetry() {
      const t = now();
      prune(requests, t);
      prune(retries, t);
      if (retries.length + 1 > allowed()) return false;
      retries.push(t);
      return true;
    },
    stats() {
      const t = now();
      prune(requests, t);
      prune(retries, t);
      return { requests: requests.length, retries: retries.length, allowed: allowed() };
    },
  };
}

// A circuit breaker. Closed, it lets calls through and remembers how each of the last windowMs ended.
// Once at least minimumCalls are in the window and failureRate of them failed, it opens: every call
// is refused at once with code 'breaker_open', so a broken dependency costs nothing and gets a rest.
// After openMs it is half-open: one call goes through as a probe, and the others are still refused.
// If the probe succeeds, the breaker closes with an empty window; if it fails, it opens again.
// isFailure(err) decides which errors are failures; any other error counts as a success, since the
// dependency answered: a 404 means it works. Two kinds of call don't count when they end, as a
// success or a failure: one that started before the breaker last changed state (it measured the old
// state), and one whose caller gave up, so that `signal`, if call was given one, is aborted (it
// measured nothing). A probe whose caller gave up leaves the breaker half-open, ready for another.
// Its call is call(fn, { signal }): fn takes no arguments, and may throw at once or return a plain
// value instead of a promise; signal is optional.
export function createCircuitBreaker({
  failureRate = 0.5,
  minimumCalls = 10,
  windowMs = 10_000,
  openMs = 5_000,
  isFailure = () => true,
  now = Date.now,
  onStateChange = () => {},
} = {}) {
  let state = 'closed';
  let openedAt = 0;
  let probing = false;
  let generation = 0; // goes up at every change of state
  let outcomes = []; // { at, failed } of calls that ended in the current closed state

  function moveTo(next) {
    const from = state;
    state = next;
    generation++;
    outcomes = [];
    if (next === 'open') openedAt = now();
    onStateChange(from, next);
  }

  function current() {
    if (state === 'open' && now() - openedAt >= openMs) moveTo('half-open');
    return state;
  }

  function record(failed) {
    const t = now();
    outcomes.push({ at: t, failed });
    outcomes = outcomes.filter((o) => o.at > t - windowMs);
    const failures = outcomes.filter((o) => o.failed).length;
    if (outcomes.length >= minimumCalls && failures / outcomes.length >= failureRate) moveTo('open');
  }

  async function call(fn, { signal } = {}) {
    const s = current();
    if (s === 'open' || (s === 'half-open' && probing)) {
      throw new ResilienceError('breaker_open', 'circuit breaker is open');
    }
    const started = generation;
    if (s === 'half-open') {
      probing = true;
      try {
        const value = await fn();
        if (generation === started && !signal?.aborted) moveTo('closed');
        return value;
      } catch (err) {
        if (generation === started && !signal?.aborted) moveTo(isFailure(err) ? 'open' : 'closed');
        throw err;
      } finally {
        probing = false;
      }
    }
    try {
      const value = await fn();
      if (generation === started && !signal?.aborted) record(false);
      return value;
    } catch (err) {
      if (generation === started && !signal?.aborted) record(isFailure(err));
      throw err;
    }
  }

  return {
    call,
    state: current,
    stats() {
      const s = current();
      return { state: s, calls: outcomes.length, failures: outcomes.filter((o) => o.failed).length };
    },
  };
}

// A bulkhead: at most `limit` calls run at once, and at most `queue` more wait for a slot, in order.
// Any more are refused at once with code 'bulkhead_full'. Give each dependency its own, so a slow
// one fills only its own slots and leaves the rest of the app its connections, memory and time.
// Its call is run(fn): fn takes no arguments, and may throw at once or return a plain value instead
// of a promise.
export function createBulkhead({ limit, queue = 0 }) {
  let active = 0;
  const waiting = []; // resolve functions, first come first served

  async function run(fn) {
    if (active < limit) {
      active++;
    } else if (waiting.length < queue) {
      await new Promise((resolve) => waiting.push(resolve)); // the slot is handed over, still counted in active
    } else {
      throw new ResilienceError('bulkhead_full', `bulkhead full: ${active} running, ${waiting.length} waiting`);
    }
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  return { run, stats: () => ({ active, waiting: waiting.length }) };
}

// Retries a timeout or an error marked retryable, but never a refusal from the breaker or the bulkhead.
export const isRetryable = (err) => err?.code === 'timeout' || err?.retryable === true;

// One call to a dependency, with every pattern in the order that makes each one useful:
// the retry loop, with its budget, outside; then the bulkhead, so a call waiting for a slot doesn't
// count against the dependency; then the breaker; then a timeout on each attempt. Each part is optional.
// The caller's signal goes to the breaker too, so a client that hangs up isn't counted as a failure
// of the dependency. And an attempt keeps its bulkhead slot until fn itself settles, not only until
// the timeout gives up on it: a fn that ignores its signal is still using the dependency.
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
  // One attempt: the breaker, then the timeout, then fn. `started` is set to fn's own promise.
  const guarded = (started) => {
    const attempt = () => withTimeout((s) => started(Promise.resolve().then(() => fn(s))), timeoutMs, { signal });
    return breaker ? breaker.call(attempt, { signal }) : attempt();
  };
  // In the bulkhead, the caller gets the attempt's outcome at once, and the slot is freed only once
  // fn's own promise settles too.
  const inBulkhead = () =>
    new Promise((resolve, reject) => {
      bulkhead
        .run(async () => {
          let work = null;
          const outcome = guarded((p) => (work = p));
          outcome.then(resolve, reject);
          await outcome.catch(() => {});
          await work?.catch(() => {});
        })
        .catch(reject); // only a refusal from the bulkhead itself gets here
    });
  for (let n = 0; ; n++) {
    try {
      return await (bulkhead ? inBulkhead() : guarded((p) => p));
    } catch (err) {
      if (n >= retries || !retryable(err) || signal?.aborted || (budget && !budget.tryRetry())) throw err;
      await sleep(backoffDelay(n, { baseMs, capMs, random }), signal);
    }
  }
}
