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
// the caller's own signal aborts first, it rejects at once with that signal's reason, and fn's signal
// aborts with the same reason. If fn finishes in time, its signal is left alone: fn may have returned a
// stream that still reads through it, as Chapter 41's do. Either way, no timer or listener is left
// behind once it settles.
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

// What happened in the last windowMs, oldest first: each entry has the time it came, `at`. Cutting the
// front off a long array moves all the rest, so old entries are skipped by an index, and cut off only
// once they are half of the array: forgetting one costs the same however full the window is.
function slidingWindow(windowMs) {
  let entries = [];
  let first = 0; // the index of the oldest entry still in the window
  return {
    size: () => entries.length - first,
    add: (entry) => entries.push(entry),
    // Forgets the entries that have left the window as of t, and calls `left` with each.
    prune(t, left = () => {}) {
      while (first < entries.length && entries[first].at <= t - windowMs) left(entries[first++]);
      if (first > entries.length / 2) {
        entries = entries.slice(first);
        first = 0;
      }
    },
  };
}

// A retry budget, as Finagle and the SRE book describe it: retries may add at most `ratio` to the
// requests of the last windowMs, plus, on top of that, a floor of minPerSecond so a quiet client can
// still retry. recordRequest() counts a first attempt. tryRetry() says whether one more retry fits, and
// counts it if so. stats() returns { requests, retries, allowed }: the counts still in the window, and
// the allowance they give. Forget old requests as you record new ones too: while nothing fails, nobody
// calls tryRetry, and the list would grow for as long as the process runs. Without a budget, every
// client retrying three times turns an overloaded server's 1,000 requests a second into 4,000.
export function createRetryBudget({ ratio = 0.1, minPerSecond = 1, windowMs = 10_000, now = () => performance.now() } = {}) {
  const requests = slidingWindow(windowMs); // first attempts
  const retries = slidingWindow(windowMs);
  const allowed = () => (minPerSecond * windowMs) / 1000 + ratio * requests.size();
  return {
    recordRequest() {
      const t = now();
      requests.prune(t);
      requests.add({ at: t });
    },
    tryRetry() {
      const t = now();
      requests.prune(t);
      retries.prune(t);
      if (retries.size() + 1 > allowed()) return false;
      retries.add({ at: t });
      return true;
    },
    stats() {
      const t = now();
      requests.prune(t);
      retries.prune(t);
      return { requests: requests.size(), retries: retries.size(), allowed: allowed() };
    },
  };
}

// A circuit breaker. Closed, it lets calls through and remembers how each of the last windowMs ended.
// Once at least minimumCalls are in the window and failureRate of them failed, it opens: every call is
// refused at once, with a ResilienceError whose code is 'breaker_open' and whose message is
// 'circuit breaker is open' (server.mjs's log looks for those words), so a broken dependency costs
// nothing and gets a rest. After openMs it is half-open: one call goes through as a probe, and the
// others are still refused. If the probe succeeds, the breaker closes with an empty window; if it
// fails, it opens again. isFailure(err) decides which errors are failures; any other error counts as a
// success, since the dependency answered: a 404 means it works. Two kinds of call don't count when
// they end, as a success or a failure: one that started before the breaker last changed state (it
// measured the old state), and one whose caller gave up, so that `signal`, if call was given one, is
// aborted (it measured nothing). A probe whose caller gave up leaves the breaker half-open, ready for
// another.
// The breaker has three methods:
// - call(fn, { signal }) returns fn's value, or throws the very error fn threw. fn takes no arguments,
//   and may throw at once or return a plain value instead of a promise; signal is optional. fn must
//   settle, so put a timeout inside it: a probe that never ends leaves the breaker refusing for good.
// - state() returns 'closed', 'open' or 'half-open', as of now; onStateChange(from, to) gets the same words.
// - stats() returns { state, calls, failures }: how many outcomes are in the window now, and how many of
//   them failed. Both are 0 unless it's closed.
// It runs on every call to the dependency, so it must be cheap: don't go through the whole window each
// time, which at 5,000 calls a second is 50,000 outcomes. Drop old outcomes from the front, and keep a
// running count of the failures.
export function createCircuitBreaker({
  failureRate = 0.5,
  minimumCalls = 10,
  windowMs = 10_000,
  openMs = 5_000,
  isFailure = () => true,
  now = () => performance.now(),
  onStateChange = () => {},
} = {}) {
  let state = 'closed';
  let openedAt = 0;
  let probing = false;
  let generation = 0; // goes up at every change of state
  let outcomes = slidingWindow(windowMs); // { at, failed } of calls that ended in the current closed state
  let failures = 0; // how many of them failed, counted as they come and go

  function moveTo(next) {
    const from = state;
    state = next;
    generation++;
    outcomes = slidingWindow(windowMs);
    failures = 0;
    if (next === 'open') openedAt = now();
    onStateChange(from, next);
  }

  function current() {
    if (state === 'open' && now() - openedAt >= openMs) moveTo('half-open');
    return state;
  }

  function prune(t) {
    outcomes.prune(t, (old) => {
      if (old.failed) failures--;
    });
  }

  function record(failed) {
    const t = now();
    prune(t);
    outcomes.add({ at: t, failed });
    if (failed) failures++;
    if (outcomes.size() >= minimumCalls && failures / outcomes.size() >= failureRate) moveTo('open');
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
      prune(now());
      return { state: s, calls: outcomes.size(), failures };
    },
  };
}

// A bulkhead: at most `limit` calls run at once, and at most `queue` more wait for a slot, in order.
// Any more are refused at once with code 'bulkhead_full'. Give each dependency its own, so a slow
// one fills only its own slots and leaves the rest of the app its connections, memory and time.
// The bulkhead has two methods:
// - run(fn, { signal }) returns fn's value, or throws fn's error. fn takes no arguments, and may throw at
//   once or return a plain value instead of a promise; signal is optional. If signal aborts before fn
//   starts, even before run was called, run rejects with the signal's reason, fn never runs, and its
//   place in the queue is free again: a caller who has left mustn't keep others out. Once fn runs, the
//   signal changes nothing here, and fn keeps its slot until it settles.
// - stats() returns { active, waiting }: how many calls run now, and how many wait.
export function createBulkhead({ limit, queue = 0 }) {
  let active = 0;
  const waiting = []; // one function for each call that waits, first come first served: calling it starts the call

  // Waits in the queue until a call that ends hands its slot over, still counted in active.
  function turn(signal) {
    return new Promise((resolve, reject) => {
      const leave = () => {
        waiting.splice(waiting.indexOf(start), 1);
        reject(signal.reason);
      };
      const start = () => {
        signal?.removeEventListener('abort', leave);
        resolve();
      };
      waiting.push(start);
      signal?.addEventListener('abort', leave, { once: true });
    });
  }

  async function run(fn, { signal } = {}) {
    if (signal?.aborted) throw signal.reason; // its listener would never fire
    if (active < limit) {
      active++;
    } else if (waiting.length < queue) {
      await turn(signal);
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
// A call waits for its bulkhead slot at most timeoutMs too, and then fails with code 'bulkhead_full':
// behind a call that never ends, it would wait forever. The caller's signal goes to the bulkhead, so a
// client that hangs up leaves the queue, and to the breaker, so it isn't counted as a failure of the
// dependency. And an attempt keeps its bulkhead slot until fn itself settles, not only until the
// timeout gives up on it: a fn that ignores its signal is still using the dependency.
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
      const patience = new AbortController(); // ends the wait for a slot after timeoutMs
      const timer = setTimeout(() => {
        patience.abort(new ResilienceError('bulkhead_full', `bulkhead full: waited ${timeoutMs} ms for a slot`));
      }, timeoutMs);
      bulkhead
        .run(async () => {
          clearTimeout(timer); // it has its slot
          let work = null;
          const outcome = guarded((p) => (work = p));
          outcome.then(resolve, reject);
          await outcome.catch(() => {});
          await work?.catch(() => {});
        }, { signal: signal ? AbortSignal.any([signal, patience.signal]) : patience.signal })
        .catch((err) => { // it never started: refused, tired of waiting, or its caller left
          clearTimeout(timer);
          reject(err);
        });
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
