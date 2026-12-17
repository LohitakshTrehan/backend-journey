// Scaling for live events (Chapter 28). decide() says how many copies of the app to run now, from three
// inputs: the schedule (a match you know about days ahead), the load right now (reactive), and a surge
// you were warned about seconds ahead (a wicket, a goal, a push notification about to go out).
// Scaling up happens at once. Scaling down waits for a cooldown and then goes one step at a time, and
// never below a scheduled event's floor until the event and its grace period are over, so a sudden
// drop in load doesn't leave too few copies for the surge that may follow it.
//
// schedule: [{ name, start, end, copies, leadMs, graceMs }], times in milliseconds. From start - leadMs
// to end + graceMs, never run fewer than `copies`. perCopy: requests a second one copy handles at the
// utilization you want (Chapter 25's estimate, measured with a load test). cooldownMs: how long after
// the last scale-up, or the last time the load needed every copy, before any copy is removed.
export function createScaler({ min, max, perCopy, schedule = [], cooldownMs = 10 * 60_000, stepDownEveryMs = 2 * 60_000, stepDown = 1 }) {
  if (!(min >= 1 && max >= min)) throw new RangeError('need 1 <= min <= max');
  let lastNeeded = -Infinity; // the last scale-up, or the last time the load needed every copy we run
  let lastStep = -Infinity; // the last time we removed copies
  let surge = null; // { copies, until }

  // The fewest copies to run at `now`, and why.
  function floorAt(now) {
    let floor = min;
    let why = 'minimum';
    for (const event of schedule) {
      const from = event.start - (event.leadMs ?? 0);
      const to = event.end + (event.graceMs ?? 0);
      if (now >= from && now < to && event.copies > floor) {
        floor = event.copies;
        why = `scheduled: ${event.name}`;
      }
    }
    if (surge && now < surge.until && surge.copies > floor) {
      floor = surge.copies;
      why = 'warning';
    }
    return { floor, why };
  }

  // current: copies running now. rps: requests a second over the last interval.
  // Returns { copies, reason }.
  function decide({ now, current, rps = 0 }) {
    const forLoad = Math.ceil(rps / perCopy);
    const { floor, why } = floorAt(now);
    const want = Math.min(max, Math.max(floor, forLoad));
    const reason = forLoad > floor ? 'load' : why;
    if (forLoad >= current) lastNeeded = now;
    if (want > current) {
      lastNeeded = now;
      return { copies: want, reason };
    }
    if (want === current) return { copies: current, reason };
    if (now - lastNeeded < cooldownMs) return { copies: current, reason: 'cooldown' };
    if (now - lastStep < stepDownEveryMs) return { copies: current, reason: 'stepping down' };
    lastStep = now;
    return { copies: Math.max(want, current - stepDown), reason: 'stepping down' };
  }

  // A warning with seconds to spare: run at least `copies` for the next `forMs`.
  function warn({ now, copies, forMs }) {
    surge = { copies: Math.min(max, copies), until: now + forMs };
  }

  return { decide, warn };
}
