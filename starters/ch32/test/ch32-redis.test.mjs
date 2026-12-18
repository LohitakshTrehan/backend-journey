// The notifications consumer on the real Redis bus (Chapter 32). It needs Redis, as Chapter 8's tests
// do, and runs only when asked for:
//   REDIS_BUS_TESTS=1 node --test test/ch32-redis.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createRedisBus } from '../bus-redis.mjs';
import { migrateNotifications } from '../notifications/store.mjs';
import { createDispatcher, consume } from '../notifications/dispatcher.mjs';
import { fakeProviders } from '../notifications/providers.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';
import { testRedis } from './redis.mjs';

const skip = process.env.REDIS_BUS_TESTS === '1' ? false : 'set REDIS_BUS_TESTS=1 to run the Redis bus test (Chapter 32)';
const ADA = TEST_USER;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pool;
let redis;
let prefix;
let cleanup;

before(async () => {
  if (skip) return;
  ({ redis, prefix, cleanup } = await testRedis());
  pool = new pg.Pool({ connectionString: await freshDatabase('ch32_redis') });
  await migrateNotifications(pool);
});
after(async () => {
  if (skip) return;
  await cleanup();
  await pool.end();
});

async function waitFor(check, what, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await sleep(25);
  }
  throw new Error(`timed out: ${what}`);
}

test('a consumer that dies before its ack gets the event again, and sends nothing twice', { skip, timeout: 20_000 }, async () => {
  const bus = createRedisBus({ redis, stream: `${prefix}notes.events`, log: () => {} });
  const providers = fakeProviders();
  const dispatcher = createDispatcher({ pool, providers });
  await dispatcher.store.setWatch(ADA.id, 'urgent', ['email']);
  await dispatcher.store.setPreferences(ADA.id, { email: 'ada@example.com' });
  const event = (id, title) => ({
    v: 1, id: String(id), type: 'note.updated', noteId: '33333333-3333-4333-8333-333333333333', ownerId: ADA.id,
    at: new Date().toISOString(), note: { title, body: '', tags: ['urgent'], ownerId: ADA.id },
  });
  // The first consumer handles event 2 fully, then dies before Redis hears its ack: the handler
  // throws after the work is done, so the event stays pending, as if the process had crashed.
  let crashed = false;
  const dying = {
    handleEvent: async (e) => {
      await dispatcher.handleEvent(e);
      if (e.id === '2' && !crashed) {
        crashed = true;
        throw new Error('the process died here, before the ack');
      }
    },
  };
  const count = async () => (await pool.query('SELECT count(*)::int AS n FROM deliveries')).rows[0].n;
  const subscriptions = [];
  try {
    const first = await consume(bus, dying);
    subscriptions.push(first);
    await bus.publish([event(1, 'One'), event(2, 'Two'), event(3, 'Three')]);
    await waitFor(async () => (await count()) === 3, 'three deliveries');
    await first.stop();
    subscriptions.pop();
    const pending = await redis.xPending(`${prefix}notes.events`, 'notifications');
    assert.equal(pending.pending, 1, 'event 2 is still pending in Redis: its ack never came');
    subscriptions.push(await consume(bus, dispatcher)); // the restarted service
    await waitFor(async () => (await redis.xPending(`${prefix}notes.events`, 'notifications')).pending === 0, 'event 2 handled again and acked');
    assert.equal(await count(), 3, 'handled twice, stored once: the delivery\'s key made the second insert a no-op');
    assert.deepEqual(await dispatcher.runOnce(), { sent: 3, retry: 0, dead: 0 });
    assert.equal(providers.email.delivered.size, 3);
  } finally {
    for (const subscription of subscriptions) await subscription.stop();
    await bus.destroy();
  }
});
