// Retrying politely (Chapter 28). When a server sheds load, its clients decide what happens next. If
// each retries at once, or all wait the same fixed time, the refused requests come back in one wave
// and knock the server over again. Exponential backoff waits longer after each failure; full jitter
// picks a random wait below that, so a crowd refused together comes back spread out.

// Full jitter: a random wait from 0 up to min(capMs, baseMs × 2^attempt), attempt counting from 0, or up
// to atLeastMs if that's longer. fetchWithRetry passes the server's Retry-After as atLeastMs, so a crowd
// told to wait the same time comes back spread over as long again, not all at once.
export function backoffDelay(attempt, { baseMs = 200, capMs = 20_000, random = Math.random, atLeastMs = 0 } = {}) {
  // TODO (Chapter 28): Math.floor of random() times the larger of atLeastMs and the smaller of capMs and
  // baseMs × 2^attempt.
  return 0;
}

// Retry-After, in milliseconds: either a number of seconds, or an HTTP date (RFC 9110). Null if the
// header is missing or unreadable.
export function retryAfterMs(value, now = Date.now()) {
  // TODO (Chapter 28): null for a missing header; whole seconds ("3") times 1000. Otherwise it should be
  // a date, which starts with the day's name: return null unless it starts with three letters. Date.parse
  // it, adding " GMT" when it doesn't end with GMT (the asctime form has no zone, and means GMT), and
  // return the milliseconds from now until then (0 if that's past), or null if it isn't a date.
  return null;
}

// A wait that ends early, with the signal's reason, if the caller aborts.
export function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
// Methods that RFC 9110 defines as idempotent: sending one twice has the effect of sending it once.
// TRACE is one too, but fetch refuses to send it.
const IDEMPOTENT = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
// A body that can be read only once, a browser's stream or Node's: the first attempt uses it up.
const isStream = (body) => body instanceof ReadableStream || typeof body?.[Symbol.asyncIterator] === 'function';

// fetch, retried up to `retries` times on 429, 502, 503, 504 or a network error: the default of 2 makes
// three attempts in all. Only an idempotent request is retried, or one with an Idempotency-Key header
// (Chapter 10), because a POST that failed with no answer may already have run. Each wait is the
// server's Retry-After, if it sent one, up to capMs, plus jitter spread over at least as long again. A
// request the caller aborts stops at once. Returns the last response, or throws the last network error.
// It takes a URL and fetch's options, not a Request object, whose method it wouldn't see.
export async function fetchWithRetry(url, init = {}, { retries = 2, baseMs = 200, capMs = 20_000, random = Math.random, now = Date.now, sleep = pause, fetch: send = fetch } = {}) {
  // TODO (Chapter 28): a loop over attempts 0, 1, 2 ...
  // - Call send(url, init); a throw is a network error, unless init.signal is aborted: then the caller
  //   canceled the request, so throw at once.
  // - Return the response (or throw the error) when it succeeded, when the request isn't retryable, or
  //   when attempt has reached `retries`. RETRY_STATUSES and network errors are what failed. A request is
  //   retryable if its method is in IDEMPOTENT or it has an Idempotency-Key header, and its body isn't a
  //   stream (isStream), which can't be sent twice.
  // - Otherwise cancel the response's body, ignoring an error from cancel() (.catch(() => {})): the body
  //   may have failed already. Then sleep(ms, init.signal) for `asked`, retryAfterMs(its Retry-After
  //   header, now()), or 0 if there was none, but no more than capMs, plus
  //   backoffDelay(attempt, { baseMs, capMs, random, atLeastMs: asked }).
  return send(url, init);
}
