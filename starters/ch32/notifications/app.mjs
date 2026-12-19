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
const validChannels = (channels) => Array.isArray(channels) && channels.every((c) => CHANNELS.includes(c));
// A tag as the notes app stores it, trimmed and lowercased, or null if it isn't 1 to 30 characters:
// its events carry tags that way, so a watch stored as 'Urgent' would never match one.
const toTag = (tag) => {
  const trimmed = tag.trim();
  return trimmed.length >= 1 && trimmed.length <= 30 ? trimmed.toLowerCase() : null;
};
// A time zone name such as Asia/Kolkata. Intl also accepts offsets such as -07:00, and Etc/GMT+8 is
// an offset under a name: both are refused, because an offset is wrong for part of the year.
const validZone = (zone) => {
  if (typeof zone !== 'string' || /^[+-]/.test(zone) || /^Etc\/GMT[+-]/i.test(zone)) return false;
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
    if (!tag) return res.status(400).json({ error: 'tag: 1 to 30 characters, as the notes app allows' });
    const { channels } = req.body ?? {};
    if (!validChannels(channels) || channels.length === 0) return res.status(400).json({ error: `channels: one or more of ${CHANNELS.join(', ')}` });
    await store.setWatch(req.userId, tag, [...new Set(channels)]);
    res.json({ tag, channels: [...new Set(channels)] });
  }));
  app.delete('/watches/:tag', wrap(async (req, res) => {
    const tag = toTag(req.params.tag);
    res.status(tag && (await store.removeWatch(req.userId, tag)) ? 204 : 404).end();
  }));
  app.get('/watches', wrap(async (req, res) => res.json({ watches: await store.watchesOf(req.userId) })));

  // { "email", "phone", "pushToken", "channels", "quietHours": { "start": "22:00", "end": "07:00", "timeZone": "Asia/Kolkata" } }
  app.put('/preferences', wrap(async (req, res) => {
    const { email = null, phone = null, pushToken = null, channels = CHANNELS, quietHours = null } = req.body ?? {};
    if (!validChannels(channels)) return res.status(400).json({ error: `channels: any of ${CHANNELS.join(', ')}` });
    let quiet = null;
    if (quietHours) {
      const { start, end, timeZone = 'UTC' } = quietHours;
      if (!HHMM.test(start ?? '') || !HHMM.test(end ?? '') || !validZone(timeZone)) {
        return res.status(400).json({ error: 'quietHours: { start: "HH:MM", end: "HH:MM", timeZone: a time zone name, such as Asia/Kolkata, not an offset }' });
      }
      quiet = { start: minutes(start), end: minutes(end), timeZone };
    }
    await store.setPreferences(req.userId, { email, phone, pushToken, channels, quiet });
    res.json({ email, phone, pushToken, channels, quietHours: quiet && { start: hhmm(quiet.start), end: hhmm(quiet.end), timeZone: quiet.timeZone } });
  }));

  app.get('/deliveries', wrap(async (req, res) => res.json({ deliveries: await store.deliveriesOf(req.userId, { status: req.query.status }) })));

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
