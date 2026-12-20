// "Ask your notes", shipped (Chapter 47): Chapter 43's pipeline with the guardrails around it.
//
//   POST /ai/answer                 { "question": "..." }  ->  text/event-stream: token events, then
//                                    sources, grounding and done; or JSON when there's no answer to stream
//   POST /ai/answers/:id/feedback   { "rating": "up" | "down", "reason"?, "comment"? }  ->  204
//   POST /ai/notes/:id/suggest                              ->  { suggestion: { title, tags, dates } }
//   POST /ai/sources                { "question": "..." }  ->  { answerId, prompt, sources }, for a browser
//                                    that answers on the device (Gemini Nano in Chrome)
//   POST /ai/answers/:id/device     { "answer": "..." }    ->  { grounded, unsupported, refusal, sources }
//
// Each feature is behind its flag: a user it's off for gets a 404, as if it didn't exist.
import express from 'express';
import { pause } from '../backoff.mjs';
import { withTimeout } from '../resilience.mjs';
import { reserve, settle, BudgetError, DEFAULT_DAILY_MICROS } from '../ai/budget.mjs';
import { costMicros, estimateTokens, promptTokens, worstCaseMicros } from '../ai/cost.mjs';
import { pipeEvents, writeEvent, failureResponse } from '../ai/ask.mjs';
import { selectEvidence, buildRagPrompt, checkCitations } from '../rag/answer.mjs';
import { formPrompt, validateNote, TAGS } from '../finetune/form.mjs';
import { createRestorer } from './redact.mjs';
import { fencePassages, safeLinks } from './fence.mjs';
import { checkGrounding } from './grounding.mjs';
import { generateStructured, StructuredError } from './structured.mjs';
import { logAnswer, recordFeedback } from './feedback.mjs';

export const REFUSAL = "I couldn't find an answer your notes support.";

// An opened stream (Chapter 41's openStream's result) whose text has the redacted values put back,
// so pipeEvents can stream it as it streams any other. A piece that is all held back yields nothing;
// what's held at the end comes out just before the done event.
export async function restoring(opened, entities) {
  if (entities.length === 0) return opened;
  const restorer = createRestorer(entities);
  const source = (async function* () {
    try {
      yield opened.first;
      for (;;) {
        const r = await opened.iterator.next();
        if (r.done) return;
        yield r.value;
      }
    } finally {
      await opened.iterator.return?.();
    }
  })();
  const mapped = (async function* () {
    for await (const event of source) {
      if (event.type === 'text') {
        const text = restorer.push(event.text);
        if (text) yield { type: 'text', text };
      } else {
        if (event.type === 'done') {
          const rest = restorer.flush();
          if (rest) yield { type: 'text', text: rest };
        }
        yield event;
      }
    }
  })();
  const first = await mapped.next();
  if (first.done) throw new Error('the stream ended without an event');
  return { iterator: mapped, first: first.value, abort: opened.abort };
}

const publicSource = (s, i, cited = []) => ({ n: i + 1, noteId: s.noteId, title: s.title, score: s.score, cited: cited.includes(i + 1) });

export function shipRouter({
  pool, store, retrieve, reranker, chain, flags, suggestModel = null, answerFlag = 'ask-notes', suggestFlag = 'suggest-fields',
  minScore = reranker?.minScore ?? 0.1, top = 5, maxSourceTokens = 2000, dailyMicros = DEFAULT_DAILY_MICROS, maxTokens = 500,
  firstTokenMs = 30_000, idleMs = 15_000, rerankMs = 30_000, allowedHosts = [], baseMs = 200, capMs = 2_000, random = Math.random, sleep = pause,
  now = () => new Date(), log = console.log,
}) {
  const router = express.Router();
  const hidden = (res) => res.status(404).json({ error: { code: 'not_found', message: 'No such note or route' } });
  const browserSignal = (res) => {
    const browser = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) browser.abort(new Error('the browser went away'));
    });
    return browser.signal;
  };

  // The question, checked, and the evidence for it: retrieved, re-ranked, screened, then chosen.
  // Resolves to null when it has already answered (a bad question, a failed re-rank, a browser gone).
  async function evidence(req, res, signal) {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 1 || question.length > 500) {
      res.status(400).json({ error: { code: 'invalid_request', message: 'question must be 1 to 500 characters' } });
      return null;
    }
    const passages = await retrieve({ ownerId: req.user.id, q: question });
    let ranked = [];
    if (passages.length) {
      try {
        ranked = await withTimeout((s) => reranker.rank(question, passages, { signal: s }), rerankMs, { signal });
      } catch (err) {
        if (signal.aborted) return null;
        const failure = failureResponse(err);
        if (failure.retryAfter) res.set('Retry-After', String(failure.retryAfter));
        res.status(failure.status).json({ error: { code: failure.code, message: err.message } });
        return null;
      }
    }
    if (signal.aborted) return null;
    // Screen before choosing: a withheld passage frees its place for the next one.
    const { kept, withheld } = fencePassages(ranked);
    const shownWithheld = withheld.map((p) => ({ noteId: p.noteId, title: p.title, signs: p.signs }));
    return { question, sources: selectEvidence(kept, { minScore, top, maxTokens: maxSourceTokens }), shownWithheld };
  }

  router.post('/ai/answer', async (req, res) => {
    if (!(await flags.isOn(answerFlag, req.user.id))) return hidden(res);
    const signal = browserSignal(res);
    const found = await evidence(req, res, signal);
    if (!found) return;
    const { question, sources, shownWithheld } = found;
    if (sources.length === 0) {
      const answerId = await logAnswer(pool, { userId: req.user.id, question, outcome: 'no_evidence' });
      return res.json({ answerId, answer: null, reason: 'no_evidence', withheld: shownWithheld });
    }

    const prompt = buildRagPrompt(question, sources);
    const worst = Math.max(...chain.links.map((l) => worstCaseMicros(prompt, maxTokens, l.model.price)));
    let usageId;
    try {
      usageId = await reserve(pool, { userId: req.user.id, model: chain.links.map((l) => l.model.name).join(' > '), estimateMicros: worst, dailyMicros, now: now() });
    } catch (err) {
      if (!(err instanceof BudgetError)) throw err;
      return res.status(429).set('Retry-After', String(err.retryAfterSeconds)).json({ error: { code: 'budget_exceeded', message: err.message } });
    }

    let outcome = { status: 'failed', text: '', error: new Error('no outcome'), beforeFirstToken: true };
    let link = null;
    try {
      const chosen = await chain.open({ prompt, maxTokens, signal, firstTokenMs, baseMs, capMs, random, sleep }).catch((err) => {
        if (signal.aborted) return null;
        throw err;
      });
      if (!chosen) {
        outcome = { status: 'cancelled', text: '', beforeFirstToken: true };
        return;
      }
      if (!chosen.link) {
        // No model answered: show what search found, and say so.
        outcome = { status: 'failed', text: '', error: new Error('every model failed'), beforeFirstToken: true };
        const answerId = await logAnswer(pool, { userId: req.user.id, question, outcome: 'search_only', sources: sources.map((s, i) => publicSource(s, i)) });
        return res.json({ answerId, answer: null, reason: 'model_unavailable', tried: chosen.tried, sources: sources.map((s, i) => ({ ...publicSource(s, i), text: s.text })), withheld: shownWithheld });
      }
      link = chosen.link;
      const opened = await restoring(chosen.opened, chosen.entities);
      outcome = await pipeEvents({ res, opened, idleMs, signal });
      opened.iterator.return?.().catch(() => {});
      if (outcome.status === 'done') {
        const { text, removed } = safeLinks(outcome.text, { allowedHosts });
        const grounding = checkGrounding(text, sources);
        const { cited, invalid } = checkCitations(text, sources.length);
        const shown = sources.map((s, i) => publicSource(s, i, cited));
        const answerId = await logAnswer(pool, { userId: req.user.id, question, answer: text, outcome: grounding.grounded ? 'answered' : 'refused', sources: shown, model: link.model.name, grounded: grounding.grounded });
        writeEvent(res, 'sources', { sources: shown, withheld: shownWithheld, invalid });
        writeEvent(res, 'grounding', { grounded: grounding.grounded, unsupported: grounding.sentences.filter((s) => !s.ok).map((s) => s.text), refusal: grounding.grounded ? null : REFUSAL, removedLinks: removed });
        writeEvent(res, 'done', { answerId, model: link.model.name, fallback: chosen.tried, usage: outcome.usage, costMicros: costMicros(outcome.usage, link.model.price), finishReason: outcome.finishReason });
      } else {
        await logAnswer(pool, { userId: req.user.id, question, outcome: outcome.status === 'cancelled' ? 'cancelled' : 'failed', model: link.model.name });
        if (outcome.status === 'failed') writeEvent(res, 'error', { code: outcome.error?.code === 'stalled' ? 'model_stalled' : 'model_error', message: outcome.error?.message ?? 'failed' });
      }
      if (!signal.aborted) res.end();
    } finally {
      let usage = outcome.usage;
      let estimated = false;
      if (!usage) {
        usage = outcome.beforeFirstToken ? {} : { inputTokens: promptTokens(prompt), outputTokens: estimateTokens(outcome.text ?? '') };
        estimated = !outcome.beforeFirstToken;
      }
      const cost = outcome.beforeFirstToken || !link ? 0 : costMicros({ inputTokens: 0, outputTokens: 0, ...usage }, link.model.price);
      await settle(pool, usageId, { status: outcome.status, usage, costMicros: cost, estimated, error: outcome.error?.message ?? null, now: now() })
        .catch((err) => log(`settling AI usage ${usageId} failed: ${err.message}`));
    }
  });

  router.post('/ai/sources', async (req, res) => {
    if (!(await flags.isOn(answerFlag, req.user.id))) return hidden(res);
    const found = await evidence(req, res, browserSignal(res));
    if (!found) return;
    const { question, sources, shownWithheld } = found;
    if (sources.length === 0) {
      const answerId = await logAnswer(pool, { userId: req.user.id, question, outcome: 'no_evidence' });
      return res.json({ answerId, prompt: null, sources: [], withheld: shownWithheld });
    }
    const stored = sources.map((s, i) => ({ ...publicSource(s, i), text: s.text }));
    const answerId = await logAnswer(pool, { userId: req.user.id, question, outcome: 'pending', sources: stored });
    res.json({ answerId, prompt: buildRagPrompt(question, sources), sources: sources.map((s, i) => publicSource(s, i)), withheld: shownWithheld });
  });

  // An answer written on the device, checked here as a server answer is, against the sources the
  // server chose for it (not any the browser sends), and logged so it can be rated.
  router.post('/ai/answers/:id/device', async (req, res) => {
    const answer = req.body?.answer;
    if (typeof answer !== 'string' || answer.trim() === '' || answer.length > 4000) return res.status(400).json({ error: { code: 'invalid_request', message: 'answer must be 1 to 4,000 characters' } });
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return hidden(res);
    const { rows: [row] } = await pool.query("SELECT sources FROM ai_answers WHERE id = $1 AND user_id = $2 AND outcome = 'pending'", [req.params.id, req.user.id]);
    if (!row) return hidden(res);
    const { text, removed } = safeLinks(answer.trim(), { allowedHosts });
    const grounding = checkGrounding(text, row.sources);
    const { cited } = checkCitations(text, row.sources.length);
    const shown = row.sources.map((s, i) => publicSource(s, i, cited));
    const { rowCount } = await pool.query(
      "UPDATE ai_answers SET answer = $3, outcome = $4, grounded = $5, model = 'gemini-nano (device)', sources = $6 WHERE id = $1 AND user_id = $2 AND outcome = 'pending'",
      [req.params.id, req.user.id, text, grounding.grounded ? 'answered' : 'refused', grounding.grounded, JSON.stringify(shown)]);
    if (rowCount === 0) return res.status(409).json({ error: { code: 'already_answered', message: 'This answer was already checked' } });
    res.json({ grounded: grounding.grounded, unsupported: grounding.sentences.filter((s) => !s.ok).map((s) => s.text), refusal: grounding.grounded ? null : REFUSAL, removedLinks: removed, sources: shown });
  });

  router.post('/ai/answers/:id/feedback', async (req, res) => {
    const { rating, reason = null, comment = null } = req.body ?? {};
    if (!['up', 'down'].includes(rating)) return res.status(400).json({ error: { code: 'invalid_request', message: 'rating must be up or down' } });
    if (reason !== null && (rating !== 'down' || !['wrong', 'off_topic', 'refused'].includes(reason))) return res.status(400).json({ error: { code: 'invalid_request', message: 'reason, with a thumbs down only, must be wrong, off_topic or refused' } });
    if (comment !== null && (typeof comment !== 'string' || comment.length > 500)) return res.status(400).json({ error: { code: 'invalid_request', message: 'comment must be at most 500 characters' } });
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return hidden(res);
    const ok = await recordFeedback(pool, { answerId: req.params.id, userId: req.user.id, rating, reason, comment });
    ok ? res.status(204).end() : hidden(res);
  });

  router.post('/ai/notes/:id/suggest', async (req, res) => {
    if (!suggestModel || !(await flags.isOn(suggestFlag, req.user.id))) return hidden(res);
    const note = await store.get(req.params.id, { ownerId: req.user.id });
    if (!note) return hidden(res);
    const mine = [...new Set((await store.list({ ownerId: req.user.id })).flatMap((n) => n.tags))].sort();
    const tags = mine.length ? mine : TAGS;
    const prompt = formPrompt({ today: now().toISOString().slice(0, 10), text: `${note.title}\n\n${note.body}` }, { tags });
    const signal = browserSignal(res);
    let usageId;
    try {
      usageId = await reserve(pool, { userId: req.user.id, noteId: note.id, model: suggestModel.name, estimateMicros: 2 * worstCaseMicros(prompt, 300, suggestModel.price), dailyMicros, now: now() });
    } catch (err) {
      if (!(err instanceof BudgetError)) throw err;
      return res.status(429).set('Retry-After', String(err.retryAfterSeconds)).json({ error: { code: 'budget_exceeded', message: err.message } });
    }
    let result = null;
    let error = null;
    try {
      result = await generateStructured({ model: suggestModel, prompt, validate: (v) => validateNote(v, { tags }), maxTokens: 300, repairs: 1, signal });
      res.json({ suggestion: result.value, attempts: result.attempts });
    } catch (err) {
      error = err;
      if (signal.aborted) return;
      if (err instanceof StructuredError) return res.status(502).json({ error: { code: 'invalid_output', message: err.message, problems: err.errors } });
      const failure = failureResponse(err);
      if (failure.retryAfter) res.set('Retry-After', String(failure.retryAfter));
      res.status(failure.status).json({ error: { code: failure.code, message: err.message } });
    } finally {
      const usage = result?.usage ?? error?.usage ?? {}; // a reply that failed validation still cost its tokens
      await settle(pool, usageId, { status: result ? 'done' : signal.aborted ? 'cancelled' : 'failed', usage, costMicros: costMicros({ inputTokens: 0, outputTokens: 0, ...usage }, suggestModel.price), error: error?.message ?? null, now: now() })
        .catch((err) => log(`settling AI usage ${usageId} failed: ${err.message}`));
    }
  });

  return router;
}
