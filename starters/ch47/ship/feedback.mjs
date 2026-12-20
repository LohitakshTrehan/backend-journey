// Every answer logged, and users' thumbs turned into labels (Chapter 47): the same labels Chapter 44's
// calibrate.mjs reads, so real traffic checks the judge, not only the eval set.
import { answerHash } from '../evals/label.mjs';

export async function logAnswer(pool, { userId, question, answer = null, outcome, sources = [], model = null, grounded = null }) {
  const { rows: [row] } = await pool.query(
    'INSERT INTO ai_answers (user_id, question, answer, outcome, sources, model, grounded) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
    [userId, question, answer, outcome, JSON.stringify(sources), model, grounded]);
  return row.id;
}

// Records a user's rating of one of their own answers; a second rating replaces the first. Resolves
// to false when the answer isn't theirs (or doesn't exist).
export async function recordFeedback(pool, { answerId, userId, rating, reason = null, comment = null }) {
  const { rowCount } = await pool.query(
    `INSERT INTO ai_feedback (answer_id, user_id, rating, reason, comment)
     SELECT id, user_id, $3, $4, $5 FROM ai_answers WHERE id = $1 AND user_id = $2
     ON CONFLICT (answer_id, user_id) DO UPDATE SET rating = excluded.rating, reason = excluded.reason, comment = excluded.comment, created_at = now()`,
    [answerId, userId, rating, reason, comment]);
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

// The rated answers as Chapter 44's run records (id, question, sources with their text, answer), and
// their labels (id, answerHash and the criteria labelOf gives). Only answers that were shown, with
// a rating that says something. These are users' own questions and notes: judge them with a local
// model, or with a hosted one only after redaction and with their consent.
export async function exportFeedback(pool, { since = new Date(0) } = {}) {
  const { rows } = await pool.query(
    `SELECT a.id, a.question, a.answer, a.sources, f.rating, f.reason FROM ai_feedback f JOIN ai_answers a ON a.id = f.answer_id
     WHERE a.answer IS NOT NULL AND f.created_at >= $1 ORDER BY f.created_at`, [since]);
  const records = [];
  const labels = [];
  for (const r of rows) {
    const label = labelOf(r);
    if (!label) continue;
    records.push({ id: r.id, question: r.question, answerable: true, sources: r.sources, answer: r.answer, noEvidence: false, verdict: null });
    labels.push({ id: r.id, answerHash: answerHash(r.answer), ...label });
  }
  return { records, labels };
}
