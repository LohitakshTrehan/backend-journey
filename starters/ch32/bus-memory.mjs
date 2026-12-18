// An event bus in memory (Chapter 32), for tests, and for trying a consumer without Redis. It keeps
// bus-redis.mjs's promises inside one process: publish appends events in order; each consumer group
// reads every event, in order, from the first; an event whose handler throws stays pending, and the
// group's next subscribe reads its pending events again first (at-least-once delivery).

export function createMemoryBus({ log = console.log } = {}) {
  const events = [];
  const groups = new Map(); // group -> { next, pending: Set of event indexes, wake }

  async function publish(batch) {
    events.push(...batch);
    for (const group of groups.values()) group.wake?.();
  }

  async function subscribe({ group: name, handler }) {
    if (!groups.has(name)) groups.set(name, { next: 0, pending: new Set(), wake: null });
    const group = groups.get(name);
    let running = true;
    async function handle(index) {
      try {
        await handler(events[index]);
        group.pending.delete(index);
      } catch (err) {
        log(`event ${events[index].id} failed, left pending: ${err.message}`);
      }
    }
    const loop = (async () => {
      for (const index of [...group.pending].sort((a, b) => a - b)) {
        if (!running) return;
        await handle(index);
      }
      while (running) {
        if (group.next >= events.length) {
          await new Promise((resolve) => {
            group.wake = resolve;
          });
          continue;
        }
        const index = group.next;
        group.next += 1;
        group.pending.add(index);
        await handle(index);
      }
    })();
    async function stop() {
      running = false;
      group.wake?.();
      await loop;
    }
    return { stop };
  }

  // Whether a group has handled every event so far: none new, none pending.
  const drained = (name) => {
    const group = groups.get(name);
    return Boolean(group) && group.next === events.length && group.pending.size === 0;
  };

  async function destroy() {
    events.length = 0;
    groups.clear();
  }

  return { events, publish, subscribe, drained, destroy, close: async () => {} };
}
