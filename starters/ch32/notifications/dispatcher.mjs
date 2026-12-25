// The dispatcher (Chapter 32). handleEvent turns each note event into deliveries, one per user and
// channel; runOnce sends the deliveries that are due, retries failures with Chapter 28's backoff,
// and moves the ones that can't be sent to the dead-letter queue.
import { backoffDelay } from '../backoff.mjs';
import { createNotificationStore } from './store.mjs';

export const CHANNELS = ['email', 'sms', 'push'];

// Where a channel's message goes, from the user's preferences, or null if they gave none.
export function recipientFor(prefs, channel) {
  return { email: prefs.email, sms: prefs.phone, push: prefs.pushToken }[channel] ?? null;
}

// The time in a time zone, as minutes after local midnight, and how far into that minute it is, in
// milliseconds. Every time zone in use today is a whole number of minutes from UTC.
export function localTime(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { minutes: get('hour') * 60 + get('minute'), intoMinuteMs: now.getUTCSeconds() * 1000 + now.getUTCMilliseconds() };
}

// Corrects a guess at when the local time in a time zone reaches `minutes` (after local midnight).
// A guess made by counting minutes forward is an hour off when the clocks change in between: on the
// night they go back, counting 8 hours from 23:00 reaches 06:00, not 07:00. This moves the guess by
// the difference it finds. A time the clocks skip, such as 02:30 on the night they jump from 02:00
// to 03:00, has no moment of its own: the local time passes it at the jump, so it returns the jump.
export function atLocalMinutes(guess, minutes, timeZone) {
  const gap = (at) => ((minutes - localTime(new Date(at), timeZone).minutes + 720 + 1440) % 1440) - 720;
  const off = gap(guess.getTime());
  if (off === 0) return guess;
  const moved = guess.getTime() + off * 60_000;
  if (gap(moved) === 0) return new Date(moved);
  // Skipped: of the two tries, one is before the jump, with the time still ahead (gap above 0), and
  // one after it, with the time already past. Halve the minutes between them down to the jump.
  let before = Math.min(guess.getTime(), moved);
  let after = Math.max(guess.getTime(), moved);
  while (after - before > 60_000) {
    const middle = before + Math.floor((after - before) / 120_000) * 60_000;
    if (gap(middle) > 0) before = middle;
    else after = middle;
  }
  return new Date(after);
}

// When the user's quiet hours end, if `now` is inside them; null otherwise. quiet is { start, end,
// timeZone }, with start and end in minutes after local midnight, or null for none. The window
// includes start and excludes end, and wraps past midnight when start is after end (22:00 to 07:00).
export function quietUntil(now, quiet) {
  // TODO (Chapter 32):
  // 1. No quiet hours (quiet is null, or start equals end): return null.
  // 2. Take the local minutes and intoMinuteMs from localTime(now, quiet.timeZone).
  // 3. Decide whether minutes is inside the window: start <= minutes < end when start < end;
  //    when start > end the window wraps past midnight, so minutes >= start or minutes < end.
  //    Outside: return null.
  // 4. Inside: the end is (end - minutes + 1440) % 1440 minutes ahead, less intoMinuteMs. That's a
  //    guess, an hour off on a night the clocks change: return atLocalMinutes(the guess as a Date,
  //    quiet.end, quiet.timeZone), which corrects it.
  return null;
}

// The words of a notification.
export function render(event, note, tags) {
  const verb = { 'note.created': 'created', 'note.updated': 'updated', 'note.deleted': 'deleted' }[event.type] ?? 'changed';
  const name = note.title || 'Untitled';
  return {
    title: `Note ${verb}: ${name}`,
    body: `Your note "${name}", tagged ${tags.join(', ')}, was ${verb}.`,
  };
}

export function createDispatcher({
  pool,
  providers,
  now = () => new Date(),
  maxAttempts = 5,
  timeoutMs = 5000,
  backoff = { baseMs: 1000, capMs: 60_000 },
  random = Math.random,
  log = () => {},
}) {
  const store = createNotificationStore(pool);

  // Turns one note event into deliveries, and returns how many it added. Called for every event on
  // the bus, perhaps more than once for the same event.
  async function handleEvent(event) {
    // TODO (Chapter 32):
    // 1. const note = await store.rememberNote(event): the note's { title, tags }, for a delete too.
    //    Call it for every event, even one with no tags, so a removed tag is forgotten. No tags:
    //    return 0.
    // 2. The owner's watches on those tags (store.watchesFor(event.ownerId, note.tags)), and their
    //    preferences (store.preferencesOf). No watches or no preferences: return 0.
    // 3. The channels to use: every channel any matched watch names, that prefs.channels allows,
    //    and that recipientFor(prefs, channel) has an address for.
    // 4. notBefore: quietUntil(now(), prefs.quiet), or now() outside quiet hours. The words:
    //    render(event, note, the matched watches' tags).
    // 5. store.addDelivery({ eventId: event.id, userId: event.ownerId, channel, recipient, title,
    //    body, notBefore }) for each channel, in CHANNELS order. It returns false for a delivery
    //    that already exists. Return how many were new. If a query fails, let it throw: the bus
    //    delivers the event again, and only the rows that are missing get added.
    return 0;
  }

  // Sends one leased delivery, and records the outcome: 'sent', 'retry' or 'dead'.
  async function attempt(delivery) {
    // TODO (Chapter 32): this is attempt number delivery.attempts + 1.
    // 1. Send with providers[delivery.channel].send({ to: delivery.recipient, title, body,
    //    idempotencyKey, signal }), alone in a try: only what the provider throws is a failed send.
    //    The key names the delivery and its generation,
    //    `${eventId}:${userId}:${channel}:${generation}`, and stays the same on every attempt; a
    //    redrive, or a new address, adds one to the generation. The signal is
    //    AbortSignal.timeout(timeoutMs).
    // 2. It threw: if err.retryable === false, or this was attempt maxAttempts, store.markDead(
    //    delivery, { attempts, error: err.message }) and return 'dead'.
    // 3. Otherwise wait: asked = err.retryAfterMs ?? 0, the provider's own wait, not capped as
    //    fetchWithRetry caps it, and wait = asked + backoffDelay(attempts - 1, { ...backoff,
    //    random, atLeastMs: asked }).
    //    store.scheduleRetry(delivery, { attempts, error: err.message, at: now() + wait, as a
    //    Date }), and return 'retry'.
    // 4. Sent: after the try, store.markSent(delivery, { attempts, providerId: the provider's id,
    //    at: now() }), and return 'sent'. If markSent fails, let it throw: Postgres failed, not the
    //    provider, so this is no retry and no dead letter. The lease ends, and the delivery is sent
    //    again with the same key, which the provider answers without sending it twice.
    throw new Error('TODO: attempt');
  }

  // Sends every delivery due now, up to limit, at once, and counts the outcomes. Each user's
  // preferences are read again here, as they are now: a delivery held through quiet hours, a retry,
  // a backlog left by an outage, or a redrive can come due long after it was made. Then a delivery
  // - whose channel the user has turned off, or has no address for, is cancelled, never to be sent;
  // - that comes due in quiet hours is put back until they end, without spending an attempt;
  // - whose address has changed goes to the new one, as a new generation (so a new key).
  // Only the deliveries attempted are counted. If an outcome can't be recorded, runOnce still waits for
  // every other attempt, then throws that error: nothing goes on after it, so stop() can rely on it.
  async function runOnce({ limit = 50 } = {}) {
    const due = await store.claimDue(now(), { limit, leaseMs: timeoutMs * 2 });
    const users = new Map(); // userId -> { prefs, quietEnd }
    for (const { userId } of due) {
      if (users.has(userId)) continue;
      const prefs = await store.preferencesOf(userId);
      users.set(userId, { prefs, quietEnd: prefs && quietUntil(now(), prefs.quiet) });
    }
    const ready = [];
    let cancelled = 0;
    for (const delivery of due) {
      const { prefs, quietEnd } = users.get(delivery.userId);
      const on = prefs?.channels.includes(delivery.channel) ?? false;
      const recipient = on ? recipientFor(prefs, delivery.channel) : null;
      if (!recipient) {
        const why = on ? `the preferences have no address for ${delivery.channel}` : `${delivery.channel} is turned off in the preferences`;
        await store.cancel(delivery, `cancelled: ${why}`);
        cancelled += 1;
      } else if (quietEnd) {
        await store.postpone(delivery, quietEnd);
      } else {
        const current = recipient === delivery.recipient ? delivery : await store.readdress(delivery, recipient);
        if (current) ready.push(current);
      }
    }
    const outcomes = await Promise.allSettled(ready.map(attempt));
    const count = { sent: 0, retry: 0, dead: 0 };
    for (const outcome of outcomes) if (outcome.status === 'fulfilled') count[outcome.value] += 1;
    if (cancelled) log(`cancelled ${cancelled}: the channel is now off, or has no address`);
    if (ready.length) log(`dispatched ${ready.length}: ${JSON.stringify(count)}`);
    const failed = outcomes.find((outcome) => outcome.status === 'rejected');
    if (failed) throw failed.reason;
    return count;
  }

  let timer = null;
  let running = null;
  function start({ intervalMs = 500 } = {}) {
    timer = setInterval(() => {
      if (running) return;
      running = runOnce()
        .catch((err) => log(`dispatch failed: ${err.message}`))
        .finally(() => {
          running = null;
        });
    }, intervalMs);
  }
  async function stop() {
    clearInterval(timer);
    await running;
  }

  return { handleEvent, attempt, runOnce, start, stop, store };
}

// The service's consumer: subscribes the dispatcher to note events in the 'notifications' group.
export function consume(bus, dispatcher) {
  return bus.subscribe({ group: 'notifications', handler: (event) => dispatcher.handleEvent(event) });
}
