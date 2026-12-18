// Chapter 28's backoff, unchanged: a client that reconnects after a server dies waits a random time
// below an exponentially growing cap, so thousands of clients that lost one server don't all come
// back to the next server in the same instant.

// Full jitter: a random wait from 0 up to min(capMs, baseMs × 2^attempt), attempt counting from 0, or up
// to atLeastMs if that's longer.
export function backoffDelay(attempt, { baseMs = 200, capMs = 20_000, random = Math.random, atLeastMs = 0 } = {}) {
  return Math.floor(random() * Math.max(atLeastMs, Math.min(capMs, baseMs * 2 ** attempt)));
}
