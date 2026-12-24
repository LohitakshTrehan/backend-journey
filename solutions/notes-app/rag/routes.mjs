// Asking a question of all your notes (Chapter 43), streamed as Chapter 41's route streams one note's
// answer: retrieve, re-rank, choose the evidence, then stream an answer that cites it.
//
//   POST /ai/ask  { "question": "..." }  ->  text/event-stream: token events, then sources and done,
//                                            or error; or JSON { answer: null, reason: 'no_evidence' }
//                                            when nothing found is good enough to answer from
import express from 'express';
import { pause } from '../backoff.mjs';
import { createCircuitBreaker, withTimeout } from '../resilience.mjs';
import { reserve, settle, BudgetError, DEFAULT_DAILY_MICROS } from '../ai/budget.mjs';
import { chargeFor, worstCaseMicros } from '../ai/cost.mjs';
import { browserSignal, openStream, pipeEvents, writeEvent, sendFailure, writeFailure } from '../ai/ask.mjs';
import { selectEvidence, buildRagPrompt, checkCitations } from './answer.mjs';

// The first token may take a while: firstTokenMs is 30 s, not Chapter 41's 10, because a prompt of about
// 2,000 tokens of sources can take 20 seconds to read on a laptop, and each retry starts reading again.
// Retrieval gets retrieveMs (10 s) and the browser's signal: it calls the embedding model, which can be
// down, missing or hung like any model. Its failures answer as a model call's do (sendFailure): an
// embedding model that isn't installed is a 502, not a 404 from this route.
export function ragRouter({
  pool, model, retrieve, reranker, minScore = reranker.minScore, top = 5, maxSourceTokens = 2000,
  breaker = createCircuitBreaker({ isFailure: (err) => err?.code !== 'bad_request' }),
  dailyMicros = DEFAULT_DAILY_MICROS, maxTokens = 500, firstTokenMs = 30_000, idleMs = 15_000, retries = 2, maxWaitMs = 5_000, retrieveMs = 10_000, rerankMs = 30_000,
  baseMs = 200, capMs = 2_000, random = Math.random, sleep = pause, now = () => new Date(), log = console.log,
}) {
  const router = express.Router();

  router.post('/ai/ask', async (req, res) => {
    const signal = browserSignal(res); // aborted when the browser leaves, as in Chapter 41
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 1 || question.length > 500) return res.status(400).json({ error: { code: 'invalid_request', message: 'question must be 1 to 500 characters' } });

    let passages;
    try {
      passages = await withTimeout((s) => retrieve({ ownerId: req.user.id, q: question, signal: s }), retrieveMs, { signal });
    } catch (err) {
      if (signal.aborted) return;
      return sendFailure(res, err, { what: 'the search', log });
    }
    let ranked = [];
    if (passages.length) {
      try {
        // A model re-ranker is a model call too: it stops when the browser leaves, and has a deadline.
        ranked = await withTimeout((s) => reranker.rank(question, passages, { signal: s }), rerankMs, { signal });
      } catch (err) {
        if (signal.aborted) return;
        return sendFailure(res, err, { what: 'the re-ranker', log });
      }
    }
    if (signal.aborted) return; // gone before anything was reserved: nothing to settle
    const sources = selectEvidence(ranked, { minScore, top, maxTokens: maxSourceTokens });
    if (sources.length === 0) {
      // Nothing good enough to answer from: say so, and don't pay a model to guess.
      return res.json({ answer: null, reason: 'no_evidence', best: ranked[0]?.score ?? null });
    }

    const prompt = buildRagPrompt(question, sources);
    let usageId;
    try {
      usageId = await reserve(pool, { userId: req.user.id, model: model.name, estimateMicros: worstCaseMicros(prompt, maxTokens, model.price, retries + 1), dailyMicros, now: now() });
    } catch (err) {
      if (!(err instanceof BudgetError)) throw err;
      return res.status(429).set('Retry-After', String(err.retryAfterSeconds)).json({ error: { code: 'budget_exceeded', message: err.message } });
    }

    let outcome = { status: 'failed', error: new Error('no outcome') };
    let began = false;
    const unanswered = []; // as in Chapter 41's route: tries that may be billed without an answer
    const charge = () => chargeFor({ prompt, price: model.price, usage: outcome.usage, began, text: outcome.text, unanswered });
    try {
      let opened;
      try {
        opened = await openStream({ model, prompt, maxTokens, signal, breaker, firstTokenMs, retries, maxWaitMs, baseMs, capMs, random, sleep, onUnanswered: (tried) => unanswered.push(tried.price) });
      } catch (err) {
        outcome = { status: signal.aborted ? 'cancelled' : 'failed', error: err };
        if (!signal.aborted) sendFailure(res, err, { log });
        return;
      }
      began = true;
      outcome = await pipeEvents({ res, opened, idleMs, signal });
      opened.iterator.return?.().catch(() => {});
      if (outcome.status === 'done') {
        // The citations can only be checked once the whole answer is in: then the sources follow it,
        // each marked cited or not, with any number that names no source.
        const check = checkCitations(outcome.text, sources.length);
        writeEvent(res, 'sources', {
          sources: sources.map((s, i) => ({ n: i + 1, noteId: s.noteId, title: s.title, score: s.score, cited: check.cited.includes(i + 1) })),
          invalid: check.invalid,
          uncited: check.uncited,
        });
        writeEvent(res, 'done', { usage: outcome.usage, costMicros: charge().costMicros, finishReason: outcome.finishReason });
      } else if (outcome.status === 'failed') {
        writeFailure(res, outcome.error, { log });
      }
      if (!signal.aborted) res.end();
    } finally {
      await settle(pool, usageId, { status: outcome.status, ...charge(), error: outcome.error?.message ?? null, now: now() })
        .catch((err) => log(`settling AI usage ${usageId} failed: ${err.message}`));
    }
  });

  return router;
}
