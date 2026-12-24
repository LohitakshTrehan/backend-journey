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
// Each feature is behind its flag: a user it's off for gets a 404, as if it didn't exist. Feedback
// isn't: after a kill switch, ratings of answers already shown still count.
import express from 'express';
import { pause } from '../backoff.mjs';
import { withTimeout } from '../resilience.mjs';
import { reserve, settle, BudgetError, DEFAULT_DAILY_MICROS } from '../ai/budget.mjs';
import { chargeFor, costMicros, estimateTokens, promptTokens, worstCaseMicros } from '../ai/cost.mjs';
import { browserSignal, questionOf, mayBeBilled, pipeEvents, writeEvent, writeFailure, sendFailure } from '../ai/ask.mjs';
import { selectEvidence, buildRagPrompt, checkCitations } from '../rag/answer.mjs';
import { formPrompt, validateNote, TAGS } from '../finetune/form.mjs';
import { createRestorer } from './redact.mjs';
import { excerpt } from '../rag/retrieve.mjs';
import { searchNotes } from '../search/store.mjs';
import { fencePassages, safeLinks } from './fence.mjs';
import { checkGrounding, REFUSAL } from './grounding.mjs';
import { generateStructured, StructuredError } from './structured.mjs';
import { logAnswer, recordFeedback, storableText } from './feedback.mjs';
import { storableJson } from '../agent/tools.mjs';

export { REFUSAL };

// An opened stream (Chapter 41's openStream's result) whose text has the redacted values put back,
// so pipeEvents can stream it as it streams any other, inside its own deadline for each event: nothing
// here waits on the model. The first event's text is what can be shown of it so far, maybe ''; what's
// held at the end comes out just before the done event. abort and return reach the stream underneath.
export function restoring(opened, entities) {
  if (entities.length === 0) return opened;
  const restorer = createRestorer(entities);
  const restore = (event) => (event.type === 'text' ? { type: 'text', text: restorer.push(event.text) } : event);
  const iterator = (async function* () {
    try {
      for (;;) {
        const r = await opened.iterator.next();
        if (r.done) return;
        if (r.value.type === 'done') {
          const rest = restorer.flush();
          if (rest) yield { type: 'text', text: rest };
        }
        const event = restore(r.value);
        if (event.type !== 'text' || event.text) yield event;
      }
    } finally {
      await opened.iterator.return?.();
    }
  })();
  if (opened.first.type === 'done') {
    return { iterator: (async function* () {})(), first: opened.first, abort: opened.abort };
  }
  return { iterator, first: restore(opened.first), abort: opened.abort };
}

// Search by keywords alone (Chapter 35's searchNotes), for when the embedding model is down and the
// hybrid search can't run: passages shaped as Chapter 43's retriever returns them.
export function keywordRetriever({ searchPool, store, candidates = 20, maxBytes = 3000 }) {
  return async function retrieve({ ownerId, q }) {
    const { results } = await searchNotes(searchPool, { ownerId, q, limit: candidates });
    const notes = await Promise.all(results.map((r) => store.get(r.noteId, { ownerId })));
    return results.flatMap((r, i) => (notes[i] ? [{ noteId: r.noteId, title: notes[i].title, text: excerpt(notes[i].body, maxBytes), fused: r.score }] : []));
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicSource = (s, i, cited = []) => ({ n: i + 1, noteId: s.noteId, title: s.title, score: s.score, cited: cited.includes(i + 1) });

// Wraps an adapter to keep count of what its calls cost, whatever becomes of them. generateStructured
// makes up to two, and a deadline or a browser that leaves gives up on it from outside, before it can
// say what they used. charge(err) is what they come to so far, for settle: each finished call at its own
// usage, and one cut short at its prompt and the text that arrived, estimated, unless err says the
// provider refused it.
export function counting(model) {
  const spent = { usage: { inputTokens: 0, outputTokens: 0 }, costMicros: 0, estimated: false };
  let open = null; // the call in progress, or cut short
  return {
    model: {
      ...model,
      async *stream(options) {
        open = { prompt: options, text: '' };
        for await (const event of model.stream(options)) {
          if (event.type === 'text') open.text += event.text;
          if (event.type === 'done') {
            spent.usage.inputTokens += event.usage.inputTokens;
            spent.usage.outputTokens += event.usage.outputTokens + (event.usage.thinkingTokens ?? 0);
            spent.costMicros += costMicros(event.usage, model.price);
            open = null;
          }
          yield event;
        }
      },
    },
    charge(err) {
      if (!open || !(open.text || mayBeBilled(err))) return spent;
      const cut = { inputTokens: promptTokens(open.prompt), outputTokens: estimateTokens(open.text) };
      return {
        usage: { inputTokens: spent.usage.inputTokens + cut.inputTokens, outputTokens: spent.usage.outputTokens + cut.outputTokens },
        costMicros: spent.costMicros + costMicros(cut, model.price),
        estimated: true,
      };
    },
  };
}

// How long retrieval may take, hybrid search and then keywords alone, before the route stops waiting:
// longer than the embedding call's own deadline (EMBED_MS in env.mjs), so that one fires first and its
// breaker counts the failure.
export const RETRIEVE_MS = 10_000;

export function shipRouter({
  pool, store, retrieve, keywordRetrieve = null, reranker, chain, flags, suggestModel = null, suggestBreaker = null, suggestMs = 60_000,
  answerFlag = 'ask-notes', suggestFlag = 'suggest-fields',
  minScore = reranker?.minScore ?? 0.1, top = 5, maxSourceTokens = 2000, dailyMicros = DEFAULT_DAILY_MICROS, maxTokens = 500,
  retrieveMs = RETRIEVE_MS, firstTokenMs = 30_000, idleMs = 15_000, rerankMs = 30_000, allowedHosts = [], baseMs = 200, capMs = 2_000, random = Math.random, sleep = pause,
  now = () => new Date(), log = console.log,
}) {
  const router = express.Router();
  const hidden = (res) => res.status(404).json({ error: { code: 'not_found', message: 'No such note or route' } });

  // The question, checked, and the evidence for it: retrieved (by keywords alone if the hybrid search
  // fails or takes longer than retrieveMs, which bounds the keyword search too: 504 search_timeout),
  // re-ranked, screened, then chosen. Resolves to null when it has already answered (a bad question,
  // a failed re-rank, a search that timed out, a browser gone).
  async function evidence(req, res, signal) {
    const question = questionOf(req.body);
    if (question === null) {
      res.status(400).json({ error: { code: 'invalid_request', message: 'question must be 1 to 500 characters' } });
      return null;
    }
    let passages;
    try {
      // A deadline: an embedding model that hangs, rather than refusing, would hold the question here.
      passages = await withTimeout((s) => retrieve({ ownerId: req.user.id, q: question, signal: s }), retrieveMs, { signal });
    } catch (err) {
      if (signal.aborted) return null;
      if (!keywordRetrieve) throw err;
      log(`hybrid search failed, searching by keywords alone: ${err.message}`);
      try {
        passages = await withTimeout((s) => keywordRetrieve({ ownerId: req.user.id, q: question, signal: s }), retrieveMs, { signal });
      } catch (keywordErr) {
        if (signal.aborted) return null;
        if (keywordErr?.code !== 'timeout') throw keywordErr;
        res.status(504).json({ error: { code: 'search_timeout', message: 'search took too long' } });
        return null;
      }
    }
    let ranked = [];
    if (passages.length) {
      try {
        ranked = await withTimeout((s) => reranker.rank(question, passages, { signal: s }), rerankMs, { signal });
      } catch (err) {
        if (signal.aborted) return null;
        sendFailure(res, err, { what: 'the re-ranker', log });
        return null;
      }
    }
    if (signal.aborted) return null;
    // Screen before choosing: a withheld passage frees its place for the next one. The user is told
    // of a withheld passage only if it would have been used: one that ranked too low anyway is no news.
    const choose = (list) => selectEvidence(list, { minScore, top, maxTokens: maxSourceTokens });
    const { kept, withheld } = fencePassages(ranked);
    const wouldHave = new Set(choose(ranked).map((p) => p.noteId));
    const shownWithheld = withheld.filter((p) => wouldHave.has(p.noteId)).map((p) => ({ noteId: p.noteId, title: p.title, signs: p.signs }));
    return { question, sources: choose(kept), shownWithheld };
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
    // Every link may read the prompt, and be billed for it, before one of them answers.
    const prompts = chain.links.reduce((sum, l) => sum + worstCaseMicros(prompt, 0, l.model.price, (l.retries ?? 0) + 1), 0);
    const worst = prompts + Math.max(...chain.links.map((l) => costMicros({ outputTokens: maxTokens }, l.model.price)));
    let usageId;
    try {
      usageId = await reserve(pool, { userId: req.user.id, model: chain.links.map((l) => l.model.name).join(' > '), estimateMicros: worst, dailyMicros, now: now() });
    } catch (err) {
      if (!(err instanceof BudgetError)) throw err;
      return res.status(429).set('Retry-After', String(err.retryAfterSeconds)).json({ error: { code: 'budget_exceeded', message: err.message } });
    }

    let outcome = { status: 'failed', error: new Error('no outcome') };
    let link = null; // the link that began to answer
    const unanswered = []; // the price of each try that may be billed without an answer, as in Chapter 41
    const charge = () => chargeFor({ prompt, price: link?.model.price, usage: outcome.usage, began: link !== null, text: outcome.text, unanswered });
    let respond = () => {}; // what's sent once the usage is settled, so the caller never sees it unsettled
    try {
      const chosen = await chain.open({ prompt, maxTokens, signal, firstTokenMs, baseMs, capMs, random, sleep, onUnanswered: (tried) => unanswered.push(tried.price) }).catch((err) => {
        if (signal.aborted) return null;
        throw err;
      });
      if (!chosen) {
        outcome = { status: 'cancelled' };
        await logAnswer(pool, { userId: req.user.id, question, outcome: 'cancelled' });
        return;
      }
      if (!chosen.link) {
        // No model answered: show what search found, and say so.
        outcome = { status: 'failed', error: new Error('every model failed') };
        const answerId = await logAnswer(pool, { userId: req.user.id, question, outcome: 'search_only', sources: sources.map((s, i) => publicSource(s, i)) });
        respond = () => res.json({ answerId, answer: null, reason: 'model_unavailable', tried: chosen.tried, sources: sources.map((s, i) => ({ ...publicSource(s, i), text: s.text })), withheld: shownWithheld });
        return;
      }
      link = chosen.link;
      const opened = restoring(chosen.opened, chosen.entities);
      outcome = await pipeEvents({ res, opened, idleMs, signal });
      opened.iterator.return?.().catch(() => {});
      // The breaker counted this call as a success at its first token. An answer that then stalls or
      // breaks is a failure too: without this, a model that gives one token and hangs never opens it.
      if (outcome.status === 'failed') link.breaker?.call(() => Promise.reject(outcome.error)).catch(() => {});
      if (outcome.status === 'done') {
        const { text, removed } = safeLinks(outcome.text, { allowedHosts });
        const grounding = checkGrounding(text, sources);
        const { cited, invalid } = checkCitations(text, sources.length);
        const shown = sources.map((s, i) => publicSource(s, i, cited));
        const answerId = await logAnswer(pool, { userId: req.user.id, question, answer: text, outcome: grounding.grounded ? 'answered' : 'refused', sources: shown, model: link.model.name, grounded: grounding.grounded });
        writeEvent(res, 'sources', { sources: shown, withheld: shownWithheld, invalid });
        // The answer as it may be shown: the streamed text, with links and images removed. The page
        // replaces what it streamed with this, or with the refusal.
        writeEvent(res, 'grounding', { grounded: grounding.grounded, text, unsupported: grounding.sentences.filter((s) => !s.ok).map((s) => s.text), refusal: grounding.grounded ? null : REFUSAL, removedLinks: removed });
        writeEvent(res, 'done', { answerId, model: link.model.name, fallback: chosen.tried, usage: outcome.usage, costMicros: charge().costMicros, finishReason: outcome.finishReason });
      } else {
        await logAnswer(pool, { userId: req.user.id, question, outcome: outcome.status === 'cancelled' ? 'cancelled' : 'failed', model: link.model.name });
        if (outcome.status === 'failed') writeFailure(res, outcome.error, { log });
      }
      respond = () => {
        if (!signal.aborted) res.end();
      };
    } finally {
      await settle(pool, usageId, { status: outcome.status, ...charge(), error: outcome.error?.message ?? null, now: now() })
        .catch((err) => log(`settling AI usage ${usageId} failed: ${err.message}`));
      // The row was reserved under the whole chain's name; it records the model that answered.
      if (link) await pool.query('UPDATE ai_usage SET model = $2 WHERE id = $1', [usageId, link.model.name]).catch((err) => log(`naming AI usage ${usageId} failed: ${err.message}`));
      respond();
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
    if (!(await flags.isOn(answerFlag, req.user.id))) return hidden(res);
    const answer = req.body?.answer;
    if (typeof answer !== 'string' || answer.trim() === '' || answer.length > 4000) return res.status(400).json({ error: { code: 'invalid_request', message: 'answer must be 1 to 4,000 characters' } });
    if (!UUID.test(req.params.id)) return hidden(res);
    const { rows: [row] } = await pool.query("SELECT sources FROM ai_answers WHERE id = $1 AND user_id = $2 AND outcome = 'pending'", [req.params.id, req.user.id]);
    if (!row) return hidden(res);
    const { text, removed } = safeLinks(storableText(answer.trim()), { allowedHosts });
    const grounding = checkGrounding(text, row.sources);
    const { cited } = checkCitations(text, row.sources.length);
    const shown = row.sources.map((s, i) => publicSource(s, i, cited));
    const { rowCount } = await pool.query(
      "UPDATE ai_answers SET answer = $3, outcome = $4, grounded = $5, model = 'gemini-nano (device)', sources = $6 WHERE id = $1 AND user_id = $2 AND outcome = 'pending'",
      [req.params.id, req.user.id, text, grounding.grounded ? 'answered' : 'refused', grounding.grounded, storableJson(shown)]);
    if (rowCount === 0) return res.status(409).json({ error: { code: 'already_answered', message: 'This answer was already checked' } });
    res.json({ grounded: grounding.grounded, text, unsupported: grounding.sentences.filter((s) => !s.ok).map((s) => s.text), refusal: grounding.grounded ? null : REFUSAL, removedLinks: removed, sources: shown });
  });

  router.post('/ai/answers/:id/feedback', async (req, res) => {
    const { rating, reason = null, comment = null } = req.body ?? {};
    if (!['up', 'down'].includes(rating)) return res.status(400).json({ error: { code: 'invalid_request', message: 'rating must be up or down' } });
    if (reason !== null && (rating !== 'down' || !['wrong', 'off_topic', 'refused'].includes(reason))) return res.status(400).json({ error: { code: 'invalid_request', message: 'reason, with a thumbs down only, must be wrong, off_topic or refused' } });
    if (comment !== null && (typeof comment !== 'string' || comment.length > 500)) return res.status(400).json({ error: { code: 'invalid_request', message: 'comment must be at most 500 characters' } });
    if (!UUID.test(req.params.id)) return hidden(res);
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
    let respond = () => {};
    const counted = counting(suggestModel);
    try {
      const generate = () => withTimeout((s) => generateStructured({ model: counted.model, prompt, validate: (v) => validateNote(v, { tags }), maxTokens: 300, repairs: 1, signal: s }), suggestMs, { signal });
      result = await (suggestBreaker ? suggestBreaker.call(generate, { signal }) : generate());
      respond = () => res.json({ suggestion: result.value, attempts: result.attempts });
    } catch (err) {
      error = err;
      if (signal.aborted) return;
      if (err instanceof StructuredError) {
        respond = () => res.status(502).json({ error: { code: 'invalid_output', message: err.message, problems: err.errors } });
        return;
      }
      respond = () => sendFailure(res, err, { log });
    } finally {
      // Every try cost its tokens: one that failed validation, and one cut short, too.
      await settle(pool, usageId, { status: result ? 'done' : signal.aborted ? 'cancelled' : 'failed', ...counted.charge(error), error: error?.message ?? null, now: now() })
        .catch((err) => log(`settling AI usage ${usageId} failed: ${err.message}`));
      respond();
    }
  });

  return router;
}
