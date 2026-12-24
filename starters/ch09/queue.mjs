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
  timeoutMs = 1000, // how long enqueue and status wait for Redis
  now = Date.now,
  log = console.log,
}) {
  const keys = { stream: name, delayed: `${name}:delayed`, dead: `${name}:dead`, job: (id) => `${name}:job:${id}` };
  const stamp = () => new Date(now()).toISOString();
  let claimFrom = '0-0'; // where the next XAUTOCLAIM scan starts: each call looks at only so many pending entries

  // The web server's calls go through this: a Redis that stops answering must not hang the request.
  // A timeout doesn't prove that nothing happened, because Redis may still run the command.
  async function inTime(reply) {
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Redis didn't answer within ${timeoutMs} ms`)), timeoutMs);
    });
    try {
      return await Promise.race([reply, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Creates the consumer group, starting from the beginning of the stream (id 0, not $),
  // so jobs queued before the first worker ever started still run. Safe to call every time.
  async function setup() {
    try {
      await redis.xGroupCreate(keys.stream, group, '0', { MKSTREAM: true });
    } catch (err) {
      if (!err.message.includes('BUSYGROUP')) throw err; // BUSYGROUP: the group already exists
    }
  }

  // Records the job, then puts its id on the stream, in one MULTI so neither happens alone.
  async function enqueue({ type, payload, ownerId }) {
    const id = randomUUID();
    const job = redis
      .multi()
      .hSet(keys.job(id), { id, type, payload: JSON.stringify(payload), ownerId, status: 'queued', attempts: '0', createdAt: stamp(), updatedAt: stamp() })
      .expire(keys.job(id), JOB_TTL_SECONDS)
      .xAdd(keys.stream, '*', { id });
    await inTime(job.exec());
    return id;
  }

  // The job's record, or null. payload and result come back parsed.
  async function status(id) {
    if (!UUID.test(id)) return null;
    const job = await inTime(redis.hGetAll(keys.job(id)));
    if (!job.id) return null;
    return {
      ...job,
      attempts: Number(job.attempts),
      payload: JSON.parse(job.payload),
      ...(job.result !== undefined && { result: JSON.parse(job.result) }),
    };
  }

  // TODO: processOnce(handlers, { blockMs = 0 }) runs at most one job. It returns 1 if it took an entry,
  // even one it only acknowledged or buried, and 0 if there was nothing to do.
  //   1. Move due retries onto the stream:
  //        redis.eval(PROMOTE_DUE, { keys: [keys.delayed, keys.stream], arguments: [String(now())] })
  //   2. Take over a job another worker has left idle for claimIdleMs:
  //        redis.xAutoClaim(keys.stream, group, consumer, claimIdleMs, claimFrom, { COUNT: 1 })
  //      It answers { nextId, messages, deletedMessages }. Each call looks at only a few pending entries,
  //      so save nextId in claimFrom for the next call: it comes back '0-0' after a full pass.
  //   3. Otherwise read one new job:
  //        redis.xReadGroup(group, consumer, { key: keys.stream, id: '>' }, { COUNT: 1 })
  //      Add BLOCK: blockMs only when blockMs > 0 (to Redis, BLOCK 0 means "wait forever").
  //   An entry looks like { id: '1712...-0', message: { id: <job id> } }. Then, for that job:
  //   - No record under that id (it expired, or Redis evicted it)? Leave a trace: XADD { id, error } to
  //     keys.dead, then XACK.
  //   - Already succeeded or dead (a duplicate delivery)? Just XACK the entry.
  //   - Count the attempt FIRST (hIncrBy attempts). Past maxAttempts? Bury it, as described below, without
  //     running it, with the error `gave up after ${maxAttempts} attempts`: a job that crashes its worker
  //     every time must still run out of attempts.
  //   - Set status 'running' and call handlers[job.type]({ id, type, payload, ownerId, attempt }).
  //     No handler for that type is a permanent error.
  //   - Success: status 'succeeded' and result = JSON of what the handler returned, then XACK.
  //   - When the handler throws, read the record again first. If this job ran past claimIdleMs, another
  //     worker may have taken it over and finished it. Its success stands: just XACK.
  //   - A failure that may pass: status 'retrying' and lastError, ZADD the id to keys.delayed with
  //     score now() + retryDelayMs(attempt), then XACK.
  //   - A PermanentError (err.permanent), or the last attempt: bury it. Status 'dead', lastError,
  //     XADD { id, error } to keys.dead, then XACK.
  //   Group each set of writes into one redis.multi()...exec(), so none can happen without the others.
  //   XACK only after the work is done. That's what makes delivery at-least-once.
  async function processOnce(handlers, { blockMs = 0 } = {}) {
    throw new Error('not implemented');
  }

  // TODO: work(handlers, { signal, blockMs = 2000 }) calls processOnce in a loop until signal is
  // aborted. Check the signal only between jobs, so the job in hand always finishes. If processOnce
  // throws, log it. For an error that mentions NOGROUP, Redis has lost the consumer group (a restart
  // without persistence does that): call setup() and carry on. For anything else (Redis down?),
  // or if setup() fails too, wait a second and carry on.
  async function work(handlers, { signal, blockMs = 2000 } = {}) {
    throw new Error('not implemented');
  }

  return { setup, enqueue, status, processOnce, work };
}
