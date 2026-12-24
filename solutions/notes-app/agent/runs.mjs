// Agent runs in Postgres (Chapter 46): a run's state survives between requests, so the user can
// approve a change minutes later, through any server, and every step is kept as its trace.
import { TOOLS, storableJson } from './tools.mjs';
import { needsApproval } from './loop.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// How long a run may stay 'running' with changes pending before an approval may take it again: longer
// than any run takes (8 model calls of at most a minute each), so only a run whose server died holds it.
export const STALE_MS = 15 * 60_000;

const toRun = (r) => ({ id: r.id, userId: r.user_id, task: r.task, status: r.status, stopReason: r.stop_reason, messages: r.messages, pending: r.pending, seen: r.seen, steps: r.steps, answer: r.answer, createdAt: r.created_at.toISOString() });

export async function createRun(pool, { userId, task }) {
  const { rows: [row] } = await pool.query(
    "INSERT INTO agent_runs (user_id, task, status, messages) VALUES ($1, $2, 'running', $3) RETURNING *",
    [userId, task, storableJson([{ role: 'user', content: task }])]);
  return toRun(row);
}

// Saves what advance and resume change: status, stop reason, messages, pending calls, steps, answer,
// and seen, the version of each note the agent last saw (createToolbox's).
export async function saveRun(pool, run) {
  await pool.query(
    'UPDATE agent_runs SET status = $2, stop_reason = $3, messages = $4, pending = $5, steps = $6, answer = $7, seen = $8, updated_at = now() WHERE id = $1',
    [run.id, run.status, run.stopReason ?? null, storableJson(run.messages), run.pending ? storableJson(run.pending) : null, run.steps, run.answer?.replaceAll('\0', '\uFFFD') ?? null, JSON.stringify(run.seen ?? {})]);
}

// A run, if it's the user's; null for no such run, or someone else's.
export async function loadRun(pool, { runId, userId }) {
  if (!UUID.test(runId)) return null;
  const { rows: [row] } = await pool.query('SELECT * FROM agent_runs WHERE id = $1 AND user_id = $2', [runId, userId]);
  return row ? toRun(row) : null;
}

// Takes a waiting run for one request to resume, in one statement: a run of this user's becomes
// 'running', and is returned, if it is 'waiting' and its steps are the steps the user saw when they
// decided (so a stale tab or a second click can't approve the next batch of changes unseen). A run
// whose server died while it carried out an approval is still 'running', with its changes pending:
// once it has been so for staleMs, it can be taken again in the same way, and the approval run again
// (create_note's key and update_note's check make that safe). Anything else (an id that isn't a UUID,
// no such run, someone else's, other steps, or a run another request holds) returns null. Two
// approvals sent at once can't both get the run: the second UPDATE finds it no longer waiting.
//
// TODO (Step 4).
export async function claimWaiting(pool, { runId, userId, steps, staleMs = STALE_MS }) {
  if (!UUID.test(runId) || !Number.isInteger(steps)) return null;
  const { rows: [row] } = await pool.query(
    `UPDATE agent_runs SET status = 'running', updated_at = now()
      WHERE id = $1 AND user_id = $2 AND steps = $3
        AND (status = 'waiting' OR (status = 'running' AND pending IS NOT NULL AND updated_at < now() - make_interval(secs => $4 / 1000.0)))
      RETURNING *`,
    [runId, userId, steps, staleMs]);
  return row ? toRun(row) : null;
}

// Adds one step to a run's trace, numbered after the last.
export async function addStep(pool, runId, { kind, name = null, input = null, output = null, usage = {}, costMicros = 0, ms = 0 }) {
  await pool.query(
    `INSERT INTO agent_steps (run_id, n, kind, name, input, output, input_tokens, output_tokens, cost_micros, ms)
     VALUES ($1, (SELECT coalesce(max(n), 0) + 1 FROM agent_steps WHERE run_id = $1), $2, $3, $4, $5, $6, $7, $8, $9)`,
    [runId, kind, name?.replaceAll('\0', '\uFFFD') ?? null, storableJson(input), storableJson(output), usage.inputTokens ?? 0, usage.outputTokens ?? 0, costMicros, ms]);
}

export async function listSteps(pool, runId) {
  const { rows } = await pool.query('SELECT n, kind, name, input, output, input_tokens, output_tokens, cost_micros, ms FROM agent_steps WHERE run_id = $1 ORDER BY n', [runId]);
  return rows.map((r) => ({ n: r.n, kind: r.kind, name: r.name, input: r.input, output: r.output, inputTokens: r.input_tokens, outputTokens: r.output_tokens, costMicros: Number(r.cost_micros), ms: r.ms }));
}

// What the API shows of a run: of a waiting reply's calls, only those that need the user's approval
// (the rest run when the user decides, whatever they decide).
export function view(run, steps = undefined, tools = TOOLS) {
  return {
    id: run.id, task: run.task, status: run.status, stopReason: run.stopReason ?? null, answer: run.answer ?? null, steps: run.steps,
    pending: (run.pending ?? []).filter((c) => needsApproval(c, tools)).map((c) => ({ id: c.id, name: c.name, arguments: c.arguments })),
    ...(steps && { trace: steps }),
  };
}
