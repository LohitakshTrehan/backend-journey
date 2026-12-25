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
// its backoff cap, so the waits are exact. A test can pass its own random.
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
  await store.setPreferences(ADA.id, { email: 'ada@example.com', phone: '+15555550100', pushToken: 'push-ada', ...prefs });
}
const rows = async () => (await pool.query('SELECT * FROM deliveries ORDER BY event_id, channel')).rows;
// Runs fn, and returns, for each client given back to pool meanwhile, whether it came back with an
// error: true for client.release(err), which makes the pool close that connection, false for release().
async function releasedWithError(pool, fn) {
  const released = [];
  const record = (err) => released.push(Boolean(err));
  pool.on('release', record);
  try {
    await fn();
  } finally {
    pool.off('release', record);
  }
  return released;
}

// The test's pool, except that next(pattern) makes the next query whose SQL matches fail, once: the
// connection it ran on is lost, on cue.
function flakyPool() {
  const patterns = [];
  return {
    next: (...more) => patterns.push(...more),
    connect: () => pool.connect(),
    query(text, values) {
      const i = patterns.findIndex((pattern) => pattern.test(text));
      if (i < 0) return pool.query(text, values);
      patterns.splice(i, 1);
      return Promise.reject(new Error('Connection terminated unexpectedly (on cue)'));
    },
  };
}

// --- Quiet hours -------------------------------------------------------------------------------

test('quietUntil: inside the quiet hours it gives their end, in the user\'s own time zone', T, () => {
  const night = { start: 22 * 60, end: 7 * 60, timeZone: 'UTC' };
  const at = (iso, quiet) => quietUntil(new Date(iso), quiet)?.toISOString() ?? null;
  assert.equal(at('2027-07-01T21:59:00Z', night), null, '21:59 is before 22:00');
  assert.equal(at('2027-07-01T22:00:00Z', night), '2027-07-02T07:00:00.000Z', 'the window includes its start');
  assert.equal(at('2027-07-01T23:30:15Z', night), '2027-07-02T07:00:00.000Z', 'past midnight, it ends the next morning');
  assert.equal(at('2027-07-02T06:59:30Z', night), '2027-07-02T07:00:00.000Z');
  assert.equal(at('2027-07-02T06:59:30.250Z', night), '2027-07-02T07:00:00.000Z', 'to the millisecond');
  assert.equal(at('2027-07-02T00:30:00Z', night), '2027-07-02T07:00:00.000Z', 'half an hour after midnight');
  assert.equal(at('2027-07-02T07:00:00Z', night), null, 'and excludes its end');
  const early = { start: 0, end: 6 * 60, timeZone: 'UTC' };
  assert.equal(at('2027-07-01T03:00:00Z', early), '2027-07-01T06:00:00.000Z', 'a window that starts at midnight, which is minute 0: 0 is a time, not a missing value');
  assert.equal(at('2027-07-01T06:00:00Z', early), null);
  const late = { start: 22 * 60, end: 0, timeZone: 'UTC' };
  assert.equal(at('2027-07-01T23:00:00Z', late), '2027-07-02T00:00:00.000Z', 'a window that ends at midnight');
  assert.equal(at('2027-07-02T00:30:00Z', late), null, 'and is over half an hour later');
  const lunch = { start: 13 * 60, end: 14 * 60, timeZone: 'UTC' };
  assert.equal(at('2027-07-01T13:20:00Z', lunch), '2027-07-01T14:00:00.000Z', 'a window that doesn\'t wrap');
  assert.equal(at('2027-07-01T13:00:00Z', lunch), '2027-07-01T14:00:00.000Z', 'a window that doesn\'t wrap includes its start');
  assert.equal(at('2027-07-01T14:00:00Z', lunch), null, 'and excludes its end');
  assert.equal(at('2027-07-01T14:20:00Z', lunch), null);
  const evening = { start: 20 * 60, end: 10 * 60, timeZone: 'UTC' };
  assert.equal(at('2027-07-01T20:30:00Z', evening), '2027-07-02T10:00:00.000Z', 'a window longer than 12 hours: 13.5 hours ahead');
  const india = { start: 22 * 60, end: 7 * 60, timeZone: 'Asia/Kolkata' };
  assert.equal(at('2027-07-01T16:00:00Z', india), null, '16:00 UTC is 21:30 in India');
  assert.equal(at('2027-07-01T17:00:00Z', india), '2027-07-02T01:30:00.000Z', '17:00 UTC is 22:30 there: quiet until 07:00 IST, 01:30 UTC');
  const california = { start: 22 * 60, end: 7 * 60, timeZone: 'America/Los_Angeles' };
  assert.equal(at('2027-07-02T06:00:00Z', california), '2027-07-02T14:00:00.000Z', '06:00 UTC is 23:00 in California, in summer time');
  assert.equal(at('2027-07-01T12:00:00Z', null), null, 'no quiet hours');
  assert.equal(at('2027-07-01T12:00:00Z', { start: 600, end: 600, timeZone: 'UTC' }), null, 'a window that starts where it ends is empty');
});

test('quietUntil: on the nights the clocks change, quiet hours still end at their local time', T, () => {
  const california = { start: 22 * 60, end: 7 * 60, timeZone: 'America/Los_Angeles' };
  const at = (iso) => quietUntil(new Date(iso), california)?.toISOString() ?? null;
  // 7 November 2027: at 02:00 summer time the clocks go back to 01:00. The night is 10 hours long.
  assert.equal(at('2027-11-07T06:00:00Z'), '2027-11-07T15:00:00.000Z', '23:00 PDT: quiet until 07:00 PST, not 06:00 (the night has an extra hour)');
  assert.equal(at('2027-11-07T09:30:00Z'), '2027-11-07T15:00:00.000Z', '01:30 PDT, the first of two: still 07:00 PST');
  // 14 March 2027: at 02:00 winter time the clocks go forward to 03:00. The night is 8 hours long.
  assert.equal(at('2027-03-14T07:00:00Z'), '2027-03-14T14:00:00.000Z', '23:00 PST: quiet until 07:00 PDT, not 08:00 (the night is an hour short)');
  assert.equal(at('2027-03-14T11:00:00Z'), '2027-03-14T14:00:00.000Z', '04:00 PDT, after the change: 07:00 PDT');
  // Quiet hours that end at 02:30, which that night never comes: they end when the clocks jump past it.
  const late = { start: 22 * 60, end: 2 * 60 + 30, timeZone: 'America/Los_Angeles' };
  const lateAt = (iso) => quietUntil(new Date(iso), late)?.toISOString() ?? null;
  assert.equal(lateAt('2027-03-14T07:13:00Z'), '2027-03-14T10:00:00.000Z', '23:13 PST: quiet until 02:00 PST, when the clocks jump to 03:00 PDT, past the 02:30 end');
  assert.equal(lateAt('2027-03-14T09:59:30Z'), '2027-03-14T10:00:00.000Z', '01:59:30 PST: half a minute left');
  assert.equal(lateAt('2027-03-14T10:00:00Z'), null, '03:00 PDT: no longer quiet');
  // Lord Howe Island's clocks change by half an hour: back on 4 April 2027, forward on 3 October.
  const lordHowe = (iso) => quietUntil(new Date(iso), { start: 22 * 60, end: 7 * 60, timeZone: 'Australia/Lord_Howe' })?.toISOString() ?? null;
  assert.equal(lordHowe('2027-04-03T12:00:00Z'), '2027-04-03T20:30:00.000Z', '23:00, 8.5 hours before 07:00 that night');
  assert.equal(lordHowe('2027-10-02T12:30:00Z'), '2027-10-02T20:00:00.000Z', '23:00, 7.5 hours before 07:00 that night');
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
  await store.setPreferences(ADA.id, { email: 'ada@example.com', phone: '+15555550100', pushToken: null, channels: ['email', 'push'] });
  assert.equal(await dispatcher.handleEvent(event()), 1, 'sms is turned off, and there is no push token');
  assert.deepEqual((await rows()).map((d) => d.channel), ['email']);
  await store.setWatch(ADA.id, 'billing', ['sms']);
  assert.equal(await dispatcher.handleEvent(event({ tags: ['billing', 'urgent'] })), 1, 'a watch on a channel she turned off takes nothing from her other watch');
  await pool.query('DELETE FROM preferences');
  assert.equal(await dispatcher.handleEvent(event()), 0, 'no preferences: nowhere to send');
});

test('one notification per event and channel, however often the event arrives or however many tags match', T, async () => {
  const flaky = flakyPool();
  const { dispatcher, store } = setup({ pool: flaky });
  await adaWatches(store, { channels: ['email'] });
  await store.setWatch(ADA.id, 'billing', ['email', 'sms']);
  const e = event({ tags: ['urgent', 'billing'] });
  assert.equal(await dispatcher.handleEvent(e), 2, 'two watched tags, one email and one sms');
  assert.equal(await dispatcher.handleEvent(e), 0, 'the same event again, as a bus redelivers it: nothing new');
  assert.deepEqual((await rows()).map((d) => d.channel), ['email', 'sms']);
  assert.equal((await rows())[0].body, 'Your note "Quarterly plan", tagged billing, urgent, was updated.');
  assert.equal(await dispatcher.handleEvent(event({ tags: ['urgent'] })), 1, 'a new event for the same note is a new notification');
  await store.setWatch(ADA.id, 'billing', ['sms']);
  assert.equal(await dispatcher.handleEvent(event({ tags: ['billing', 'urgent'] })), 2, 'billing on sms and urgent on email: each matched watch adds its own channels');
  assert.equal(await dispatcher.handleEvent(event({ tags: ['urgent'] })), 1, 'only urgent: the email, and not billing\'s sms');
  assert.deepEqual((await rows()).slice(-3).map((d) => d.channel), ['email', 'sms', 'email']);
  const onlyBilling = event({ tags: ['billing'] });
  await dispatcher.handleEvent(onlyBilling);
  assert.deepEqual((await rows()).filter((d) => d.event_id === onlyBilling.id).map((d) => d.channel), ['sms'], 'setting a watch again replaces its channels');
  // The database goes away between the email's row and the sms's. handleEvent must fail, so the bus
  // delivers the event again, and then it must add what's missing.
  await store.setWatch(ADA.id, 'billing', ['email', 'sms']);
  const half = event({ tags: ['billing'] });
  const query = flaky.query;
  let inserts = 0;
  flaky.query = (text, values) => {
    if (/INSERT INTO deliveries/.test(text)) inserts += 1;
    if (inserts === 2) flaky.next(/INSERT INTO deliveries/);
    return query(text, values);
  };
  await assert.rejects(dispatcher.handleEvent(half), /on cue/, 'a failed insert must reach the bus: an event whose handler succeeds is never delivered again');
  flaky.query = query;
  await sleep(50); // if you add the rows side by side, the other one lands
  const missing = 2 - (await rows()).filter((d) => d.event_id === half.id).length;
  assert.equal(await dispatcher.handleEvent(half), missing, 'delivered again, the event adds the rows it had not added');
  assert.deepEqual((await rows()).filter((d) => d.event_id === half.id).map((d) => d.channel), ['email', 'sms'], 'one row for each channel');
});

test('a deleted note is matched on the tags it had', T, async () => {
  const flaky = flakyPool();
  const { dispatcher, store } = setup({ pool: flaky });
  await adaWatches(store, { channels: ['email'] });
  await dispatcher.handleEvent(event({ type: 'note.created', title: 'Old plan', tags: ['urgent'] }));
  const deleted = event({ type: 'note.deleted' });
  flaky.next(/INSERT INTO deliveries/);
  await assert.rejects(dispatcher.handleEvent(deleted), /on cue/, 'the first time, the insert fails');
  assert.equal(await dispatcher.handleEvent(deleted), 1, 'the delete is matched on the tags remembered from note.created, also when it is handled a second time');
  const [, row] = await rows();
  assert.equal(row.title, 'Note deleted: Old plan');
  assert.equal(await dispatcher.handleEvent(event({ type: 'note.deleted', noteId: '22222222-2222-4222-8222-222222222222' })), 0, 'a note never seen: no tags to match');
  const other = '33333333-3333-4333-8333-333333333333';
  const created = event({ type: 'note.created', noteId: other, tags: ['urgent'] });
  assert.equal(await dispatcher.handleEvent(created), 1);
  const edited = event({ noteId: other, title: 'Edited while urgent', tags: ['urgent'] });
  assert.equal(await dispatcher.handleEvent(event({ noteId: other, tags: [] })), 0, 'its tag removed: nothing to tell');
  assert.equal(await dispatcher.handleEvent(created), 0, 'an old event delivered again adds nothing, and must not bring the tag back');
  assert.equal(await dispatcher.handleEvent(edited), 1, 'an older event that comes late is matched on the tags it carries');
  assert.equal(await dispatcher.handleEvent(event({ type: 'note.deleted', noteId: other })), 0, 'deleted without the tag: rememberNote must have seen the untagged update too');
  await store.removeWatch(ADA.id, 'urgent');
  const unwatched = '44444444-4444-4444-8444-444444444444';
  assert.equal(await dispatcher.handleEvent(event({ type: 'note.created', noteId: unwatched, title: 'Rota', tags: ['urgent'] })), 0, 'nobody watches urgent now');
  await store.setWatch(ADA.id, 'urgent', ['email']);
  assert.equal(await dispatcher.handleEvent(event({ type: 'note.deleted', noteId: unwatched })), 1, 'deleted once Ada watches urgent again: rememberNote kept its tags while nobody watched');
});

test('during quiet hours a delivery waits until they end, then goes out as the preferences say then', T, async () => {
  const { dispatcher, store, clock, providers } = setup({ start: '2027-07-01T17:00:00Z' }); // 22:30 in India
  const quiet = { start: 22 * 60, end: 7 * 60, timeZone: 'Asia/Kolkata' };
  await adaWatches(store, { channels: ['email', 'sms', 'push'], prefs: { quiet } });
  const e = event();
  await dispatcher.handleEvent(e);
  const added = await rows();
  assert.equal(added.length, 3, 'handleEvent added an email, an sms and a push');
  for (const row of added) assert.equal(row.next_attempt_at.toISOString(), '2027-07-02T01:30:00.000Z', `the ${row.channel}: not before 07:00 in India`);
  clock.set('2027-07-02T01:29:00Z');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'still quiet at 06:59');
  // In the night, Ada changes her email address, turns sms off and removes her push token.
  await store.setPreferences(ADA.id, { email: 'ada@new.example.com', phone: '+15555550100', pushToken: null, channels: ['email', 'push'], quiet });
  clock.set('2027-07-02T01:30:00Z');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 }, 'at 07:00, only the email goes');
  assert.deepEqual(providers.email.attempts.map((a) => [a.to, a.idempotencyKey]), [['ada@new.example.com', `${e.id}:${ADA.id}:email:1`]],
    'to the address she has now, as a new generation: under the old key, a provider would answer with the message it sent to the old address');
  assert.deepEqual([providers.sms.attempts.length, providers.push.attempts.length], [0, 0], 'nothing on a channel she turned off, or has no address for');
  assert.deepEqual((await rows()).map((d) => [d.channel, d.status, d.last_error]), [
    ['email', 'sent', null],
    ['push', 'cancelled', 'cancelled: the preferences have no address for push'],
    ['sms', 'cancelled', 'cancelled: sms is turned off in the preferences'],
  ]);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'a cancelled delivery is never tried again');
  assert.deepEqual(await store.deliveriesOf(ADA.id, { status: 'dead' }), [], 'nor is it a dead letter: nothing failed');
});

// --- Sending -----------------------------------------------------------------------------------

test('runOnce sends what is due, once, with the delivery as the idempotency key', T, async () => {
  const { dispatcher, store, providers, clock } = setup();
  await adaWatches(store);
  const e = event();
  await dispatcher.handleEvent(e);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 2, retry: 0, dead: 0 });
  assert.deepEqual([...providers.email.delivered.entries()], [[`${e.id}:${ADA.id}:email:0`, { id: 'email-1', to: 'ada@example.com', title: 'Note updated: Quarterly plan', body: 'Your note "Quarterly plan", tagged urgent, was updated.' }]]);
  assert.equal(providers.push.delivered.get(`${e.id}:${ADA.id}:push:0`).to, 'push-ada');
  const sent = await rows();
  assert.deepEqual(sent.map((d) => [d.status, d.attempts, d.provider_id]), [['sent', 1, 'email-1'], ['sent', 1, 'push-1']]);
  assert.equal(sent[0].sent_at.toISOString(), clock.now().toISOString(), 'sent_at comes from the dispatcher\'s clock');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'nothing left to send');
  assert.equal(providers.email.attempts.length, 1);
  // Two users in one run. While a send is under way, its row is leased for twice the timeout.
  await store.setWatch(BOB.id, 'urgent', ['email']);
  await store.setPreferences(BOB.id, { email: BOB.email });
  await dispatcher.handleEvent(event());
  await dispatcher.handleEvent(event({ ownerId: BOB.id, noteId: '22222222-2222-4222-8222-222222222222' }));
  const send = providers.email.send;
  const leases = [];
  providers.email.send = async (m) => {
    leases.push(...(await rows()).filter((d) => d.status === 'pending' && d.channel === 'email').map((d) => d.leased_until - clock.now()));
    return send(m);
  };
  await dispatcher.runOnce();
  assert.deepEqual(providers.email.attempts.slice(1).map((a) => a.to).sort(), ['ada@example.com', BOB.email], 'each user\'s message goes to their own address');
  assert.ok(leases.length > 0 && leases.every((ms) => ms === 400), `leased for ${leases[0]} ms: a send may take the whole 200 ms timeout, so its lease is twice that`);
});

test('a failed send is tried again after a backoff that grows', T, async () => {
  const { dispatcher, store, providers, clock } = setup({ backoff: { baseMs: 1000, capMs: 60_000 }, timeoutMs: 5000 }); // leases last 10 s, longer than the waits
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

  // Another jitter, and a wait longer than the backoff's cap: the provider's wait is never cut short.
  // And the attempt is made 10 minutes after the delivery was due, as after an outage: the wait
  // counts from now, not from when it was due.
  await pool.query('TRUNCATE deliveries');
  const other = setup({ random: () => 0.2, backoff: { baseMs: 1000, capMs: 60_000 } });
  await other.dispatcher.handleEvent(event());
  other.clock.advance(600_000);
  other.providers.sms.next({ kind: 'rate-limit', retryAfterMs: 90_000 });
  assert.deepEqual(await other.dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 });
  const [again] = await rows();
  assert.equal(again.next_attempt_at.getTime() - other.clock.now().getTime(), 108_000, '90 s asked, over the 60 s cap, plus 0.2 of 90 s, from now (not from 10 minutes ago, when it was due)');
});

test('a send that times out is tried again with the same key, and delivered once', T, async () => {
  const { dispatcher, store, providers, clock } = setup({ timeoutMs: 150 });
  await adaWatches(store, { channels: ['push'] });
  await dispatcher.handleEvent(event());
  providers.push.next('timeout');
  let abortedAfter = null; // how long after the send began its signal aborted
  const send = providers.push.send;
  providers.push.send = (m) => {
    const began = Date.now();
    m.signal?.addEventListener('abort', () => { abortedAfter = Date.now() - began; });
    return send(m);
  };
  const first = await Promise.race([dispatcher.runOnce(), sleep(1500).then(() => 'still waiting')]);
  assert.notEqual(first, 'still waiting', 'runOnce was still waiting after 1.5 s; the timeout is 150 ms: pass send a signal from AbortSignal.timeout(timeoutMs)');
  assert.deepEqual(first, { sent: 0, retry: 1, dead: 0 }, 'the dispatcher gave up waiting');
  assert.equal(providers.push.attempts[0].signal?.aborted, true, 'the abandoned send\'s signal aborted, so the provider\'s request was cancelled too');
  assert.ok(abortedAfter >= 140 && abortedAfter <= 220, `the send gave up ${abortedAfter} ms after it began; the timeout is 150 ms (AbortSignal.timeout(timeoutMs)), and its lease ends at twice that, when another dispatcher may send it too`);
  providers.push.send = send;
  clock.advance(60_000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  assert.equal(providers.push.attempts.length, 2, 'two attempts');
  assert.equal(new Set(providers.push.attempts.map((a) => a.idempotencyKey)).size, 1, 'with one idempotency key');
  assert.equal(providers.push.delivered.size, 1, 'so the provider delivered it once, though the first answer was lost');

  // The provider takes the message, and then the database is lost before markSent. It's the last attempt,
  // but the send didn't fail, so this is no dead letter: once the lease ends, the same key goes out again.
  const flaky = flakyPool();
  const last = setup({ pool: flaky, maxAttempts: 1 });
  const { email } = last.providers;
  const slowly = email.send;
  email.send = async (m) => {
    await sleep(100);
    return slowly(m);
  };
  await pool.query('TRUNCATE deliveries');
  await adaWatches(store, { channels: ['email', 'push'] });
  await last.dispatcher.handleEvent(event());
  flaky.next(/SET status = 'sent'/); // the push's: the email is still on its way
  await assert.rejects(last.dispatcher.runOnce(), /on cue/, 'runOnce passes on an outcome that could not be recorded');
  const [mail, push] = await rows();
  assert.equal(push.status, 'pending', 'the provider took the message, so a failed markSent must not make it a dead letter: only the send belongs in the try');
  assert.equal(mail.status, 'sent', 'and runOnce waits for its other sends before it throws');
  last.clock.advance(400);
  assert.deepEqual(await last.dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  assert.equal(last.providers.push.delivered.size, 1, 'sent again with its key, and delivered once');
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
  assert.deepEqual(await store.redrive(ADA.id, e.id, 'email', clock.now()), { redriven: true });
  providers.email.next('fail');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 }, 'redriven, it has all its attempts again');
  clock.advance(60_000);
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 }, 'and goes out');
});

test('a redrive sends to the address the user has now, with a new key, or stays dead if there is none', T, async () => {
  const { dispatcher, store, providers, clock } = setup();
  await adaWatches(store, { channels: ['email', 'sms', 'push'], prefs: { phone: '+1555BAD' } });
  const e = event();
  await dispatcher.handleEvent(e);
  providers.email.next('reject');
  providers.sms.next('reject');
  providers.push.next('reject');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 3 });
  // Ada fixes her number, removes her email address, and turns push off.
  await store.setPreferences(ADA.id, { email: null, phone: '+15555550100', pushToken: 'push-ada', channels: ['email', 'sms'] });
  const worked = await releasedWithError(pool, async () => assert.deepEqual(await store.redrive(ADA.id, e.id, 'sms', clock.now()), { redriven: true }));
  assert.deepEqual(worked, [false], 'a redrive gives its client back with no error, so the pool can lend it out again');
  const failed = await releasedWithError(pool, () => assert.rejects(store.redrive(ADA.id, '99999999999999999999', 'sms', clock.now()), { code: '22003' }));
  assert.deepEqual(failed, [true], 'a redrive that fails, here on an id too big for a bigint, gives its client back with the error, so the pool closes that connection instead of lending it out again');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  assert.deepEqual(providers.sms.attempts.map((a) => [a.to, a.idempotencyKey]), [
    ['+1555BAD', `${e.id}:${ADA.id}:sms:0`],
    ['+15555550100', `${e.id}:${ADA.id}:sms:1`],
  ], 'the redrive went to the fixed number, with a new key: a provider that kept the old key\'s answer would replay its error');
  const email = await store.redrive(ADA.id, e.id, 'email', clock.now());
  assert.deepEqual(email, { redriven: false, reason: 'not redriven: the preferences have no address for email' });
  const push = await store.redrive(ADA.id, e.id, 'push', clock.now());
  assert.deepEqual(push, { redriven: false, reason: 'not redriven: push is turned off in the preferences' });
  const dead = await store.deliveriesOf(ADA.id, { status: 'dead' });
  assert.deepEqual(dead.map((d) => [d.channel, d.lastError]), [['email', email.reason], ['push', push.reason]], 'both stay dead, with the reason');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 });
  assert.deepEqual(await store.redrive(ADA.id, e.id, 'sms', clock.now()), { redriven: false, reason: 'no such dead letter' }, 'the sms is sent: not a dead letter');
  await store.setPreferences(ADA.id, { email: 'ada@example.com' });
  const clicks = await Promise.all(Array.from({ length: 5 }, () => store.redrive(ADA.id, e.id, 'email', clock.now())));
  assert.equal(clicks.filter((c) => c.redriven).length, 1, 'five clicks on redrive at once make one new generation');
});

test('a retry that comes due in quiet hours waits until they end, without spending an attempt', T, async () => {
  const { dispatcher, store, providers, clock } = setup({ start: '2027-07-01T21:59:30Z' });
  await adaWatches(store, { channels: ['sms'], prefs: { quiet: { start: 22 * 60, end: 7 * 60, timeZone: 'UTC' } } });
  await dispatcher.handleEvent(event());
  providers.sms.next({ kind: 'rate-limit', retryAfterMs: 30_000 });
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 1, dead: 0 }, 'at 21:59:30, before quiet hours');
  clock.set('2027-07-01T22:00:15Z');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'the retry came due at 22:00:15, inside quiet hours: not sent');
  let [row] = await rows();
  assert.deepEqual([row.status, row.attempts, row.next_attempt_at.toISOString()], ['pending', 1, '2027-07-02T07:00:00.000Z'], 'put back until 07:00, its attempts unchanged');
  assert.equal(providers.sms.attempts.length, 1);
  clock.set('2027-07-02T07:00:00Z');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  [row] = await rows();
  assert.deepEqual([row.status, row.attempts], ['sent', 2]);
});

test('two dispatchers at once never send one delivery twice', T, async () => {
  const one = setup();
  const two = createDispatcher({ pool, providers: one.providers, now: one.clock.now, random: () => 0.5, timeoutMs: 1000 });
  await adaWatches(one.store, { channels: ['email', 'sms', 'push'] });
  for (let i = 0; i < 10; i += 1) await one.dispatcher.handleEvent(event({ noteId: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}` }));
  let open = 0; // sends under way, and the most at once
  let most = 0;
  const slow = (provider) => {
    const send = provider.send;
    provider.send = async (m) => {
      open += 1;
      most = Math.max(most, open);
      await sleep(20);
      open -= 1;
      return send(m);
    };
  };
  Object.values(one.providers).forEach(slow);
  const [a, b] = await Promise.all([one.dispatcher.runOnce({ limit: 20 }), two.runOnce({ limit: 20 })]);
  assert.equal(a.sent + b.sent, 30, `30 deliveries, sent ${a.sent} + ${b.sent}`);
  const attempts = Object.values(one.providers).reduce((n, p) => n + p.attempts.length, 0);
  assert.equal(attempts, 30, 'each attempted once');
  assert.ok(most > 2, `at most ${most} sends at once: one after another, a run of slow sends outlasts its leases`);
});

test('a leased delivery waits for its lease to end, and a locked one is skipped, not waited for', T, async () => {
  const { dispatcher, store, providers, clock } = setup();
  await adaWatches(store, { channels: ['email'] });
  const first = event();
  await dispatcher.handleEvent(first);
  assert.equal((await store.claimDue(clock.now(), { leaseMs: 1000 })).length, 1, 'another dispatcher leases it');
  assert.deepEqual(await dispatcher.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'leased: this dispatcher leaves it alone');
  clock.advance(1000);
  await dispatcher.handleEvent(event({ noteId: '22222222-2222-4222-8222-222222222222' }));
  const other = await pool.connect();
  try {
    await other.query('BEGIN');
    await other.query('SELECT 1 FROM deliveries WHERE event_id = $1 FOR UPDATE', [first.id]); // a dispatcher in the middle of leasing it
    const result = await Promise.race([dispatcher.runOnce(), sleep(2000).then(() => 'blocked')]);
    assert.deepEqual(result, { sent: 1, retry: 0, dead: 0 }, 'the locked row is skipped, and the other is sent, without waiting for the lock');
  } finally {
    await other.query('ROLLBACK');
    other.release();
  }
  assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 }, 'once unlocked, and its lease over, the first goes too');
  assert.equal(providers.email.attempts.length, 2);
  const oldest = event();
  await dispatcher.handleEvent(oldest);
  clock.advance(1000);
  await dispatcher.handleEvent(event());
  assert.deepEqual(await dispatcher.runOnce({ limit: 1 }), { sent: 1, retry: 0, dead: 0 }, 'one at a time, when asked');
  assert.equal((await rows()).find((d) => d.event_id === oldest.id).status, 'sent', 'the one that has waited longest goes first');

  // A dispatcher freezes in the middle of a send, as when its machine is paused, and wakes after its lease
  // has ended and another has dealt with the delivery. What it records then must change nothing.
  async function frozen(outcome, meanwhile, maxAttempts = 1) {
    await pool.query('TRUNCATE deliveries');
    const e = event();
    await dispatcher.handleEvent(e);
    let began;
    let wake;
    const sending = new Promise((resolve) => { began = resolve; });
    const woken = new Promise((resolve) => { wake = resolve; });
    const send = async () => {
      began();
      await woken;
      if (outcome instanceof Error) throw outcome;
      return outcome;
    };
    const sleeper = createDispatcher({ pool, providers: { email: { send } }, now: clock.now, random: () => 0.5, timeoutMs: 200, maxAttempts });
    const run = sleeper.runOnce();
    await sending;
    clock.advance(400);
    await meanwhile(e);
    wake();
    await run;
    return (await rows())[0];
  }
  const sentMeanwhile = async () => assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
  const lost = new Error('socket hang up');
  for (const maxAttempts of [1, 3]) {
    const late = await frozen(lost, sentMeanwhile, maxAttempts);
    assert.deepEqual([late.status, late.last_error], ['sent', null], 'a failure that comes after another dispatcher\'s success must not make a dead letter, or a retry: a redrive would send the message twice');
    const failed = await frozen(lost, async () => {
      providers.email.next('fail');
      await dispatcher.runOnce();
    }, maxAttempts);
    assert.deepEqual([failed.status, failed.attempts], ['pending', 1], 'the other dispatcher\'s failure was attempt 1: the late one is not another, nor the last');
    assert.match(failed.last_error, /503/);
  }
  const rejected = async () => {
    providers.email.next('reject');
    await dispatcher.runOnce();
  };
  const sentAfterAll = await frozen({ id: 'late' }, rejected);
  assert.equal(sentAfterAll.status, 'sent', 'a late success is still a success: the message went out, so it is no dead letter');
  for (const outcome of [{ id: 'too-late' }, lost]) {
    const redriven = await frozen(outcome, async (e) => {
      await rejected();
      await store.redrive(ADA.id, e.id, 'email', clock.now());
    });
    assert.deepEqual([redriven.status, redriven.generation], ['pending', 1], 'what happened to generation 0 says nothing about the redriven generation 1, which has yet to be sent');
  }

  // Or it freezes before the send, with a cancel, a postponement or a new address to record.
  await pool.query('TRUNCATE deliveries');
  await dispatcher.handleEvent(event());
  const [leased] = await store.claimDue(clock.now(), { leaseMs: 400 });
  clock.advance(400);
  await sentMeanwhile();
  const [before] = await rows();
  await store.cancel(leased, 'too late');
  await store.postpone(leased, new Date(clock.now().getTime() + 60_000));
  assert.deepEqual(await rows(), [before], 'cancelled or postponed too late: the delivery stays as the other dispatcher left it');
  // The same with a new address, which either dispatcher may be the first to see.
  const moved = () => store.setPreferences(ADA.id, { email: 'ada@new.example.com' });
  for (const [pattern, meanwhile] of [
    [/SET recipient/, sentMeanwhile], // both see the new address, and the other is quicker
    [/FROM preferences/, async () => { await sentMeanwhile(); await moved(); }], // the other sends to the old one, and then she changes it
  ]) {
    await pool.query('TRUNCATE deliveries');
    await store.setPreferences(ADA.id, { email: 'ada@example.com' });
    await dispatcher.handleEvent(event());
    if (pattern.test('SET recipient')) await moved();
    const already = providers.email.delivered.size;
    let asleep = true;
    const slowPool = {
      connect: () => pool.connect(),
      async query(text, values) {
        if (asleep && pattern.test(text)) {
          asleep = false;
          clock.advance(400);
          await meanwhile();
        }
        return pool.query(text, values);
      },
    };
    const sleeper = createDispatcher({ pool: slowPool, providers, now: clock.now, random: () => 0.5, timeoutMs: 200 });
    assert.deepEqual(await sleeper.runOnce(), { sent: 0, retry: 0, dead: 0 }, 'the other dispatcher has sent it');
    assert.equal(providers.email.delivered.size - already, 1, 'one message, not one from each dispatcher');
  }
});

// --- The whole service ------------------------------------------------------------------------

test('end to end: a note written with the outbox reaches the user\'s inbox through the bus', T, async () => {
  const notes = createPgStore(notesPool, { outbox: true });
  const bus = createMemoryBus({ log: () => {} });
  const relay = createPollingRelay({ pool: notesPool, bus, log: () => {} });
  // First the bus itself: an event whose handler fails comes again, first of all, to the group's next consumer.
  await bus.publish([{ id: 'a' }, { id: 'b' }]);
  const handled = [];
  const failing = await bus.subscribe({ group: 'check', handler: async (e) => { if (e.id === 'a') throw new Error('on cue'); handled.push(e.id); } });
  while (handled.length < 1) await sleep(5);
  await failing.stop();
  const again = await bus.subscribe({ group: 'check', handler: async (e) => { handled.push(e.id); } });
  while (!bus.drained('check')) await sleep(5);
  await again.stop();
  assert.deepEqual(handled, ['b', 'a']);
  await bus.destroy();
  const flaky = flakyPool();
  const { dispatcher, store, providers } = setup({ pool: flaky, timeoutMs: 5000 });
  await adaWatches(store, { channels: ['email'] });
  flaky.next(/INTO known_notes/);
  let subscription = await consume(bus, dispatcher); // it fails on the first event, and goes on
  try {
    const note = await notes.create({ title: 'Launch checklist', body: 'x', tags: ['urgent'], ownerId: ADA.id });
    await notes.update(note.id, { title: 'Launch checklist v2' }, { ownerId: ADA.id });
    await notes.create({ title: 'Groceries', body: 'y', tags: ['home'], ownerId: ADA.id });
    await relay.runOnce();
    const until = Date.now() + 5000;
    while ((await rows()).length < 1 && Date.now() < until) await sleep(5);
    await subscription.stop();
    assert.equal(bus.drained('notifications'), false, 'the event that failed stays pending: consume must pass on what handleEvent throws');
    subscription = await consume(bus, dispatcher);
    while (!bus.drained('notifications') && Date.now() < until) await sleep(20);
    assert.ok(bus.drained('notifications'), 'the consumer handled every event');
    // The dispatcher's own loop, as the service runs it: its first look at the database fails, each send
    // takes 100 ms, and it's told to stop in the middle of them.
    let sending = 0;
    const send = providers.email.send;
    providers.email.send = async (m) => {
      sending += 1;
      await sleep(100);
      return send(m);
    };
    let looks = 0;
    const query = flaky.query;
    flaky.query = (text, values) => {
      if (/SKIP LOCKED/.test(text)) looks += 1;
      return query(text, values);
    };
    flaky.next(/SKIP LOCKED/);
    dispatcher.start({ intervalMs: 10 });
    while (sending < 2 && Date.now() < until) await sleep(5);
    await sleep(50);
    const looked = looks;
    await dispatcher.stop();
    assert.equal(sending, 2, 'the loop goes on after a look that failed, and sends both');
    assert.equal(looked, 2, 'it never starts a run while one is under way');
    assert.deepEqual((await rows()).map((d) => d.status), ['sent', 'sent'], 'stop waits for the sends under way, and for their outcomes');
    assert.deepEqual([...providers.email.delivered.values()].map((m) => m.title).sort(), ['Note created: Launch checklist', 'Note updated: Launch checklist v2'], 'the two writes to the watched note, and not the groceries');
  } finally {
    await subscription.stop();
    await notesPool.query('TRUNCATE outbox, notes CASCADE');
  }
});

test('the API sets watches and preferences, shows the dead letters, and redrives one', T, async () => {
  const { dispatcher, store, providers, clock } = setup();
  const server = createNotificationsApp({ dispatcher, now: clock.now }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, body, user = ADA.id, type = 'application/json') => fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': type, ...(user ? { 'x-user-id': user } : {}) },
    body: body && JSON.stringify(body),
  });
  try {
    assert.equal((await call('GET', '/watches', undefined, null)).status, 401, 'no user, no answer');
    assert.equal((await call('PUT', '/watches/urgent', { channels: ['fax'] })).status, 400);
    assert.equal((await call('PUT', `/watches/${'x'.repeat(31)}`, { channels: ['sms'] })).status, 400, 'a tag longer than the notes app allows');
    const watched = await call('PUT', '/watches/%20Urgent%20', { channels: ['sms'] });
    assert.deepEqual([watched.status, await watched.json()], [200, { tag: 'urgent', channels: ['sms'] }], 'the notes app trims and lowercases tags, so its events say urgent: a watch must too');
    const prefs = await call('PUT', '/preferences', { phone: '+15555550100', quietHours: { start: '22:00', end: '07:00', timeZone: 'Europe/Berlin' } });
    assert.deepEqual((await prefs.json()).quietHours, { start: '22:00', end: '07:00', timeZone: 'Europe/Berlin' });
    assert.equal((await call('PUT', '/preferences', { quietHours: { start: '25:00', end: '07:00' } })).status, 400);
    const night = { start: '22:00', end: '07:00' };
    for (const timeZone of ['-07:00', 'Etc/GMT+8', 'EST', 'MST', 'HST', 'Mars/Olympus', '', 5, null]) {
      assert.equal((await call('PUT', '/preferences', { quietHours: { ...night, timeZone } })).status, 400, `${JSON.stringify(timeZone)} is not a time zone name: an offset, even under a name, is wrong for part of the year`);
    }
    // PUT replaces every preference, so a body it can't read in full must change nothing: a 400 that names the field.
    const refused = {
      '"email" and no JSON header': [{ email: 'ada@example.com' }, 'body', 'application/x-www-form-urlencoded'],
      'a list': [[], 'body'],
      'a misspelled field': [{ quiet_hours: night }, 'quiet_hours'],
      'an email that is an object': [{ email: { a: 1 } }, 'email'],
      'a phone that is a number': [{ phone: 15555550100 }, 'phone'],
      'a token with a NUL': [{ pushToken: 'a\0b' }, 'pushToken'],
      'channels that are no list': [{ channels: 'email' }, 'channels'],
      'quiet hours that are a string': [{ quietHours: '22:00' }, 'quietHours'],
      'quiet hours with a misspelled zone': [{ quietHours: { ...night, timezone: 'Asia/Kolkata' } }, 'quietHours'],
      'a start that is a list': [{ quietHours: { start: ['22:00'], end: '07:00' } }, 'quietHours'],
    };
    for (const [what, [body, field, type]] of Object.entries(refused)) {
      const answer = await call('PUT', '/preferences', body, ADA.id, type);
      const { error } = await answer.json();
      assert.deepEqual([answer.status, error.split(':')[0]], [400, field], `${what}: ${error}`);
    }
    assert.equal((await store.preferencesOf(ADA.id)).phone, '+15555550100', 'and her preferences are as they were');
    const midnight = await call('PUT', '/preferences', { phone: '+15555550100', email: null, quietHours: { start: '00:00', end: '06:00', timeZone: 'UTC' } });
    assert.equal(midnight.status, 200, 'null means none');
    assert.deepEqual((await store.preferencesOf(ADA.id)).quiet, { start: 0, end: 360, timeZone: 'UTC' }, 'quiet hours that start at midnight, minute 0, are stored as such');
    // Text Postgres can't store, and a status no delivery has, on every other route.
    for (const [method, path, body] of [['PUT', '/watches/a%00b', { channels: ['sms'] }], ['DELETE', '/watches/a%00b'], ['PUT', `/watches/${encodeURIComponent('\u0130'.repeat(16))}`, { channels: ['sms'] }], ['GET', '/deliveries?status=%00'], ['GET', '/deliveries?status=dead&status=sent'], ['GET', '/deliveries?status=gone']]) {
      assert.equal((await call(method, path, body)).status, 400, `${method} ${path}: a 400, not a 500 or an empty answer`);
    }
    const cut = await fetch(`${base}/preferences`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-user-id': ADA.id }, body: '{' });
    assert.deepEqual([cut.status, cut.headers.get('content-type').split(';')[0]], [400, 'application/json'], 'JSON that breaks off: an error as JSON, not a page');
    assert.equal((await call('GET', '/watches', undefined, 'ada')).status, 401, 'a user id that is no uuid');
    assert.deepEqual((await (await call('GET', '/watches')).json()).watches, [{ tag: 'urgent', channels: ['sms'] }]);
    const e = event();
    await dispatcher.handleEvent(e); // 12:00 UTC is 14:00 in Berlin: not quiet
    providers.sms.next('reject');
    await dispatcher.runOnce();
    const dead = (await (await call('GET', '/dead-letters')).json()).deliveries;
    assert.deepEqual(dead.map((d) => [d.eventId, d.channel, d.status]), [[e.id, 'sms', 'dead']]);
    assert.equal((await (await call('GET', '/deliveries?status=dead')).json()).deliveries.length, 1);
    assert.equal((await (await call('GET', '/deliveries?status=sent')).json()).deliveries.length, 0);
    assert.equal((await call('GET', '/dead-letters', undefined, BOB.id).then((r) => r.json())).deliveries.length, 0, 'Bob sees only his own');
    assert.equal((await call('POST', `/dead-letters/${e.id}/sms/redrive`, undefined, BOB.id)).status, 404, 'nor can he redrive Ada\'s');
    assert.equal((await call('POST', `/dead-letters/${e.id}/sms/redrive`)).status, 202);
    assert.deepEqual(await dispatcher.runOnce(), { sent: 1, retry: 0, dead: 0 });
    const huge = await call('POST', '/dead-letters/99999999999999999999/sms/redrive');
    assert.deepEqual([huge.status, await huge.json()], [404, { error: 'no such dead letter' }], 'an id too big for a bigint: a JSON 404, not a stack trace');
    assert.equal((await call('DELETE', '/watches/URGENT')).status, 204);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
