import { createClient } from 'redis';
import { randomUUID } from 'node:crypto';

const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379';

// Connects to Redis and gives the calling test file a random key prefix of its own,
// so test files can run in parallel. cleanup() deletes the file's keys and disconnects.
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
