// The notifications service as its own process (Chapter 32): it consumes note events, sends what
// they call for, and serves its API. It has its own database, and knows the notes app only through
// the events.
//   NOTIFICATIONS_DATABASE_URL=postgres://localhost/notes_notifications REDIS_URL=redis://localhost:6379 node notifications/server.mjs
// PORT defaults to 8082, and HOST to 127.0.0.1: only this machine can reach the service, because it
// believes any X-User-Id. The providers are the fakes, which print what they'd send.
import { busFromEnv } from '../buses.mjs';
import { servicePool } from '../pools.mjs';
import { migrateNotifications } from './store.mjs';
import { createDispatcher, consume } from './dispatcher.mjs';
import { createNotificationsApp } from './app.mjs';
import { fakeProviders } from './providers.mjs';

const pool = servicePool(process.env.NOTIFICATIONS_DATABASE_URL, { name: 'notifications' });
await migrateNotifications(pool);
const providers = fakeProviders();
for (const provider of Object.values(providers)) {
  const send = provider.send;
  provider.send = async (message) => {
    const result = await send(message);
    console.log(`${provider.channel} to ${message.to}: ${message.title}`);
    return result;
  };
}
const dispatcher = createDispatcher({ pool, providers, log: (line) => console.log(line) });
const bus = await busFromEnv(process.env);
const subscription = await consume(bus, dispatcher);
dispatcher.start();
const server = createNotificationsApp({ dispatcher }).listen(Number(process.env.PORT ?? 8082), process.env.HOST ?? '127.0.0.1', (err) => {
  if (err) throw err; // Express 5 calls this when it can't listen, too: the port is taken, for example
  console.log(`notifications service listening on port ${server.address().port}`);
});
async function shutdown() {
  setTimeout(() => { console.error('shutdown timed out'); process.exit(1); }, 10_000).unref(); // a Redis that hangs never answers
  server.close();
  setTimeout(() => server.closeAllConnections(), 2000).unref(); // close() waits for connections that never sent a request
  await subscription.stop();
  await dispatcher.stop();
  await bus.close();
  await pool.end();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
