import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPgStore } from '../store-pg.mjs';
import { migrate } from '../migrate.mjs';
import { createPollingRelay } from '../relay.mjs';
import { createMemoryBus } from '../bus-memory.mjs';
import { migrateNotifications } from '../notifications/store.mjs';
import { createDispatcher, consume, quietUntil } from '../notifications/dispatcher.mjs';
import { createNotificationsApp } from '../notifications/app.mjs';
import { fakeProviders } from '../notifications/providers.mjs';
import { TEST_USER } from './helpers.mjs';
import { freshDatabase } from './db.mjs';

const ADA = TEST_USER;
const BOB = Object.freeze({ id: '00000000-0000-4000-8000-000000000002', email: 'bob@example.com' });
const T = { timeout: 15_000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let notesPool;
let pool;

before(async () => {
  const url = await freshDatabase('ch32');
  await migrate(url, { log: () => {} });
  notesPool = new pg.Pool({ connectionString: url });
  for (const user of [ADA, BOB]) await notesPool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email]);
  pool = new pg.Pool({ connectionString: await freshDatabase('ch32_notifications') });
  await migrateNotifications(pool);
});
after(async () => {
  await notesPool.end();
  await pool.end();
});
beforeEach(async () => {
  await pool.query('TRUNCATE watches, preferences, known_notes, deliveries');
});

// A clock the test moves by hand: 12:00 UTC on 1 July 2027 to start with.
function fakeClock(start = '2027-07-01T12:00:00Z') {
  let t = new Date(start).getTime();
  return { now: () => new Date(t), advance: (ms) => { t += ms; }, set: (iso) => { t = new Date(iso).getTime(); } };
}

// A dispatcher with fake providers, a fake clock and jitter fixed at half: each retry waits half of
// its backoff cap, so the waits are exact.
function setup(options = {}) {
  const clock = fakeClock(options.start);
  const providers = fakeProviders();
  const dispatcher = createDispatcher({ pool, providers, now: clock.now, random: () => 0.5, timeoutMs: 200, maxAttempts: 3, ...options });
  return { clock, providers, dispatcher, store: dispatcher.store };
}

let eventNumber = 1000;
const NOTE = '11111111-1111-4111-8111-111111111111';
function event({ type = 'note.updated', noteId = NOTE, ownerId = ADA.id, title = 'Quarterly plan', tags = ['urgent'] } = {}) {
  eventNumber += 1;
  return {
    v: 1, id: String(eventNumber), type, noteId, ownerId, at: '2027-07-01T12:00:00.000Z',
    note: type === 'note.deleted' ? null : { id: noteId, title, body: 'b', tags, ownerId },
  };
}

async function adaWatches(store, { channels = ['email', 'push'], tag = 'urgent', prefs = {} } = {}) {
  await store.setWatch(ADA.id, tag, channels);
  await store.setPreferences(ADA.id, { email: 'ada@example.com', phone: '+15550100', pushToken: 'push-ada', ...prefs });
}
const rows = async () => (await pool.query('SELECT * FROM deliveries ORDER BY event_id, channel')).rows;

// --- Quiet hours -------------------------------------------------------------------------------

test('quietUntil: inside the quiet hours it gives their end, in the user\'s own time zone', T, () => {
  const night = { start: 22 * 60, end: 7 * 60, timeZone: 'UTC' };
  const at = (iso, quiet) => quietUntil(new Date(iso), quiet)?.toISOString() ?? null;
  assert.equal(at('2027-07-01T21:59:00Z', night), null, '21:59 is before 22:00');
  assert.equal(at('2027-07-01T22:00:00Z', night), '2027-07-02T07:00:00.000Z', 'the window includes its start');
  assert.equal(at('2027-07-01T23:30:15Z', night), '2027-07-02T07:00:00.000Z', 'past midnight, it ends the next morning');
  assert.equal(at('2027-07-02T06:59:30Z', night), '2027-07-02T07:00:00.000Z');
  assert.equal(at('2027-07-02T07:00:00Z', night), null, 'and excludes its end');
  const lunch = { start: 13 * 60, end: 14 * 60, timeZone: 'UTC' };
  assert.equal(at('2027-07-01T13:20:00Z', lunch), '2027-07-01T14:00:00.000Z', 'a window that doesn\'t wrap');
  assert.equal(at('2027-07-01T14:20:00Z', lunch), null);
  const india = { start: 22 * 60, end: 7 * 60, timeZone: 'Asia/Kolkata' };
  assert.equal(at('2027-07-01T16:00:00Z', india), null, '16:00 UTC is 21:30 in India');
  assert.equal(at('2027-07-01T17:00:00Z', india), '2027-07-02T01:30:00.000Z', '17:00 UTC is 22:30 there: quiet until 07:00 IST, 01:30 UTC');
  const california = { start: 22 * 60, end: 7 * 60, timeZone: 'America/Los_Angeles' };
  assert.equal(at('2027-07-02T06:00:00Z', california), '2027-07-02T14:00:00.000Z', '06:00 UTC is 23:00 in California, in summer time');
  assert.equal(at('2027-07-01T12:00:00Z', null), null, 'no quiet hours');
  assert.equal(at('2027-07-01T12:00:00Z', { start: 600, end: 600, timeZone: 'UTC' }), null, 'a window that starts where it ends is empty');
});

// --- From events to deliveries ----------------------------------------------------------------

test('handleEvent adds one delivery per watched channel, for the note\'s owner only', T, async () => {
  const { dispatcher, store, clock } = setup();
  await adaWatches(store);
  const e = event({ title: 'Quarterly plan', tags: ['urgent', 'work'] });
  assert.equal(await dispatcher.handleEvent(e), 2, 'email and push');
  const added = await rows();
  assert.deepEqual(added.map((d) => [d.event_id, d.user_id, d.channel, d.recipient, d.status, d.attempts]), [
    [e.id, ADA.id, 'email', 'ada@example.com', 'pending', 0],
    [e.id, ADA.id, 'push', 'push-ada', 'pending', 0],
  ]);
  assert.equal(added[0].title, 'Note updated: Quarterly plan');
  assert.equal(added[0].body, 'Your note "Quarterly plan", tagged urgent, was updated.');
  assert.equal(added[0].next_attempt_at.toISOString(), clock.now().toISOString(), 'due at once, outside quiet hours');
  assert.equal(await dispatcher.handleEvent(event({ tags: ['work'] })), 0, 'a tag nobody watches');
  assert.equal(await dispatcher.handleEvent(event({ ownerId: BOB.id, tags: ['urgent'] })), 0, 'Bob\'s note: Ada watches only her own notes');
  assert.equal((await rows()).length, 2);
});

test('handleEvent skips channels the user turned off or gave no address for', T, async () => {
  const { dispatcher, store } = setup();
  await store.setWatch(ADA.id, 'urgent', ['email', 'sms', 'push']);
  await store.setPreferences(ADA.id, { email: 'ada@example.com', phone: '+15550100', pushToken: null, channels: ['email', 'push'] });
  assert.equal(await dispatcher.handleEvent(event()), 1, 'sms is turned off, and there is no push token');
  assert.deepEqual((await rows()).map((d) => d.channel), ['email']);
  await pool.query('DELETE FROM preferences');
  assert.equal(await dispatcher.handleEvent(event()), 0, 'no preferences: nowhere to send');
});

test('one notification per event and channel, however often the event arrives or however many tags match', T, async () => {
  const { dispatcher, store } = setup();
  await adaWatches(store, { channels: ['email'] });
  await store.setWatch(ADA.id, 'billing', ['email', 'sms']);
  const e = event({ tags: ['urgent', 'billing'] });
  assert.equal(await dispatcher.handleEvent(e), 2, 'two watched tags, one email and one sms');
  assert.equal(await dispatcher.handleEvent(e), 0, 'the same event again, as a bus redelivers it: nothing new');
  assert.deepEqual((await rows()).map((d) => d.channel), ['email', 'sms']);
  assert.equal((await rows())[0].body, 'Your note "Quarterly plan", tagged billing, urgent, was updated.');
  assert.equal(await dispatcher.handleEvent(event({ tags: ['urgent'] })), 1, 'a new event for the same note is a new notification');
});

test('a deleted note is matched on the tags it had', T, async () => {
  const { dispatcher, store } = setup();
  await adaWatches(store, { channels: ['email'] });
  await dispatcher.handleEvent(event({ type: 'note.created', title: 'Old plan', tags: ['urgent'] }));
  const deleted = event({ type: 'note.deleted' });
  assert.equal(await dispatcher.handleEvent(deleted), 1);
  const [, row] = await rows();
  assert.equal(row.title, 'Note deleted: Old plan');
  assert.equal(await dispatcher.handleEvent(event({ type: 'note.deleted', noteId: '22222222-2222-4222-8222-222222222222' })), 0, 'a note never seen: no tags to match');
});

test('during quiet hours a delivery waits until they end', T, async () => {
  const { dispatcher, store, clock, providers } = setup({ start: '2027-07-01T17:00:00Z' }); // 22:30 in India
  await adaWatches(store, { channels: ['email'], prefs: { quiet: { start: 22 * 60, end: 7 * 60, timeZone: 'Asia/Kolkata' } } });
  await dispatcher.handleEvent(event());
  const [row] = await rows();
  assert.equal(row.next_attempt_at.toISOString(), '2027-07-02T01:30:00.000Z', 'not before 07:00 in India');
  clock.set('2027-07-02T01:29:00Z');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'still quiet at 06:59');
  clock.set('2027-07-02T01:30:00Z');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  assert.equal(providers.email.delivered.size, 1);
});

// --- Sending -----------------------------------------------------------------------------------

test('runOnce sends what is due, once, with the delivery as the idempotency key', T, async () => {
  const { dispatcher, store, providers } = setup();
  await adaWatches(store);
  const e = event();
  await dispatcher.handleEvent(e);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 2, retry: 0, dead: 0 });
  assert.deepEqual([...providers.email.delivered.entries()], [[`${e.id}:${ADA.id}:email`, { id: 'email-1', to: 'ada@example.com', title: 'Note updated: Quarterly plan', body: 'Your note "Quarterly plan", tagged urgent, was updated.' }]]);
  assert.equal(providers.push.delivered.get(`${e.id}:${ADA.id}:push`).to, 'push-ada');
  const sent = await rows();
  assert.deepEqual(sent.map((d) => [d.status, d.attempts, d.provider_id]), [['sent', 1, 'email-1'], ['sent', 1, 'push-1']]);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'nothing left to send');
  assert.equal(providers.email.attempts.length, 1);
});

test('a failed send is tried again after a backoff that grows', T, async () => {
  const { dispatcher, store, providers, clock } = setup({ backoff: { baseMs: 1000, capMs: 60_000 } });
  await adaWatches(store, { channels: ['email'] });
  await dispatcher.handleEvent(event());
  providers.email.next('fail', 'fail');
  const start = clock.now().getTime();
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 });
  let [row] = await rows();
  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 1);
  assert.match(row.last_error, /503/);
  assert.equal(row.next_attempt_at.getTime() - start, 500, 'the first wait: half of 1 s (jitter fixed at half)');
  clock.advance(499);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'not due yet');
  clock.advance(1);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 });
  [row] = await rows();
  assert.equal(row.attempts, 2);
  assert.equal(row.next_attempt_at.getTime() - clock.now().getTime(), 1000, 'the second wait: half of 2 s');
  clock.advance(1000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  [row] = await rows();
  assert.deepEqual([row.status, row.attempts, row.last_error], ['sent', 3, null]);
});

test('a rate-limited send waits at least as long as the provider asked', T, async () => {
  const { dispatcher, store, providers, clock } = setup();
  await adaWatches(store, { channels: ['sms'] });
  await dispatcher.handleEvent(event());
  providers.sms.next({ kind: 'rate-limit', retryAfterMs: 30_000 });
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 });
  const [row] = await rows();
  assert.equal(row.next_attempt_at.getTime() - clock.now().getTime(), 45_000, '30 s asked, plus jitter spread over 30 s more (fixed at half)');
  assert.match(row.last_error, /429/);
});

test('a send that times out is tried again with the same key, and delivered once', T, async () => {
  const { dispatcher, store, providers, clock } = setup({ timeoutMs: 150 });
  await adaWatches(store, { channels: ['push'] });
  await dispatcher.handleEvent(event());
  providers.push.next('timeout');
  const started = Date.now();
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 }, 'the dispatcher gave up waiting');
  assert.ok(Date.now() - started < 1500, `it waited ${Date.now() - started} ms; the timeout is 150 ms`);
  clock.advance(60_000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  assert.equal(providers.push.attempts.length, 2, 'two attempts');
  assert.equal(new Set(providers.push.attempts.map((a) => a.idempotencyKey)).size, 1, 'with one idempotency key');
  assert.equal(providers.push.delivered.size, 1, 'so the provider delivered it once, though the first answer was lost');
});

test('what can\'t be sent goes to the dead-letter queue, and can be sent again from there', T, async () => {
  const { dispatcher, store, providers, clock } = setup({ maxAttempts: 3 });
  await adaWatches(store, { channels: ['email', 'sms'] });
  const e = event();
  await dispatcher.handleEvent(e);
  providers.email.next('fail', 'fail', 'fail');
  providers.sms.next('reject');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 1 }, 'a rejected number is dead at once');
  clock.advance(60_000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 });
  clock.advance(60_000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 1 }, 'the third failure is the last');
  const dead = await store.deliveriesOf(ADA.id, { status: 'dead' });
  assert.deepEqual(dead.map((d) => [d.channel, d.attempts]), [['email', 3], ['sms', 1]]);
  assert.match(dead[0].lastError, /503/);
  assert.match(dead[1].lastError, /400 invalid recipient/);
  clock.advance(600_000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'nothing tries a dead letter again by itself');
  assert.equal(await store.redrive(ADA.id, e.id, 'email', clock.now()), true);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 }, 'redriven, it goes out');
});

test('two dispatchers at once never send one delivery twice', T, async () => {
  const one = setup();
  const two = createDispatcher({ pool, providers: one.providers, now: one.clock.now, random: () => 0.5, timeoutMs: 1000 });
  await adaWatches(one.store, { channels: ['email', 'sms', 'push'] });
  for (let i = 0; i < 10; i += 1) await one.dispatcher.handleEvent(event({ noteId: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}` }));
  const slow = (provider) => {
    const send = provider.send;
    provider.send = async (m) => {
      await sleep(20);
      return send(m);
    };
  };
  Object.values(one.providers).forEach(slow);
  const [a, b] = await Promise.all([one.dispatcher.runOnce({ limit: 20 }), two.runOnce({ limit: 20 })]);
  assert.equal(a.sent + b.sent, 30, `30 deliveries, sent ${a.sent} + ${b.sent}`);
  const attempts = Object.values(one.providers).reduce((n, p) => n + p.attempts.length, 0);
  assert.equal(attempts, 30, 'each attempted once');
});

// --- The whole service ------------------------------------------------------------------------

test('end to end: a note written with the outbox reaches the user\'s inbox through the bus', T, async () => {
  const notes = createPgStore(notesPool, { outbox: true });
  const bus = createMemoryBus({ log: () => {} });
  const relay = createPollingRelay({ pool: notesPool, bus, log: () => {} });
  const { dispatcher, store, providers } = setup();
  await adaWatches(store, { channels: ['email'] });
  const subscription = await consume(bus, dispatcher);
  try {
    const note = await notes.create({ title: 'Launch checklist', body: 'x', tags: ['urgent'], ownerId: ADA.id });
    await notes.update(note.id, { title: 'Launch checklist v2' }, { ownerId: ADA.id });
    await notes.create({ title: 'Groceries', body: 'y', tags: ['home'], ownerId: ADA.id });
    await relay.runOnce();
    const until = Date.now() + 5000;
    while (!bus.drained('notifications') && Date.now() < until) await sleep(20);
    assert.ok(bus.drained('notifications'), 'the consumer handled every event');
    assert.deepEqual(await dispatcher.runOnce(), { sent: 2, retry: 0, dead: 0 });
    assert.deepEqual([...providers.email.delivered.values()].map((m) => m.title).sort(), ['Note created: Launch checklist', 'Note updated: Launch checklist v2'], 'the two writes to the watched note, and not the groceries');
  } finally {
    await subscription.stop();
    await notesPool.query('TRUNCATE outbox, notes CASCADE');
  }
});

test('the API sets watches and preferences, shows the dead letters, and redrives one', T, async () => {
  const { dispatcher, providers, clock } = setup();
  const server = createNotificationsApp({ dispatcher, now: clock.now }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, body, user = ADA.id) => fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { 'x-user-id': user } : {}) },
    body: body && JSON.stringify(body),
  });
  try {
    assert.equal((await call('GET', '/watches', undefined, null)).status, 401, 'no user, no answer');
    assert.equal((await call('PUT', '/watches/urgent', { channels: ['fax'] })).status, 400);
    assert.equal((await call('PUT', '/watches/urgent', { channels: ['sms'] })).status, 200);
    const prefs = await call('PUT', '/preferences', { phone: '+15550100', quietHours: { start: '22:00', end: '07:00', timeZone: 'Europe/Berlin' } });
    assert.deepEqual((await prefs.json()).quietHours, { start: '22:00', end: '07:00', timeZone: 'Europe/Berlin' });
    assert.equal((await call('PUT', '/preferences', { quietHours: { start: '25:00', end: '07:00' } })).status, 400);
    assert.deepEqual((await (await call('GET', '/watches')).json()).watches, [{ tag: 'urgent', channels: ['sms'] }]);
    const e = event();
    await dispatcher.handleEvent(e); // 12:00 UTC is 14:00 in Berlin: not quiet
    providers.sms.next('reject');
    await dispatcher.runOnce();
    const dead = (await (await call('GET', '/dead-letters')).json()).deliveries;
    assert.deepEqual(dead.map((d) => [d.eventId, d.channel, d.status]), [[e.id, 'sms', 'dead']]);
    assert.equal((await call('GET', '/dead-letters', undefined, BOB.id).then((r) => r.json())).deliveries.length, 0, 'Bob sees only his own');
    assert.equal((await call('POST', `/dead-letters/${e.id}/sms/redrive`, undefined, BOB.id)).status, 404, 'nor can he redrive Ada\'s');
    assert.equal((await call('POST', `/dead-letters/${e.id}/sms/redrive`)).status, 202);
    assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
    assert.equal((await call('DELETE', '/watches/urgent')).status, 204);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
