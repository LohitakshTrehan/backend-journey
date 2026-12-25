import pg from 'pg';
import { createClient } from 'redis';
import { randomUUID } from 'node:crypto';

// Test helpers: a database and a Redis key prefix of the test file's own, and wrappers that count
// what the feeds send to Postgres and Redis.

const BASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost/notes_test';
const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';

// Drops and recreates an empty database named after TEST_DATABASE_URL's, such as notes_test_ch30.
export async function freshDatabase(name) {
  const url = new URL(BASE_URL);
  const database = `${decodeURIComponent(url.pathname.slice(1))}_${name}`;
  const admin = new pg.Client({ connectionString: BASE_URL });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(database)} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(database)}`);
  } finally {
    await admin.end();
  }
  url.pathname = `/${encodeURIComponent(database)}`;
  return url.toString();
}

// A Redis client and a random key prefix; cleanup() deletes the prefix's keys and disconnects.
export async function testRedis() {
  const redis = createClient({ url: TEST_REDIS_URL });
  await redis.connect();
  const prefix = `test:${randomUUID()}:`;
  async function cleanup() {
    for await (const keys of redis.scanIterator({ MATCH: `${prefix}*` })) {
      if (keys.length) await redis.del(keys);
    }
    await redis.close();
  }
  return { redis, prefix, cleanup };
}

// Wraps a pg pool so each pool.query is recorded, with the number of rows it returned. onQuery, if
// given, is called with each query's text just before it's sent, and the query waits for it.
export function countingPool(pool, { onQuery } = {}) {
  const queries = [];
  const proxy = new Proxy(pool, {
    get(target, prop) {
      if (prop === 'query') {
        return async (...args) => {
          const text = typeof args[0] === 'string' ? args[0] : args[0].text;
          await onQuery?.(text);
          const result = await target.query(...args);
          queries.push({ text, rows: result.rowCount });
          return result;
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { pool: proxy, queries };
}

// Wraps a node-redis client so each call is counted: `pipelines` counts redis.multi(), `commands`
// every other command sent on its own. inFlight() says how many pipelines have been sent and not
// yet answered, transactions() how many were sent with exec(), as MULTI/EXEC, rather than
// execAsPipeline(), and `replies` records the length of every array a command returned. onSend, if
// given, is called just before each command or pipeline is sent, which waits for it: a test uses it to
// make something else happen at that moment.
export function countingRedis(redis, { onSend } = {}) {
  const counts = { pipelines: 0, commands: 0 };
  const replies = [];
  let inFlight = 0;
  let transactions = 0;
  const track = (promise) => {
    inFlight += 1;
    promise.then(() => { inFlight -= 1; }, () => { inFlight -= 1; });
    return promise;
  };
  const proxy = new Proxy(redis, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      return (...args) => {
        if (prop === 'multi' || prop === 'MULTI') {
          counts.pipelines += 1;
          const multi = value.apply(target, args);
          for (const send of ['execAsPipeline', 'exec', 'EXEC']) {
            const original = multi[send].bind(multi);
            multi[send] = (...sendArgs) => {
              if (send !== 'execAsPipeline' && sendArgs[0] !== true) transactions += 1;
              return track(onSend ? onSend().then(() => original(...sendArgs)) : original(...sendArgs));
            };
          }
          return multi;
        }
        counts.commands += 1;
        const result = onSend ? onSend().then(() => value.apply(target, args)) : value.apply(target, args);
        if (result && typeof result.then === 'function') {
          result.then((reply) => { if (Array.isArray(reply)) replies.push(reply.length); }, () => {});
        }
        return result;
      };
    },
  });
  return { redis: proxy, counts, replies, inFlight: () => inFlight, transactions: () => transactions };
}
