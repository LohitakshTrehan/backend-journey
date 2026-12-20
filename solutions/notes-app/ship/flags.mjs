// Feature flags (Chapter 47): who sees a feature, rolled out by percentage, with a kill switch that
// turns it off for everyone in seconds, without a deploy.
import { createHash } from 'node:crypto';

// A user's place in a flag's rollout, from 0 up to 100 (never 100): the first 4 bytes of the SHA-256
// of "<flag>:<userId>", read as an unsigned number, divided by 2^32, times 100. The same user always
// gets the same place in a flag, so raising the percentage only adds users, and each flag gets its own
// order, so the first 10% of one feature aren't the first 10% of every feature.
export function bucketOf(flag, userId) {
  return (createHash('sha256').update(`${flag}:${userId}`).digest().readUInt32BE(0) / 2 ** 32) * 100;
}

// Whether a flag is on for a user. flag is a row of feature_flags ({ name, enabled, percent, allow }),
// or undefined for a flag that doesn't exist: off. enabled false is the kill switch: off for everyone,
// even users in allow. Otherwise on for a user in allow (a list of user ids), and for one whose
// bucketOf(name, userId) is below percent: 0 is nobody, 100 everyone.
//
// TODO (Step 6).
export function decide(flag, userId) {
  if (!flag || !flag.enabled) return false;
  if ((flag.allow ?? []).includes(userId)) return true;
  return bucketOf(flag.name, userId) < Number(flag.percent);
}

// Flags from Postgres, cached for ttlMs, so a check costs no query; a kill switch takes effect within
// ttlMs. isOn(name, userId) resolves to decide(...). A failed refresh keeps the last flags it had,
// and with none, every flag is off: when in doubt, the new feature stays hidden.
export function createFlags({ pool, ttlMs = 5_000, now = Date.now, log = () => {} }) {
  let flags = null;
  let fetchedAt = -Infinity;
  let loading = null;
  async function refresh() {
    try {
      const { rows } = await pool.query('SELECT name, enabled, percent, allow FROM feature_flags');
      flags = new Map(rows.map((r) => [r.name, { name: r.name, enabled: r.enabled, percent: Number(r.percent), allow: r.allow }]));
    } catch (err) {
      log(`feature flags: refresh failed, keeping the last ones: ${err.message}`);
    }
    fetchedAt = now();
  }
  return {
    async isOn(name, userId) {
      if (now() - fetchedAt >= ttlMs) {
        loading ??= refresh().finally(() => (loading = null));
        await loading;
      }
      return decide(flags?.get(name), userId);
    },
  };
}

// Creates or changes a flag. Only the fields given change.
export async function setFlag(pool, name, { enabled, percent, allow } = {}) {
  await pool.query(
    `INSERT INTO feature_flags (name, enabled, percent, allow) VALUES ($1, coalesce($2, true), coalesce($3, 0), coalesce($4::uuid[], '{}'))
     ON CONFLICT (name) DO UPDATE SET enabled = coalesce($2, feature_flags.enabled), percent = coalesce($3, feature_flags.percent),
       allow = coalesce($4::uuid[], feature_flags.allow), updated_at = now()`,
    [name, enabled ?? null, percent ?? null, allow ?? null]);
}
