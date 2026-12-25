// Retrying politely (Chapter 28). When a server sheds load, its clients decide what happens next. If
// each retries at once, or all wait the same fixed time, the refused requests come back in one wave
// and knock the server over again. Exponential backoff waits longer after each failure; full jitter
// picks a random wait below that, so a crowd refused together comes back spread out.

// Full jitter: a random wait from 0 up to min(capMs, baseMs × 2^attempt), attempt counting from 0, or up
// to atLeastMs if that's longer. fetchWithRetry passes the server's Retry-After as atLeastMs, so a crowd
// told to wait the same time comes back spread over as long again, not all at once.
export function backoffDelay(attempt, { baseMs = 200, capMs = 20_000, random = Math.random, atLeastMs = 0 } = {}) {
  return Math.floor(random() * Math.max(atLeastMs, Math.min(capMs, baseMs * 2 ** attempt)));
}

// Retry-After, in milliseconds: either a number of seconds, or an HTTP date (RFC 9110). Null if the
// header is missing or unreadable.
export function retryAfterMs(value, now = Date.now()) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  if (!/^[a-z]{3}/i.test(text)) return null; // an HTTP date starts with the day's name; "1.5" is no date
  const at = Date.parse(/GMT$/i.test(text) ? text : `${text} GMT`); // the asctime form has no zone: it means GMT
  return Number.isNaN(at) ? null : Math.max(0, at - now);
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
  const method = (init.method ?? 'GET').toUpperCase();
  const safe = IDEMPOTENT.has(method) || new Headers(init.headers).has('idempotency-key');
  const retryable = safe && !isStream(init.body);
  for (let attempt = 0; ; attempt++) {
    let res = null;
    let error = null;
    try {
      res = await send(url, init);
    } catch (err) {
      if (init.signal?.aborted) throw err; // the caller gave up: don't retry what they canceled
      error = err;
    }
    const failed = error !== null || RETRY_STATUSES.has(res.status);
    if (!failed || !retryable || attempt >= retries) {
      if (error) throw error;
      return res;
    }
    const asked = Math.min((res && retryAfterMs(res.headers.get('retry-after'), now())) ?? 0, capMs);
    await res?.body?.cancel().catch(() => {}); // free the connection: this answer won't be read
    await sleep(asked + backoffDelay(attempt, { baseMs, capMs, random, atLeastMs: asked }), init.signal);
  }
}
