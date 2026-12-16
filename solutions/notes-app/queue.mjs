import { randomUUID } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_TTL_SECONDS = 7 * 24 * 60 * 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Exponential backoff with full jitter: retry n waits a random time up to 2^(n-1) seconds,
// capped at 5 minutes. The randomness stops failed jobs from all retrying at the same moment.
export const backoff = (attempt) => Math.random() * Math.min(300_000, 1000 * 2 ** (attempt - 1));

// Throw this from a handler when trying again can't help, such as a blocked URL or a 404.
export class PermanentError extends Error {
  permanent = true;
}

// Moves retries that are due from the delayed set back onto the stream. A Lua script runs
// atomically in Redis, so two workers can't both move one job, and a crash can't lose it halfway.
const PROMOTE_DUE = `
local due = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, 100)
for _, id in ipairs(due) do
  redis.call('ZREM', KEYS[1], id)
  redis.call('XADD', KEYS[2], '*', 'id', id)
end
return #due`;

export function createQueue({
  redis,
  name = 'jobs',
  group = 'workers',
  consumer = `worker-${process.pid}`,
  maxAttempts = 5,
  claimIdleMs = 60_000,
  retryDelayMs = backoff,
  now = Date.now,
  log = console.log,
}) {
  const keys = { stream: name, delayed: `${name}:delayed`, dead: `${name}:dead`, job: (id) => `${name}:job:${id}` };
  const stamp = () => new Date(now()).toISOString();
  let claimFrom = '0-0'; // where the next XAUTOCLAIM scan starts: each call looks at only so many pending entries

  // Creates the consumer group, starting from the beginning of the stream (id 0, not $),
  // so jobs queued before the first worker ever started still run. Safe to call every time.
  async function setup() {
    try {
      await redis.xGroupCreate(keys.stream, group, '0', { MKSTREAM: true });
    } catch (err) {
      if (!err.message.includes('BUSYGROUP')) throw err;
    }
  }

  // Records the job, then puts its id on the stream, in one MULTI so neither happens alone.
  async function enqueue({ type, payload, ownerId }) {
    const id = randomUUID();
    await redis
      .multi()
      .hSet(keys.job(id), { id, type, payload: JSON.stringify(payload), ownerId, status: 'queued', attempts: '0', createdAt: stamp(), updatedAt: stamp() })
      .expire(keys.job(id), JOB_TTL_SECONDS)
      .xAdd(keys.stream, '*', { id })
      .exec();
    return id;
  }

  // The job's record, or null. payload and result come back parsed.
  async function status(id) {
    if (!UUID.test(id)) return null;
    const job = await redis.hGetAll(keys.job(id));
    if (!job.id) return null;
    return {
      ...job,
      attempts: Number(job.attempts),
      payload: JSON.parse(job.payload),
      ...(job.result !== undefined && { result: JSON.parse(job.result) }),
    };
  }

  async function bury(id, entryId, error) {
    await redis
      .multi()
      .hSet(keys.job(id), { status: 'dead', lastError: error, updatedAt: stamp() })
      .xAdd(keys.dead, '*', { id, error })
      .xAck(keys.stream, group, entryId)
      .exec();
    log(`job ${id} is dead: ${error}`);
  }

  async function handle(entryId, id, handlers) {
    const job = await status(id);
    if (!job || job.status === 'succeeded' || job.status === 'dead') {
      await redis.xAck(keys.stream, group, entryId); // a duplicate delivery of finished work
      return;
    }
    // Count the attempt BEFORE running it: a job that crashes the worker every time must still run out.
    const attempt = await redis.hIncrBy(keys.job(id), 'attempts', 1);
    if (attempt > maxAttempts) {
      return bury(id, entryId, `gave up after ${maxAttempts} attempts that never finished: ${job.lastError ?? 'the worker may have crashed'}`);
    }
    await redis.hSet(keys.job(id), { status: 'running', updatedAt: stamp() });
    try {
      const handler = handlers[job.type];
      if (!handler) throw new PermanentError(`no handler for job type "${job.type}"`);
      const result = await handler({ id, type: job.type, payload: job.payload, ownerId: job.ownerId, attempt });
      await redis
        .multi()
        .hSet(keys.job(id), { status: 'succeeded', result: JSON.stringify(result ?? null), updatedAt: stamp() })
        .expire(keys.job(id), JOB_TTL_SECONDS)
        .xAck(keys.stream, group, entryId) // ack only after the work is done: at-least-once
        .exec();
    } catch (err) {
      if (err.permanent || attempt >= maxAttempts) return bury(id, entryId, err.message);
      await redis
        .multi()
        .hSet(keys.job(id), { status: 'retrying', lastError: err.message, updatedAt: stamp() })
        .zAdd(keys.delayed, { score: now() + retryDelayMs(attempt), value: id })
        .xAck(keys.stream, group, entryId)
        .exec();
    }
  }

  // One step of a worker: move due retries onto the stream, take over a job whose worker has gone
  // quiet for claimIdleMs, or else read one new job. Runs at most one job. Returns how many it ran.
  async function processOnce(handlers, { blockMs = 0 } = {}) {
    await redis.eval(PROMOTE_DUE, { keys: [keys.delayed, keys.stream], arguments: [String(now())] });
    const claimed = await redis.xAutoClaim(keys.stream, group, consumer, claimIdleMs, claimFrom, { COUNT: 1 });
    claimFrom = claimed.nextId; // '0-0' again once it has looked at every pending entry
    let entry = claimed.messages.find(Boolean); // deleted entries come back in claimed.deletedMessages
    if (!entry) {
      const read = await redis.xReadGroup(group, consumer, { key: keys.stream, id: '>' }, { COUNT: 1, ...(blockMs > 0 && { BLOCK: blockMs }) });
      entry = read?.[0]?.messages[0];
    }
    if (!entry) return 0;
    await handle(entry.id, entry.message.id, handlers);
    return 1;
  }

  // Runs jobs until signal aborts. It only checks between jobs, so the job in hand always finishes.
  async function work(handlers, { signal, blockMs = 2000 } = {}) {
    while (!signal?.aborted) {
      try {
        await processOnce(handlers, { blockMs });
      } catch (err) {
        log(`worker: ${err.message}`);
        if (err.message.includes('NOGROUP')) {
          await setup().catch(() => {}); // Redis lost the group, after a restart without persistence: make it again
          continue;
        }
        await sleep(1000); // Redis is down, perhaps: wait, then try again
      }
    }
  }

  // How many jobs are in each state, for a dashboard (Chapter 11). waiting: queued, never delivered.
  // pending: delivered but not acknowledged, so running, or held by a worker that crashed.
  // retrying: waiting out a backoff. dead: in the dead-letter stream.
  async function depth() {
    const [groups, retrying, dead] = await Promise.all([
      redis.xInfoGroups(keys.stream).catch((err) => {
        if (err.message.includes('no such key')) return []; // nothing was ever queued
        throw err;
      }),
      redis.zCard(keys.delayed),
      redis.xLen(keys.dead),
    ]);
    const mine = groups.find((g) => g.name === group);
    return { waiting: mine?.lag ?? 0, pending: mine?.pending ?? 0, retrying, dead };
  }

  return { setup, enqueue, status, processOnce, work, depth };
}
