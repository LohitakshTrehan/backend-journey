// A daily budget per user for model calls (Chapter 41). Each call reserves the most it can cost
// before it starts, and settles to what it really cost when it ends, so a user's concurrent requests
// can never spend past the budget together.

export const DEFAULT_DAILY_MICROS = 50_000; // $0.05 a user a day

export class BudgetError extends Error {
  constructor(message, retryAfterSeconds) {
    super(message);
    this.name = 'BudgetError';
    this.code = 'budget_exceeded';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// For tests: called inside reserve, after it has read what the user spent today and before it decides.
export const testHooks = { afterSum: async () => {} };

// Midnight UTC at the start of now's day: budgets reset then, the same moment for every user.
export function dayStart(now) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

// Whole seconds from now until the next midnight UTC, at least 1.
export function secondsUntilReset(now) {
  return Math.max(1, Math.ceil((dayStart(now).getTime() + 86_400_000 - now.getTime()) / 1000));
}

// What a user has spent today, in one query: settled calls at their cost, calls still running at what
// they reserved.
const SPENT_TODAY = `
  SELECT coalesce(sum(CASE WHEN status = 'reserved' THEN reserved_micros ELSE cost_micros END), 0)::bigint AS spent,
         count(*)::int AS calls
  FROM ai_usage WHERE user_id = $1 AND started_at >= $2`;

// Settles a user's abandoned reservations: a process that crashed, or was stopped, mid-answer never
// settled its calls. After 15 minutes, far longer than an answer takes, each is failed, and charged all
// it had reserved, since nobody can say what it used. If such a call does still end, its settle does
// nothing: the row isn't 'reserved' any more. $1 is the user's id, $2 is now.
const SETTLE_ABANDONED = `
  UPDATE ai_usage SET status = 'failed', cost_micros = reserved_micros, estimated = true, error = 'never settled', finished_at = $2
  WHERE user_id = $1 AND status = 'reserved' AND started_at < $2::timestamptz - interval '15 minutes'`;

// Reserves estimateMicros of the user's budget for one call, and returns the ai_usage row's id (a
// string). In one transaction: create the user's ai_budgets row with dailyMicros if there is none,
// lock it with FOR UPDATE, so the user's other reservations wait for this one; settle the user's
// abandoned reservations (SETTLE_ABANDONED, with [userId, now]); read what the user has spent since
// midnight UTC (SPENT_TODAY), then call testHooks.afterSum(); if that plus estimateMicros is more than
// the row's daily_micros, roll back and throw a BudgetError whose retryAfterSeconds is
// secondsUntilReset(now); otherwise insert a 'reserved' row with reserved_micros = estimateMicros and
// started_at = now, and commit. On any other error, roll back and give the client back with the error.
//
// TODO (Step 3).
export async function reserve(pool, { userId, noteId = null, model, estimateMicros, dailyMicros = DEFAULT_DAILY_MICROS, now = new Date() }) {
  const client = await pool.connect();
  let failed;
  let refused = null;
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO ai_budgets (user_id, daily_micros) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING', [userId, dailyMicros]);
    const { rows: [budget] } = await client.query('SELECT daily_micros FROM ai_budgets WHERE user_id = $1 FOR UPDATE', [userId]);
    await client.query(SETTLE_ABANDONED, [userId, now]);
    const { rows: [{ spent }] } = await client.query(SPENT_TODAY, [userId, dayStart(now)]);
    await testHooks.afterSum();
    if (Number(spent) + estimateMicros > Number(budget.daily_micros)) {
      await client.query('ROLLBACK');
      refused = new BudgetError(`today's AI budget is spent: ${spent} of ${budget.daily_micros} micro-dollars, and this call could cost ${estimateMicros}`, secondsUntilReset(now));
    } else {
      const { rows: [row] } = await client.query(
        "INSERT INTO ai_usage (user_id, note_id, model, status, reserved_micros, started_at) VALUES ($1, $2, $3, 'reserved', $4, $5) RETURNING id",
        [userId, noteId, model, estimateMicros, now]);
      await client.query('COMMIT');
      return String(row.id);
    }
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {}); // a failed ROLLBACK mustn't hide err
    throw err;
  } finally {
    client.release(failed); // with the error, the pool closes the connection instead of lending it out again
  }
  throw refused;
}

// Settles a reservation: its status ('done', 'cancelled' or 'failed'), the tokens used, the cost, whether
// the usage was estimated, any error, and finished_at = now. Only a row still 'reserved' changes, so a
// second settle does nothing. Take any NUL character ('\0') out of error first: Postgres text can't
// hold one, and would refuse the whole update. Returns whether it changed the row.
//
// TODO (Step 3).
export async function settle(pool, id, { status, usage = {}, costMicros = 0, estimated = false, error = null, now = new Date() }) {
  const { rowCount } = await pool.query(
    `UPDATE ai_usage SET status = $2, input_tokens = $3, output_tokens = $4, thinking_tokens = $5, cost_micros = $6,
            estimated = $7, error = $8, finished_at = $9
     WHERE id = $1 AND status = 'reserved'`,
    [id, status, usage.inputTokens ?? 0, usage.outputTokens ?? 0, usage.thinkingTokens ?? 0, costMicros, estimated, error?.replaceAll('\0', '') ?? null, now]);
  return rowCount === 1;
}

// Today's spending for GET /ai/usage: { spentMicros, dailyMicros, calls, resetsInSeconds }.
export async function usageToday(pool, userId, { now = new Date(), dailyMicros = DEFAULT_DAILY_MICROS } = {}) {
  const { rows: [budget] } = await pool.query('SELECT daily_micros FROM ai_budgets WHERE user_id = $1', [userId]);
  const { rows: [{ spent, calls }] } = await pool.query(SPENT_TODAY, [userId, dayStart(now)]);
  return { spentMicros: Number(spent), dailyMicros: Number(budget?.daily_micros ?? dailyMicros), calls, resetsInSeconds: secondsUntilReset(now) };
}
