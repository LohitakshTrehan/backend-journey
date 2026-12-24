// Picks the bus from the environment: Kafka when KAFKA_BROKERS is set, a Redis stream otherwise.
// `name` is the stream's or topic's name; `log` gets a line for each connection lost and each event that failed.
import { createClient } from 'redis';
import { createRedisBus } from './bus-redis.mjs';
import { createKafkaBus } from './bus-kafka.mjs';

export async function busFromEnv(env, { name = 'notes.events', log = console.log } = {}) {
  if (env.KAFKA_BROKERS) {
    const bus = createKafkaBus({ brokers: env.KAFKA_BROKERS.split(','), topic: name, log });
    await bus.setup();
    return bus;
  }
  const redis = createClient({ url: env.REDIS_URL ?? 'redis://localhost:6379', disableOfflineQueue: true }); // fail fast while Redis is down
  redis.on('error', (err) => log(`redis: ${err.message}`)); // without a listener, one lost connection crashes the process
  await redis.connect();
  return { ...createRedisBus({ redis, stream: name, log }), close: () => redis.close() };
}
