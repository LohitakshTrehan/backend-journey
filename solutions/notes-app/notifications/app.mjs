// The notifications service's HTTP API (Chapter 32): watches, preferences and the dead-letter queue.
// It trusts the X-User-Id header, as the history service does: a gateway that has signed the user
// in sets it, and the service isn't reachable from outside.
import express from 'express';
import { CHANNELS } from './dispatcher.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutes = (hhmm) => {
  const [, h, m] = HHMM.exec(hhmm);
  return Number(h) * 60 + Number(m);
};
const hhmm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
// Text Postgres can store: a NUL, the character \0, would fail as an internal error.
const isText = (value) => typeof value === 'string' && !value.includes('\0');
const isTime = (value) => typeof value === 'string' && HHMM.test(value);
const STATUSES = ['pending', 'sent', 'dead', 'cancelled'];
const PREFERENCES = ['email', 'phone', 'pushToken', 'channels', 'quietHours'];
const QUIET_HOURS = ['start', 'end', 'timeZone'];
const validChannels = (channels) => Array.isArray(channels) && channels.every((c) => CHANNELS.includes(c));
// A tag as the notes app stores it, trimmed and lowercased, or null if that isn't 1 to 30 characters:
// its events carry tags that way, so a watch stored as 'Urgent' would never match one.
const toTag = (tag) => {
  const stored = tag.trim().toLowerCase();
  return isText(stored) && stored.length >= 1 && stored.length <= 30 ? stored : null;
};
const badTag = { error: 'tag: 1 to 30 characters, as the notes app allows' };
// A time zone name: an area and a place, such as Asia/Kolkata, or UTC. Intl also accepts offsets such as
// -07:00, and offsets under a name, such as EST (New York only in winter) and Etc/GMT+8. All are
// refused, because an offset is wrong for part of the year in every place that changes its clocks.
const validZone = (zone) => {
  if (typeof zone !== 'string') return false;
  if (zone !== 'UTC' && (!zone.includes('/') || /^Etc\/GMT/i.test(zone))) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

export function createNotificationsApp({ dispatcher, now = () => new Date() }) {
  const { store } = dispatcher;
  const app = express();
  app.use(express.json());
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.use((req, res, next) => {
    const userId = req.get('x-user-id');
    if (!userId || !UUID.test(userId)) return res.status(401).json({ error: 'missing or invalid X-User-Id' });
    req.userId = userId;
    next();
  });
  const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

  // { "channels": ["email", "push"] }: tell me on these channels when a note with this tag changes.
  app.put('/watches/:tag', wrap(async (req, res) => {
    const tag = toTag(req.params.tag);
    if (!tag) return res.status(400).json(badTag);
    const { channels } = req.body ?? {};
    if (!validChannels(channels) || channels.length === 0) return res.status(400).json({ error: `channels: one or more of ${CHANNELS.join(', ')}` });
    await store.setWatch(req.userId, tag, [...new Set(channels)]);
    res.json({ tag, channels: [...new Set(channels)] });
  }));
  app.delete('/watches/:tag', wrap(async (req, res) => {
    const tag = toTag(req.params.tag);
    if (!tag) return res.status(400).json(badTag);
    res.status((await store.removeWatch(req.userId, tag)) ? 204 : 404).end();
  }));
  app.get('/watches', wrap(async (req, res) => res.json({ watches: await store.watchesOf(req.userId) })));

  // { "email", "phone", "pushToken", "channels", "quietHours": { "start": "22:00", "end": "07:00", "timeZone": "Asia/Kolkata" } }
  // This replaces all of them: a field that's missing or null means none. So a body it doesn't
  // understand in full is refused: a request without the JSON header would erase every address, and a
  // misspelled field would lose its value, both with a 200.
  app.put('/preferences', wrap(async (req, res) => {
    if (!isObject(req.body)) return res.status(400).json({ error: 'body: a JSON object, sent with the header content-type: application/json' });
    const unknown = Object.keys(req.body).find((field) => !PREFERENCES.includes(field));
    if (unknown !== undefined) return res.status(400).json({ error: `${unknown}: not a preference; send any of ${PREFERENCES.join(', ')}` });
    const { email = null, phone = null, pushToken = null, channels = CHANNELS, quietHours = null } = req.body;
    for (const [field, value] of Object.entries({ email, phone, pushToken })) {
      if (value !== null && !isText(value)) return res.status(400).json({ error: `${field}: a string with no NUL character, or null for none` });
    }
    if (!validChannels(channels)) return res.status(400).json({ error: `channels: any of ${CHANNELS.join(', ')}` });
    let quiet = null;
    if (quietHours !== null) {
      const { start, end, timeZone = 'UTC' } = quietHours;
      const known = isObject(quietHours) && Object.keys(quietHours).every((field) => QUIET_HOURS.includes(field));
      if (!known || !isTime(start) || !isTime(end) || !validZone(timeZone)) {
        return res.status(400).json({ error: 'quietHours: { start: "HH:MM", end: "HH:MM", timeZone: a time zone name, such as Asia/Kolkata, not an offset }' });
      }
      quiet = { start: minutes(start), end: minutes(end), timeZone };
    }
    await store.setPreferences(req.userId, { email, phone, pushToken, channels, quiet });
    res.json({ email, phone, pushToken, channels, quietHours: quiet && { start: hhmm(quiet.start), end: hhmm(quiet.end), timeZone: quiet.timeZone } });
  }));

  // ?status=pending, sent, dead or cancelled; without it, all of them.
  app.get('/deliveries', wrap(async (req, res) => {
    const { status } = req.query;
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ error: `status: one of ${STATUSES.join(', ')}` });
    res.json({ deliveries: await store.deliveriesOf(req.userId, { status }) });
  }));

  // The dead-letter queue: deliveries that ran out of attempts or were refused for good.
  app.get('/dead-letters', wrap(async (req, res) => res.json({ deliveries: await store.deliveriesOf(req.userId, { status: 'dead' }) })));
  // Sends a dead letter again, to the address in the preferences now: 202, or 409 with the reason
  // when the channel is now off or has no address, or 404.
  app.post('/dead-letters/:eventId/:channel/redrive', wrap(async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.eventId)) return res.status(404).json({ error: 'no such dead letter' });
    const result = await store.redrive(req.userId, req.params.eventId, req.params.channel, now());
    if (result.redriven) return res.status(202).json({ redriven: true });
    res.status(result.reason === 'no such dead letter' ? 404 : 409).json({ error: result.reason });
  }));

  // Any other failure: a JSON error, without the stack.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(err.status ?? 500).json({ error: err.status ? err.message : 'internal error' });
  });
  return app;
}
