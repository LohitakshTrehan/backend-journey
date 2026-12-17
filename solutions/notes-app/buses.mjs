// Picks the bus from the environment: Kafka when KAFKA_BROKERS is set, a Redis stream otherwise.
// `name` is the stream's or topic's name.
import { createClient } from 'redis';
import { createRedisBus } from './bus-redis.mjs';
import { createKafkaBus } from './bus-kafka.mjs';

export async function busFromEnv(env, { name = 'notes.events' } = {}) {
  if (env.KAFKA_BROKERS) {
    const bus = createKafkaBus({ brokers: env.KAFKA_BROKERS.split(','), topic: name });
    await bus.setup();
    return bus;
  }
  const redis = createClient({ url: env.REDIS_URL ?? 'redis://localhost:6379' });
  await redis.connect();
  return { ...createRedisBus({ redis, stream: name }), close: () => redis.close() };
}
