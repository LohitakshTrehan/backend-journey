// An event bus on one Redis stream (Chapter 26). It's complete: read it next to Chapter 9's queue.
// Events stay in the stream after they're read, so several consumer groups (services) can each read
// all of them; within a group, each event goes to one consumer, which acknowledges it once handled.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createRedisBus({ redis, stream = 'notes.events', maxLen = 100_000, retryMs = 10_000, timeoutMs = 5_000, log = console.log }) {
  // Appends events in order, in one MULTI, so a batch lands whole. MAXLEN ~ trims the oldest
  // events once the stream passes maxLen: a consumer that falls that far behind loses events. It
  // fails when Redis hasn't answered within timeoutMs: a Redis that hangs would otherwise hold the
  // relay, its transaction and its lock, without a word. Redis may still add the events later, and
  // the relay sends them again, so consumers see them twice.
  async function publish(events) {
    if (events.length === 0) return;
    const multi = redis.multi();
    for (const event of events) {
      multi.xAdd(stream, '*', { event: JSON.stringify(event) }, { TRIM: { strategy: 'MAXLEN', strategyModifier: '~', threshold: maxLen } });
    }
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Redis didn't answer within ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      await Promise.race([multi.exec(), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Calls handler(event) for each event, in order, and acknowledges it only after the handler
  // resolves: at-least-once delivery. A handler that throws leaves its event pending. This consumer
  // reads its pending events again retryMs later, and so does the next subscribe for the same group
  // and consumer, first of all. Returns { stop }. Reading blocks, so it uses a connection of its own.
  async function subscribe({ group, consumer = `${group}-1`, handler, blockMs = 200 }) {
    const reader = redis.duplicate();
    reader.on('error', (err) => log(`redis: ${err.message}`)); // a duplicate has no listener of its own
    await reader.connect();
    const createGroup = async () => {
      try {
        await reader.xGroupCreate(stream, group, '0', { MKSTREAM: true });
      } catch (err) {
        if (!err.message.includes('BUSYGROUP')) throw err;
      }
    };
    await createGroup();
    let running = true;
    let from = '0'; // first our own pending events, then new ones ('>')
    let retryAt = Infinity; // when to read our pending events again, once one has failed
    const loop = (async () => {
      while (running) {
        if (from === '>' && Date.now() >= retryAt) from = '0';
        if (from === '0') retryAt = Infinity;
        let reply;
        try {
          reply = await reader.xReadGroup(group, consumer, { key: stream, id: from }, { COUNT: 100, BLOCK: from === '>' ? blockMs : undefined });
        } catch (err) {
          log(`reading ${stream} failed: ${err.message}`);
          if (err.message.includes('NOGROUP')) await createGroup().catch(() => {}); // Redis restarted without persistence, and lost the group
          else await sleep(1000); // Redis is down, perhaps: wait, then try again
          from = '0'; // an event handled as the connection went was never acknowledged
          continue;
        }
        const messages = reply?.[0]?.messages ?? [];
        if (from !== '>' && messages.length === 0) { from = '>'; continue; }
        for (const { id, message } of messages) {
          if (!running) break;
          try {
            if (message === null) { // still pending, but trimmed from the stream before it was handled
              log(`event ${id} is lost: ${stream} was trimmed before it was handled`);
              await reader.xAck(stream, group, id);
              continue;
            }
            await handler(JSON.parse(message.event));
            await reader.xAck(stream, group, id);
          } catch (err) {
            log(`event ${id} failed, left pending: ${err.message}`);
            retryAt = Math.min(retryAt, Date.now() + retryMs);
          }
        }
        // Page on through the pending list, 100 at a time, then read new events. An event that fails
        // again waits another retryMs, rather than being retried in a tight loop.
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
