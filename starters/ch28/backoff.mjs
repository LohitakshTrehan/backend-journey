// Retrying politely (Chapter 28). When a server sheds load, its clients decide what happens next. If
// each retries at once, or all wait the same fixed time, the refused requests come back in one wave
// and knock the server over again. Exponential backoff waits longer after each failure; full jitter
// picks a random wait below that, so a crowd refused together comes back spread out.

// Full jitter: a random wait from 0 up to min(capMs, baseMs × 2^attempt), attempt counting from 0.
export function backoffDelay(attempt, { baseMs = 200, capMs = 20_000, random = Math.random } = {}) {
  // TODO (Chapter 28): Math.floor of random() times the smaller of capMs and baseMs × 2^attempt.
  return 0;
}

// Retry-After, in milliseconds: either a number of seconds, or an HTTP date (RFC 9110). Null if the
// header is missing or unreadable.
export function retryAfterMs(value, now = Date.now()) {
  // TODO (Chapter 28): null for a missing header; whole seconds ("3") times 1000; otherwise Date.parse
  // it, and return the milliseconds from now until then (0 if that's past), or null if it isn't a date.
  return null;
}

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
// Methods that RFC 9110 defines as idempotent: sending one twice has the effect of sending it once.
const IDEMPOTENT = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);

// fetch, retried up to `retries` times on 429, 502, 503, 504 or a network error. Only an idempotent
// request is retried, or one with an Idempotency-Key header (Chapter 10), because a POST that failed
// with no answer may already have run. Each wait is the server's Retry-After, if it sent one, plus
// full jitter. Returns the last response, or throws the last network error.
export async function fetchWithRetry(url, init = {}, { retries = 3, baseMs = 200, capMs = 20_000, random = Math.random, now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), fetch: send = fetch } = {}) {
  // TODO (Chapter 28): a loop over attempts 0, 1, 2 ...
  // - Call send(url, init); a throw is a network error.
  // - Return the response (or throw the error) when it succeeded, when the request isn't retryable
  //   (not in IDEMPOTENT and no Idempotency-Key header), or when attempt has reached `retries`.
  //   RETRY_STATUSES and network errors are what failed.
  // - Otherwise cancel the response's body, and sleep for retryAfterMs(its Retry-After header, now()),
  //   or 0 if there was none, plus backoffDelay(attempt, { baseMs, capMs, random }).
  return send(url, init);
}
