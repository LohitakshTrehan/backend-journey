// What can go wrong when calling a model (Chapter 41), as one kind of error the rest of the app can
// reason about: a code, whether trying again could help, and how long the provider asked us to wait.
import { retryAfterMs } from '../backoff.mjs';

// Codes: rate_limited (429), unavailable (a 5xx, or the network failed), bad_request (another 4xx:
// fix the request, don't retry), model_error (the provider reported an error inside the stream) and
// incomplete (the stream ended before the model said it was done).
export class ModelError extends Error {
  constructor(code, message, { status = null, retryable = false, retryAfterMs: wait = null } = {}) {
    super(message);
    this.name = 'ModelError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = wait;
  }
}

export const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

// A provider's error response as a ModelError. The wait comes from Retry-After if the provider sent
// one, or else from Google's RetryInfo detail ("retryDelay": "26s") in a Gemini error's JSON body.
export function errorFromResponse(res, bodyText, now = Date.now()) {
  let message = bodyText.slice(0, 500);
  let wait = retryAfterMs(res.headers.get('retry-after'), now);
  try {
    const body = JSON.parse(bodyText);
    const error = body.error;
    if (typeof error === 'string') message = error; // Ollama: { "error": "model 'x' not found" }
    else if (error && typeof error === 'object') {
      message = error.message ?? message; // Google: { "error": { "code", "message", "status", "details" } }
      const info = (error.details ?? []).find((d) => typeof d?.retryDelay === 'string');
      const seconds = info && /^(\d+(?:\.\d+)?)s$/.exec(info.retryDelay);
      if (wait === null && seconds) wait = Math.round(Number(seconds[1]) * 1000);
    }
  } catch {}
  const status = res.status;
  const code = status === 429 ? 'rate_limited' : status >= 500 ? 'unavailable' : 'bad_request';
  return new ModelError(code, `${status}: ${message}`, { status, retryable: RETRYABLE_STATUSES.has(status), retryAfterMs: wait });
}

// A network failure (no response at all) as a ModelError, unless the caller aborted: then the abort's
// own reason is the error, so callers can tell "I gave up" from "it broke".
export function networkError(err, signal) {
  if (signal?.aborted) return signal.reason;
  return new ModelError('unavailable', `network: ${err.cause?.message ?? err.message}`, { retryable: true });
}
