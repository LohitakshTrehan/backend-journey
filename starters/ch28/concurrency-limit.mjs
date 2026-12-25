// Load shedding with priorities (Chapter 28). A fixed concurrency limit: at most `limit` requests run at
// once in this process. A request over the limit waits in its priority's queue for at most maxWaitMs,
// and a freed slot goes to the oldest waiter of the highest priority. `reserved` slots are kept for
// critical requests, so a flood of cheap reads can never take every slot. A request that can't get a
// slot is shed: refused at once, with 503 and Retry-After, before it costs anything.

export const PRIORITIES = ['critical', 'normal', 'low'];

// Why a request was shed: 'queue full' or 'waited too long'.
export class Overloaded extends Error {
  constructor(priority, reason) {
    super(`overloaded: ${priority} request shed, ${reason}`);
    this.name = 'Overloaded';
    this.priority = priority;
    this.reason = reason;
  }
}

// queueLimits says how many requests of each priority may wait: one you leave out keeps its default.
// Low is 0 by default: a low-priority request either runs now or is shed now, because it's the first
// thing to give up under load.
export function createConcurrencyLimit({ limit, reserved = 0, maxWaitMs = 100, queueLimits = {} }) {
  queueLimits = { critical: 100, normal: 50, low: 0, ...queueLimits };
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('limit must be a whole number, 1 or more');
  if (!Number.isInteger(reserved) || reserved < 0 || reserved >= limit) throw new RangeError('reserved must be a whole number from 0 to limit - 1');
  let inFlight = 0;
  const queues = { critical: [], normal: [], low: [] };
  const counts = () => ({ critical: 0, normal: 0, low: 0 });
  const admitted = counts();
  const shed = counts();

  // Critical requests may use every slot; the others leave the reserved ones free.
  const hasSlot = (priority) => inFlight < (priority === 'critical' ? limit : limit - reserved);

  // A release function that frees its slot once, however many times it's called.
  function slot(priority) {
    inFlight++;
    admitted[priority]++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      inFlight--;
      admitNext();
    };
  }

  function admitNext() {
    // TODO (Chapter 28): while a slot is free, hand it to the oldest waiter of the highest priority:
    // go through PRIORITIES in order, and for each, while its queue has waiters and hasSlot(priority),
    // take the first waiter, call waiter.settle() (it stops its timer), then waiter.resolve(slot(priority)).
  }

  // Resolves with a release function once the request may run, or rejects with Overloaded. If `signal`
  // aborts while the request waits (its client went away), it leaves the queue and rejects with AbortError.
  function acquire(priority = 'normal', { signal } = {}) {
    if (!PRIORITIES.includes(priority)) throw new TypeError(`unknown priority ${priority}`);
    // TODO (Chapter 28):
    // 1. If hasSlot(priority), resolve at once with slot(priority). (A release hands a slot straight to
    //    a waiter, so a free slot means nobody who could use it is waiting.)
    // 2. If this priority's queue already holds queueLimits[priority] waiters, count it in shed and
    //    reject with new Overloaded(priority, 'queue full').
    // 3. Otherwise return a promise and push a waiter { resolve, settle } onto queues[priority]:
    //    - after maxWaitMs, take it out of the queue, count it in shed, and reject with
    //      new Overloaded(priority, 'waited too long');
    //    - if `signal` aborts first (or already has), take it out of the queue and reject with
    //      new DOMException('The client went away', 'AbortError');
    //    - settle() clears the timer and removes the abort listener: admitNext calls it.
    return Promise.reject(new Error('TODO: acquire'));
  }

  const stats = () => ({
    inFlight,
    waiting: Object.fromEntries(PRIORITIES.map((p) => [p, queues[p].length])),
    admitted: { ...admitted },
    shed: { ...shed },
  });
  return { acquire, stats, limit, reserved };
}

// Which priority a request of the notes app gets. Signing in and writing are critical: someone is
// waiting to get in or to save their work, and a CORS preflight (OPTIONS) goes with the write it asks
// about. Reading one note, or who you're signed in as, is normal. Lists, searches by tag, job status,
// imports (Chapter 7's and Chapter 9's) and static files are low: they can be retried, or wait. A route
// you add later is low if it only reads, and critical otherwise: give a slow one, such as a call to
// another service, a line of its own here, or a few of its requests can hold the reserved slots.
export function defaultPriority(req) {
  // Read the path as Express matches it, ignoring case and one slash at the end. Otherwise an import sent
  // to /notes/import/ would count as a write, and take the slots kept for those.
  const path = req.path.toLowerCase().replace(/(.)\/$/, '$1');
  if (path.startsWith('/auth/')) return req.method === 'GET' || req.method === 'HEAD' ? 'normal' : 'critical';
  if (path.startsWith('/imports') || path.startsWith('/jobs') || path === '/notes/import') return 'low';
  if (req.method !== 'GET' && req.method !== 'HEAD') return 'critical';
  if (/^\/notes\/[^/]+$/.test(path)) return 'normal';
  return 'low';
}

// Express middleware. A shed request gets 503, a Retry-After of 1 to 3 seconds, chosen at random so
// that the clients refused together don't all come back together, and { error: { code: 'overloaded' } }.
export function concurrencyLimit({ limiter, priorityOf = defaultPriority, retryAfterSeconds = () => 1 + Math.floor(Math.random() * 3) }) {
  return async (req, res, next) => {
    // TODO (Chapter 28):
    // 1. Make an AbortController, and abort it on res 'close' (the response finished or the client left).
    // 2. await limiter.acquire(priorityOf(req), { signal }). If it rejects with AbortError, just return.
    //    If it rejects with Overloaded, set Retry-After to retryAfterSeconds() and answer 503 with
    //    { error: { code: 'overloaded', message: 'The service is busy. Try again in a moment.' } }.
    //    Pass any other error to next(err).
    // 3. If the signal aborted while you waited, call release() and return. Otherwise call release on
    //    res 'close', and next().
    next();
  };
}
