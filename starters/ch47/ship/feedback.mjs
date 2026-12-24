// Every answer logged, and users' thumbs turned into labels (Chapter 47): the same labels Chapter 44's
// calibrate.mjs reads, so real traffic checks the judge, not only the eval set.
import { answerHash } from '../evals/label.mjs';
import { storableJson } from '../agent/tools.mjs';
import { REFUSAL } from './grounding.mjs';

// Text as Postgres can store it: with no NUL character, which a model or a user can write.
export const storableText = (text) => text?.replaceAll('\0', '\uFFFD') ?? null;

export async function logAnswer(pool, { userId, question, answer = null, outcome, sources = [], model = null, grounded = null }) {
  const { rows: [row] } = await pool.query(
    'INSERT INTO ai_answers (user_id, question, answer, outcome, sources, model, grounded) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
    [userId, storableText(question), storableText(answer), outcome, storableJson(sources), model, grounded]);
  return row.id;
}

// Records a user's rating of one of their own answers; a second rating replaces the first. Resolves
// to false when the answer isn't theirs (or doesn't exist).
export async function recordFeedback(pool, { answerId, userId, rating, reason = null, comment = null }) {
  const { rowCount } = await pool.query(
    `INSERT INTO ai_feedback (answer_id, user_id, rating, reason, comment)
     SELECT id, user_id, $3, $4, $5 FROM ai_answers WHERE id = $1 AND user_id = $2
     ON CONFLICT (answer_id, user_id) DO UPDATE SET rating = excluded.rating, reason = excluded.reason, comment = excluded.comment, created_at = now()`,
    [answerId, userId, rating, reason, storableText(comment)]);
  return rowCount === 1;
}

// What a rating can say about Chapter 44's criteria. A thumbs up says the answer helped: relevant. A
// thumbs down says why only with a reason: 'wrong' (it says something the sources don't: not
// faithful), 'off_topic' (not relevant) or 'refused' (it said it couldn't answer). A thumbs down with
// no reason says nothing a criterion can use: null.
export function labelOf({ rating, reason }) {
  if (rating === 'up') return { relevance: 'yes' };
  if (reason === 'wrong') return { faithfulness: 'no' };
  if (reason === 'off_topic') return { relevance: 'no' };
  if (reason === 'refused') return { refused: 'yes' };
  return null;
}

// The rated answers as Chapter 44's run records (id, question, sources, answer) with their labels
// (id, answerHash and the criteria labelOf gives), each for the text the user saw and rated: the
// answer, or for one hidden as unsupported, the refusal shown instead. A thumbs down on "no answer"
// (no evidence, or no model) with the reason 'refused' is a question the app should have answered: it
// goes in misses, as { id, question, outcome }, to add to Chapter 44's eval set. Only ratings given
// since `since` count; a changed rating counts from when it changed. These are users' own questions and
// notes: judge them with a local model, or with a hosted one only after redaction and with consent.
export async function exportFeedback(pool, { since = new Date(0) } = {}) {
  const { rows } = await pool.query(
    `SELECT a.id, a.question, a.answer, a.outcome, a.sources, f.rating, f.reason FROM ai_feedback f JOIN ai_answers a ON a.id = f.answer_id
     WHERE f.created_at >= $1 ORDER BY f.created_at, a.id`, [since]);
  const records = [];
  const labels = [];
  const misses = [];
  for (const r of rows) {
    if (r.outcome === 'no_evidence' || r.outcome === 'search_only') {
      if (r.rating === 'down' && r.reason === 'refused') misses.push({ id: r.id, question: r.question, outcome: r.outcome });
      continue;
    }
    const shown = r.outcome === 'refused' ? REFUSAL : r.answer;
    const label = labelOf(r);
    if (!label || shown === null) continue;
    records.push({ id: r.id, question: r.question, answerable: true, sources: r.sources, answer: shown, noEvidence: false, verdict: null });
    labels.push({ id: r.id, answerHash: answerHash(shown), ...label });
  }
  return { records, labels, misses };
}

// The labels to add to a file that holds `have`: those that differ from the last one there for the same
// answer, or have none. A user who changes a thumbs up to "wrong" adds a label, and the last one counts.
export function newLabels(have, labels) {
  const same = (l) => JSON.stringify(Object.entries(l).sort(([a], [b]) => (a < b ? -1 : 1)));
  const last = new Map(have.map((l) => [`${l.id}:${l.answerHash}`, same(l)]));
  return labels.filter((l) => last.get(`${l.id}:${l.answerHash}`) !== same(l));
}

// Deletes what the feature keeps of users' questions and answers after `days` (their ratings with
// them), and on-device answers that never came back after `pendingMinutes`: a pending row holds the
// text of the notes it sent to the browser. Run it daily. Resolves to { expired, abandoned }.
export async function expireAnswers(pool, { days = 90, pendingMinutes = 60, now = new Date() } = {}) {
  const old = await pool.query('DELETE FROM ai_answers WHERE created_at < $1', [new Date(now.getTime() - days * 86_400_000)]);
  const pending = await pool.query("DELETE FROM ai_answers WHERE outcome = 'pending' AND created_at < $1", [new Date(now.getTime() - pendingMinutes * 60_000)]);
  return { expired: old.rowCount, abandoned: pending.rowCount };
}
