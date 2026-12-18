// An event bus on one Redis stream (Chapter 26). It's complete: read it next to Chapter 9's queue.
// Events stay in the stream after they're read, so several consumer groups (services) can each read
// all of them; within a group, each event goes to one consumer, which acknowledges it once handled.

export function createRedisBus({ redis, stream = 'notes.events', maxLen = 100_000, log = console.log }) {
  // Appends events in order, in one MULTI, so a batch lands whole. MAXLEN ~ trims the oldest
  // events once the stream passes maxLen: a consumer that falls that far behind loses events.
  async function publish(events) {
    if (events.length === 0) return;
    const multi = redis.multi();
    for (const event of events) {
      multi.xAdd(stream, '*', { event: JSON.stringify(event) }, { TRIM: { strategy: 'MAXLEN', strategyModifier: '~', threshold: maxLen } });
    }
    await multi.exec();
  }

  // Calls handler(event) for each event, in order, and acknowledges it only after the handler
  // resolves: at-least-once delivery. A handler that throws leaves its event pending, and the
  // next subscribe for the same group and consumer reads its pending events again first.
  // Returns { stop }. Reading blocks, so it uses a connection of its own.
  async function subscribe({ group, consumer = `${group}-1`, handler, blockMs = 200 }) {
    const reader = redis.duplicate();
    await reader.connect();
    try {
      await reader.xGroupCreate(stream, group, '0', { MKSTREAM: true });
    } catch (err) {
      if (!err.message.includes('BUSYGROUP')) throw err;
    }
    let running = true;
    let from = '0'; // first our own pending events, then new ones ('>')
    const loop = (async () => {
      while (running) {
        const reply = await reader.xReadGroup(group, consumer, { key: stream, id: from }, { COUNT: 100, BLOCK: from === '>' ? blockMs : undefined });
        const messages = reply?.[0]?.messages ?? [];
        if (from !== '>' && messages.length === 0) { from = '>'; continue; }
        for (const { id, message } of messages) {
          if (!running) break;
          try {
            await handler(JSON.parse(message.event));
            await reader.xAck(stream, group, id);
          } catch (err) {
            log(`event ${id} failed, left pending: ${err.message}`);
          }
        }
        // Page on through the pending list, 100 at a time, then read new events. An event that fails
        // again stays pending, for the next subscribe, rather than being retried in a tight loop.
        if (from !== '>') from = messages.length > 0 ? messages.at(-1).id : '>';
      }
    })();
    async function stop() {
      running = false;
      await loop.catch(() => {});
      await reader.close();
    }
    return { stop };
  }

  // Deletes the stream and everything in it.
  const destroy = () => redis.del(stream);

  return { publish, subscribe, destroy };
}
