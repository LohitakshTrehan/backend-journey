// Fake email, SMS and push providers (Chapter 32), which fail on cue. A real service would call an
// email API, an SMS gateway and a push service here; each fails in the same few ways these do.

// A provider's refusal. retryable says whether trying again later can work; retryAfterMs is the
// provider's own wait, from a 429's Retry-After.
export class ProviderError extends Error {
  constructor(message, { retryable = true, retryAfterMs = null, code = 'failed' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
    this.code = code;
  }
}

// A fake provider for one channel. By default each send succeeds. provider.next(...outcomes) queues
// what the next sends do, one outcome each:
//   'ok'                          delivered
//   'fail'                        a 503: not delivered, try again later
//   { kind: 'rate-limit', retryAfterMs }  a 429: not delivered, wait at least retryAfterMs
//   'reject'                      a 400, such as a bad address: never try again
//   'timeout'                     delivered, but the answer never comes: send waits until its signal aborts
// Like the providers that take an idempotency key, it delivers each key once: a second send with a
// key it has seen returns the first message's id. `delivered` maps keys to what was delivered, and
// `attempts` lists every send, with its signal. Like fetch, it fails at once if the signal has
// already aborted.
export function createFakeProvider(channel) {
  const script = [];
  const delivered = new Map();
  const attempts = [];
  return {
    channel,
    delivered,
    attempts,
    next(...outcomes) {
      script.push(...outcomes);
    },
    async send({ to, title, body, idempotencyKey, signal }) {
      attempts.push({ to, idempotencyKey, signal });
      signal?.throwIfAborted();
      const step = script.shift() ?? 'ok';
      const outcome = typeof step === 'string' ? { kind: step } : step;
      if (outcome.kind === 'fail') {
        throw new ProviderError(`${channel} provider: 503 Service Unavailable`, { code: 'unavailable' });
      }
      if (outcome.kind === 'rate-limit') {
        throw new ProviderError(`${channel} provider: 429 Too Many Requests`, {
          code: 'rate_limited',
          retryAfterMs: outcome.retryAfterMs ?? 30_000,
        });
      }
      if (outcome.kind === 'reject') {
        throw new ProviderError(`${channel} provider: 400 invalid recipient ${to}`, { retryable: false, code: 'rejected' });
      }
      if (!delivered.has(idempotencyKey)) {
        delivered.set(idempotencyKey, { id: `${channel}-${delivered.size + 1}`, to, title, body });
      }
      if (outcome.kind === 'timeout') {
        await new Promise((resolve, reject) => {
          if (signal?.aborted) reject(signal.reason);
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }
      return { id: delivered.get(idempotencyKey).id };
    },
  };
}

// The three fake providers, keyed by channel.
export function fakeProviders() {
  return { email: createFakeProvider('email'), sms: createFakeProvider('sms'), push: createFakeProvider('push') };
}
