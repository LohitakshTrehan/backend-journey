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
  // A date nobody could read is NaN, and no time is after NaN: the match would come, and nothing would scale.
  for (const { name, start, end, copies, leadMs = 0, graceMs = 0 } of schedule) {
    if (!(end > start)) throw new RangeError(`${name}: needs a start and an end that are dates, the end after the start`);
    if (!(Number.isInteger(copies) && copies >= 1)) throw new RangeError(`${name}: copies must be a whole number, 1 or more`);
    if (!(leadMs >= 0 && graceMs >= 0)) throw new RangeError(`${name}: the lead and the grace must be numbers, 0 or more`);
  }
  let lastNeeded = null; // the last scale-up, or the last time the load needed every copy we run
  let lastStep = -Infinity; // the last time we removed copies
  let surges = []; // the warnings so far: { copies, until }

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
    for (const surge of surges) {
      if (now < surge.until && surge.copies > floor) {
        floor = surge.copies;
        why = 'warning';
      }
    }
    return { floor, why };
  }

  // current: copies running now. rps: requests a second over the last interval.
  // Returns { copies, reason }.
  function decide({ now, current, rps = 0 }) {
    // TODO (Chapter 28):
    // 1. forLoad = the copies the load needs: rps / perCopy, rounded up. Take the floor and its reason
    //    from floorAt(now). want = forLoad or the floor, whichever is larger, but never above max. The
    //    reason is 'load' when forLoad is above the floor, and the floor's reason otherwise.
    // 2. If forLoad >= current, the load needs every copy: set lastNeeded = now. Do the same on the first
    //    call, while lastNeeded is null: a scaler that has just started can't know when that last was.
    // 3. If want > current, scale up at once: set lastNeeded = now, and return { copies: want, reason }.
    // 4. If want === current, return { copies: current, reason }.
    // 5. Scaling down: until cooldownMs has passed since lastNeeded, return current with reason
    //    'cooldown'. Until stepDownEveryMs has passed since lastStep, return current with reason
    //    'stepping down'. Otherwise set lastStep = now and return current - stepDown, but not below
    //    want, with reason 'stepping down'.
    return { copies: min, reason: 'TODO' };
  }

  // A warning with seconds to spare: run at least `copies` for the next `forMs`. An earlier warning
  // still holds, so of two at once, the bigger one counts.
  function warn({ now, copies, forMs }) {
    surges = surges.filter((surge) => now < surge.until);
    surges.push({ copies: Math.min(max, copies), until: now + forMs });
  }

  return { decide, warn };
}
