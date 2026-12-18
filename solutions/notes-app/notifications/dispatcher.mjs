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
// the difference it finds. A time the clocks skip, such as 02:30 on the night they go forward, has
// no moment of its own, so it returns the later of the two it tries.
export function atLocalMinutes(guess, minutes, timeZone) {
  const gap = (at) => ((minutes - localTime(new Date(at), timeZone).minutes + 720 + 1440) % 1440) - 720;
  const off = gap(guess.getTime());
  if (off === 0) return guess;
  const moved = guess.getTime() + off * 60_000;
  return gap(moved) === 0 ? new Date(moved) : new Date(Math.max(guess.getTime(), moved));
}

// When the user's quiet hours end, if `now` is inside them; null otherwise. quiet is { start, end,
// timeZone }, with start and end in minutes after local midnight, or null for none. The window
// includes start and excludes end, and wraps past midnight when start is after end (22:00 to 07:00).
export function quietUntil(now, quiet) {
  if (!quiet || quiet.start === quiet.end) return null;
  const { minutes, intoMinuteMs } = localTime(now, quiet.timeZone);
  const inside = quiet.start < quiet.end
    ? minutes >= quiet.start && minutes < quiet.end
    : minutes >= quiet.start || minutes < quiet.end;
  if (!inside) return null;
  const left = (quiet.end - minutes + 1440) % 1440;
  return atLocalMinutes(new Date(now.getTime() + left * 60_000 - intoMinuteMs), quiet.end, quiet.timeZone);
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
    const note = await store.rememberNote(event);
    if (!note.tags.length) return 0;
    const watches = await store.watchesFor(event.ownerId, note.tags);
    if (!watches.length) return 0;
    const prefs = await store.preferencesOf(event.ownerId);
    if (!prefs) return 0;
    const wanted = new Set(watches.flatMap((w) => w.channels));
    const notBefore = quietUntil(now(), prefs.quiet) ?? now();
    const { title, body } = render(event, note, watches.map((w) => w.tag));
    let added = 0;
    for (const channel of CHANNELS) {
      const recipient = recipientFor(prefs, channel);
      if (!wanted.has(channel) || !prefs.channels.includes(channel) || !recipient) continue;
      const fresh = await store.addDelivery({ eventId: event.id, userId: event.ownerId, channel, recipient, title, body, notBefore });
      if (fresh) added += 1;
    }
    return added;
  }

  // Sends one leased delivery, and records the outcome: 'sent', 'retry' or 'dead'.
  async function attempt(delivery) {
    const attempts = delivery.attempts + 1;
    try {
      const { id } = await providers[delivery.channel].send({
        to: delivery.recipient,
        title: delivery.title,
        body: delivery.body,
        idempotencyKey: `${delivery.eventId}:${delivery.userId}:${delivery.channel}:${delivery.generation}`,
        signal: AbortSignal.timeout(timeoutMs),
      });
      await store.markSent(delivery, { attempts, providerId: id, at: now() });
      return 'sent';
    } catch (err) {
      const error = err.message;
      if (err.retryable === false || attempts >= maxAttempts) {
        await store.markDead(delivery, { attempts, error });
        return 'dead';
      }
      const asked = err.retryAfterMs ?? 0;
      const wait = asked + backoffDelay(attempts - 1, { ...backoff, random, atLeastMs: asked });
      await store.scheduleRetry(delivery, { attempts, error, at: new Date(now().getTime() + wait) });
      return 'retry';
    }
  }

  // Sends every delivery due now, up to limit, at once, and counts the outcomes. Quiet hours are
  // checked again here, with the user's preferences as they are now: a retry, a backlog left by an
  // outage, or a redrive can come due inside them. A delivery that comes due in quiet hours is put
  // back until they end, without spending an attempt, and isn't counted.
  async function runOnce({ limit = 50 } = {}) {
    const due = await store.claimDue(now(), { limit, leaseMs: timeoutMs * 2 });
    const quietEnds = new Map();
    for (const { userId } of due) {
      if (!quietEnds.has(userId)) quietEnds.set(userId, quietUntil(now(), (await store.preferencesOf(userId))?.quiet));
    }
    const ready = [];
    for (const delivery of due) {
      const until = quietEnds.get(delivery.userId);
      if (until) await store.postpone(delivery, until);
      else ready.push(delivery);
    }
    const outcomes = await Promise.all(ready.map(attempt));
    const count = { sent: 0, retry: 0, dead: 0 };
    for (const outcome of outcomes) count[outcome] += 1;
    if (ready.length) log(`dispatched ${ready.length}: ${JSON.stringify(count)}`);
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
